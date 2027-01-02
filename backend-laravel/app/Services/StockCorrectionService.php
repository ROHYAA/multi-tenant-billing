<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\Bill;
use App\Models\BillItem;
use App\Models\InventoryUnit;
use App\Models\ProductVariant;
use App\Models\StockMovement;
use App\Support\Money;
use Illuminate\Support\Facades\DB;

/** User-entered stock changes: damage, loss, recount and customer returns. Each needs a reason. */
class StockCorrectionService
{
    public function __construct(
        private InventoryService $inventory,
        private ProductService $products,
    ) {}

    /** ADJUSTMENT takes a signed quantity; DAMAGE and LOSS take the number of items removed. */
    public function adjust(int $productId, array $data): array
    {
        return DB::transaction(function () use ($productId, $data) {
            $this->inventory->lockShop();
            $this->products->entity($productId);
            $variant = $this->inventory->variantFor($productId)
                ?? throw ApiException::invalid('This product has no stock tracking yet. Receive stock for it first.');
            if ($this->alreadyApplied($data['idempotencyKey'])) {
                return $this->stock($productId);
            }

            $type = $data['type'];
            $links = ['reason' => $data['reason'], 'client_key' => $data['idempotencyKey']];
            if ($variant->tracking_mode === InventoryService::SERIALIZED) {
                $this->adjustUnit($variant, $type, $data['unitId'] ?? null, $links);
            } else {
                $quantity = Money::round($data['quantity'] ?? 0);
                if ($type !== 'ADJUSTMENT' && Money::cmp($quantity, '0') <= 0) {
                    throw ApiException::invalid('Enter how many items were damaged or lost.');
                }
                if (Money::cmp($quantity, '0') === 0) {
                    throw ApiException::invalid('Enter the quantity to add or remove.');
                }
                $this->inventory->move($variant->id, $type, $type === 'ADJUSTMENT' ? $quantity : Money::sub('0', $quantity), $links);
            }

            return $this->stock($productId);
        });
    }

    /** DAMAGE/LOSS removes an in-stock unit; ADJUSTMENT puts a damaged or lost unit back. */
    private function adjustUnit(ProductVariant $variant, string $type, ?int $unitId, array $links): void
    {
        $unit = $unitId ? InventoryUnit::query()->where('product_variant_id', $variant->id)->whereKey($unitId)->first() : null;
        if (! $unit) {
            throw ApiException::invalid('Select the unit (IMEI or serial number).');
        }
        $allowed = $type === 'ADJUSTMENT' ? ['DAMAGED', 'LOST'] : ['IN_STOCK'];
        if (! in_array($unit->status, $allowed, true)) {
            throw ApiException::invalid($type === 'ADJUSTMENT'
                ? 'Only a damaged or lost unit can be put back. New units come in through a stock receipt.'
                : 'That unit is not in stock.');
        }
        $unit->update(['status' => ['ADJUSTMENT' => 'IN_STOCK', 'DAMAGE' => 'DAMAGED', 'LOSS' => 'LOST'][$type]]);
        $this->inventory->move($variant->id, $type, $type === 'ADJUSTMENT' ? '1.00' : '-1.00', $links + ['inventory_unit_id' => $unit->id]);
    }

    /** Goods come back from a finalized bill. Stock only: the bill and its payments are not changed. */
    public function customerReturn(int $billId, array $data): void
    {
        DB::transaction(function () use ($billId, $data) {
            $this->inventory->lockShop();
            $bill = Bill::query()->lockForUpdate()->find($billId) ?? throw ApiException::notFound('Bill', $billId);
            if ($this->alreadyApplied($data['idempotencyKey'])) {
                return;
            }
            if (! in_array($bill->status, ['OPEN', 'PAID'], true)) {
                throw ApiException::invalid('Items can be returned only from a finalized bill that is not voided.');
            }
            $item = BillItem::query()->where('bill_id', $bill->id)->whereKey($data['itemId'])->first()
                ?? throw ApiException::notFound('InvoiceItem', $data['itemId']);
            $sale = StockMovement::query()->where('bill_item_id', $item->id)->where('movement_type', 'SALE')->first()
                ?? throw ApiException::invalid('This line did not reduce stock, so there is nothing to put back.');

            $quantity = Money::round($data['quantity']);
            $left = Money::sub($item->quantity, $this->inventory->returnedQuantity($item->id));
            if (Money::cmp($quantity, '0') <= 0 || Money::cmp($quantity, $left) > 0) {
                throw ApiException::invalid('You can return up to '.Money::num($left).' of this line.');
            }

            $damaged = $data['condition'] === 'DAMAGED';
            $links = ['inventory_unit_id' => $sale->inventory_unit_id, 'bill_item_id' => $item->id, 'reason' => $data['reason']];
            if ($sale->inventory_unit_id) {
                InventoryUnit::query()->whereKey($sale->inventory_unit_id)->first()->update(['status' => $damaged ? 'DAMAGED' : 'IN_STOCK']);
            }
            $this->inventory->move($sale->product_variant_id, 'RETURN', $quantity, $links + ['client_key' => $data['idempotencyKey']]);
            if ($damaged) {
                // Recorded as received and then written off, so the history shows both.
                $this->inventory->move($sale->product_variant_id, 'DAMAGE', Money::sub('0', $quantity), ['bill_item_id' => null] + $links);
            }
        });
    }

    public function stock(int $productId): array
    {
        $this->products->entity($productId);
        $variant = $this->inventory->variantFor($productId);
        if (! $variant) {
            return ['trackingMode' => null, 'onHand' => 0, 'units' => [], 'movements' => []];
        }

        return [
            'trackingMode' => $variant->tracking_mode,
            'onHand' => Money::num($this->inventory->balanceOf($variant->id)),
            'reorderLevel' => $variant->reorderLevel(),
            'units' => InventoryUnit::query()->where('product_variant_id', $variant->id)
                ->whereIn('status', ['IN_STOCK', 'DAMAGED', 'LOST'])->orderBy('id')->get()
                ->map(fn (InventoryUnit $u) => [
                    'id' => $u->id,
                    'status' => $u->status,
                    'imei1' => $u->imei1,
                    'serialNumber' => $u->serial_number,
                ])->all(),
            'movements' => $this->inventory->movements($productId),
        ];
    }

    /** Null goes back to the shop default. */
    public function setReorderLevel(int $productId, mixed $level): array
    {
        $this->products->entity($productId);
        $variant = $this->inventory->variantFor($productId)
            ?? throw ApiException::invalid('This product has no stock tracking yet. Receive stock for it first.');
        $variant->update(['reorder_level' => $level === null ? null : Money::round($level)]);

        return $this->stock($productId);
    }

    private function alreadyApplied(string $key): bool
    {
        return StockMovement::query()->where('client_key', $key)->exists();
    }
}
