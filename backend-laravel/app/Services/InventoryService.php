<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\Bill;
use App\Models\BillItem;
use App\Models\InventoryBalance;
use App\Models\InventoryIdentifier;
use App\Models\InventoryUnit;
use App\Models\Product;
use App\Models\ProductVariant;
use App\Models\Shop;
use App\Models\StockMovement;
use App\Models\UsedPhonePurchase;
use App\Support\Money;
use App\Support\ShopContext;

/** Stock on hand, serialized units, and the effect of bills on both. */
class InventoryService
{
    public const QUANTITY = 'QUANTITY';

    public const SERIALIZED = 'SERIALIZED';

    /** Serializes stock writes within one shop. Call first inside a transaction. */
    public function lockShop(): void
    {
        Shop::query()->whereKey(ShopContext::requireShopId())->lockForUpdate()->first();
    }

    public function variantFor(?int $productId): ?ProductVariant
    {
        return $productId ? ProductVariant::query()->where('product_id', $productId)->first() : null;
    }

    public static function normalizeSerial(?string $value): ?string
    {
        $value = strtoupper(preg_replace('/\s+/', '', (string) $value) ?? '');

        return $value === '' ? null : $value;
    }

    /** A phone IMEI is 15 digits with a Luhn check digit, which also catches most misreads. */
    public static function normalizeImei(?string $value): ?string
    {
        $value = preg_replace('/[\s\-.\/]+/', '', (string) $value) ?? '';
        if ($value === '') {
            return null;
        }
        $sum = 0;
        foreach (str_split(strrev($value)) as $i => $digit) {
            $n = (int) $digit * ($i % 2 ? 2 : 1);
            $sum += $n > 9 ? $n - 9 : $n;
        }
        if (! preg_match('/^\d{15}$/', $value) || $sum % 10 !== 0) {
            throw ApiException::invalid("IMEI {$value} is not valid. Check all 15 digits.");
        }

        return $value;
    }

    /** Rejects a number that already belongs to a received unit, a live product or a used phone in stock. */
    public function assertIdentifierFree(string $type, string $value): void
    {
        $taken = InventoryIdentifier::query()->where('identifier_type', $type)->where('normalized_value', $value)->exists()
            || ($type === 'IMEI'
                ? Product::query()->where('imei', $value)->where('is_active', true)->exists()
                    || UsedPhonePurchase::query()->where('status', 'IN_STOCK')
                        ->where(fn ($q) => $q->where('imei1', $value)->orWhere('imei2', $value))->exists()
                : UsedPhonePurchase::query()->where('status', 'IN_STOCK')
                    ->whereRaw("UPPER(REPLACE(serial_number, ' ', '')) = ?", [$value])->exists());
        if ($taken) {
            throw ApiException::alreadyExists($type === 'IMEI' ? 'IMEI' : 'Serial number', $value);
        }
    }

    /** For the used-phone and product flows: is this IMEI an unsold boxed unit? */
    public function imeiInStock(string $imei): bool
    {
        return InventoryUnit::query()->where('status', 'IN_STOCK')
            ->where(fn ($q) => $q->where('imei1', $imei)->orWhere('imei2', $imei))->exists();
    }

    /**
     * The in-stock unit a bill line refers to, by unit id or IMEI/serial. Null for untracked and quantity products.
     */
    public function unitForLine(int $productId, ?int $unitId, ?string $imei, mixed $quantity): ?InventoryUnit
    {
        $variant = $this->variantFor($productId);
        if ($variant?->tracking_mode !== self::SERIALIZED) {
            return null;
        }
        if (! $unitId && ! $imei) {
            throw ApiException::invalid('Select which unit (IMEI or serial number) is being sold.');
        }
        $query = InventoryUnit::query()->where('product_variant_id', $variant->id);
        $unit = $unitId
            ? $query->whereKey($unitId)->first()
            : $query->where(fn ($q) => $q->where('imei1', $imei)->orWhere('imei2', $imei)->orWhere('serial_number', $imei))->first();
        if (! $unit || $unit->status !== 'IN_STOCK') {
            throw ApiException::invalid('That unit is not in stock.');
        }
        if (Money::cmp($quantity, '1') !== 0) {
            throw ApiException::invalid('Quantity must be 1 for an item tracked by IMEI or serial number.');
        }

        return $unit;
    }

    /** Called inside BillService::finalize's transaction. Any shortage rolls the whole finalize back. */
    public function consumeForBill(Bill $bill): void
    {
        $items = BillItem::query()->where('bill_id', $bill->id)->whereNotNull('product_id')->orderBy('product_id')->orderBy('id')->get();
        foreach ($items as $item) {
            $variant = $this->variantFor((int) $item->product_id);
            if (! $variant) {
                continue;
            }
            $unit = $this->unitForLine((int) $item->product_id, $item->inventory_unit_id, $item->imei, $item->quantity);
            $balance = $this->lockedBalance($variant->id);
            if (Money::cmp($balance->quantity_on_hand, $item->quantity) < 0) {
                throw ApiException::alreadyExists('Not enough stock', "{$item->description} has ".Money::num($balance->quantity_on_hand).' left');
            }
            if ($unit) {
                $unit->update(['status' => 'SOLD']);
                if ((int) $item->inventory_unit_id !== (int) $unit->id) {
                    $item->inventory_unit_id = $unit->id;
                    $item->save();
                }
            }
            $this->move($variant->id, 'SALE', Money::sub('0', $item->quantity), [
                'inventory_unit_id' => $unit?->id,
                'bill_item_id' => $item->id,
            ]);
        }
    }

    /** Called inside BillService::voidInvoice's transaction. Reverses exactly what the sale removed. */
    public function restoreForBill(Bill $bill): void
    {
        $itemIds = BillItem::query()->where('bill_id', $bill->id)->pluck('id');
        $sales = StockMovement::query()->where('movement_type', 'SALE')->whereIn('bill_item_id', $itemIds)
            ->orderBy('product_variant_id')->orderBy('id')->get();
        foreach ($sales as $sale) {
            if (StockMovement::query()->where('reversal_of_id', $sale->id)->exists()) {
                continue;
            }
            $outstanding = Money::sub(Money::sub('0', $sale->quantity_delta), $this->returnedQuantity((int) $sale->bill_item_id));
            if (Money::cmp($outstanding, '0') <= 0) {
                continue;
            }
            if ($sale->inventory_unit_id) {
                InventoryUnit::query()->whereKey($sale->inventory_unit_id)->first()?->update(['status' => 'IN_STOCK']);
            }
            $this->move($sale->product_variant_id, 'SALE_REVERSAL', $outstanding, [
                'inventory_unit_id' => $sale->inventory_unit_id,
                'bill_item_id' => $sale->bill_item_id,
                'reversal_of_id' => $sale->id,
            ]);
        }
    }

    /** Appends a ledger row and updates the balance. */
    public function move(int $variantId, string $type, string $delta, array $links = []): void
    {
        $balance = $this->lockedBalance($variantId);
        $next = Money::add($balance->quantity_on_hand, $delta);
        if (Money::cmp($next, '0') < 0) {
            throw ApiException::invalid('Only '.Money::num($balance->quantity_on_hand).' in stock, so that many cannot be removed.');
        }
        $balance->quantity_on_hand = $next;
        $balance->save();

        StockMovement::query()->create($links + [
            'product_variant_id' => $variantId,
            'movement_type' => $type,
            'quantity_delta' => $delta,
            'created_by' => ShopContext::user()?->id,
        ]);
    }

    public function returnedQuantity(int $billItemId): string
    {
        return Money::round((string) StockMovement::query()->where('bill_item_id', $billItemId)->where('movement_type', 'RETURN')->sum('quantity_delta'));
    }

    public function balanceOf(int $variantId): string
    {
        return (string) (InventoryBalance::query()->where('product_variant_id', $variantId)->value('quantity_on_hand') ?? '0');
    }

    public function lockedBalance(int $variantId): InventoryBalance
    {
        return InventoryBalance::query()->where('product_variant_id', $variantId)->lockForUpdate()->first()
            ?? InventoryBalance::query()->create(['product_variant_id' => $variantId, 'quantity_on_hand' => '0.00']);
    }

    /** @return list<array<string, mixed>> */
    public function availableUnits(int $productId): array
    {
        $variant = $this->variantFor($productId);
        if (! $variant) {
            return [];
        }

        return InventoryUnit::query()->where('product_variant_id', $variant->id)->where('status', 'IN_STOCK')->orderBy('id')->get()
            ->map(fn (InventoryUnit $u) => [
                'id' => $u->id,
                'imei1' => $u->imei1,
                'imei2' => $u->imei2,
                'serialNumber' => $u->serial_number,
            ])->all();
    }

    /** @return list<array<string, mixed>> newest first */
    public function movements(int $productId): array
    {
        $variant = $this->variantFor($productId);
        if (! $variant) {
            return [];
        }

        $units = InventoryUnit::query()->where('product_variant_id', $variant->id)->get()->keyBy('id');

        return StockMovement::query()->where('product_variant_id', $variant->id)->orderByDesc('id')->limit(200)->get()
            ->map(fn (StockMovement $m) => [
                'id' => $m->id,
                'type' => $m->movement_type,
                'quantity' => Money::num($m->quantity_delta),
                'unitId' => $m->inventory_unit_id,
                'unit' => $units->get($m->inventory_unit_id)?->label(),
                'billItemId' => $m->bill_item_id,
                'reason' => $m->reason,
                'createdAt' => optional($m->created_at)?->toISOString(),
            ])->all();
    }
}
