<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\AiStockAnalysis;
use App\Models\InventoryIdentifier;
use App\Models\InventoryUnit;
use App\Models\NumberSeries;
use App\Models\Product;
use App\Models\ProductFamily;
use App\Models\ProductVariant;
use App\Models\StockMovement;
use App\Models\StockReceipt;
use App\Models\StockReceiptLine;
use App\Support\ApiResponse;
use App\Support\Money;
use App\Support\ShopContext;
use Illuminate\Support\Facades\DB;

/** The only way stock comes in: an explicit, user-confirmed receipt, all or nothing. */
class StockReceiptService
{
    public function __construct(
        private InventoryService $inventory,
        private ProductService $products,
        private NumberSeriesService $numbers,
    ) {}

    /** @return array{receipt: array<string, mixed>, replayed: bool} */
    public function create(array $data): array
    {
        $payload = collect($data)->except('idempotencyKey')->all();
        $hash = hash('sha256', json_encode($this->sorted($payload)));

        return DB::transaction(function () use ($data, $hash) {
            $this->inventory->lockShop();

            $existing = StockReceipt::query()->where('idempotency_key', $data['idempotencyKey'])->first();
            if ($existing) {
                if ($existing->request_hash !== $hash) {
                    throw ApiException::alreadyExists('Idempotency key', 'already used for a different receipt');
                }

                return ['receipt' => $this->toResponse($existing), 'replayed' => true];
            }

            $analyses = $this->claimAnalyses($data['analysisIds'] ?? []);
            $this->ensureSeries();
            $receipt = StockReceipt::query()->create([
                'receipt_number' => $this->numbers->nextNumber('STOCK_RECEIPT'),
                'supplier_name' => $data['supplierName'] ?? null,
                'supplier_invoice_number' => $data['supplierInvoiceNumber'] ?? null,
                'purchase_date' => $data['purchaseDate'],
                'status' => 'CONFIRMED',
                'idempotency_key' => $data['idempotencyKey'],
                'request_hash' => $hash,
                'created_by' => ShopContext::user()?->id,
            ]);
            foreach ($data['items'] as $item) {
                $this->addLine($receipt, $item);
            }
            foreach ($analyses as $analysis) {
                $analysis->update(['consumed_at' => now(), 'stock_receipt_id' => $receipt->id]);
            }

            return ['receipt' => $this->toResponse($receipt), 'replayed' => false];
        });
    }

    /** Newest first. */
    public function list(int $page, int $size): array
    {
        $query = StockReceipt::query();
        $total = (clone $query)->count();
        $rows = $query->orderByDesc('id')->skip($page * $size)->take($size)->get();

        return ApiResponse::page($rows->map(fn (StockReceipt $r) => $this->toResponse($r))->values()->all(), $page, $size, $total);
    }

    public function getById(int $id): array
    {
        return $this->toResponse($this->find($id));
    }

    /** Allowed only while nothing from the receipt has been sold. */
    public function void(int $id): array
    {
        return DB::transaction(function () use ($id) {
            $this->inventory->lockShop();
            $receipt = $this->find($id);
            if ($receipt->status !== 'CONFIRMED') {
                throw ApiException::invalid('This receipt is already voided.');
            }

            foreach (StockReceiptLine::query()->where('receipt_id', $id)->get() as $line) {
                $received = StockMovement::query()->where('receipt_line_id', $line->id)->where('movement_type', 'RECEIPT')->get();
                $units = InventoryUnit::query()->where('receipt_line_id', $line->id)->get();
                if ($units->contains(fn ($u) => $u->status !== 'IN_STOCK') || $this->soldSince($line, (int) $received->min('id'))) {
                    throw ApiException::invalid('Part of this receipt has already been sold, so it cannot be voided.');
                }
                foreach ($received as $movement) {
                    $this->inventory->move($line->product_variant_id, 'RECEIPT_VOID', Money::sub('0', $movement->quantity_delta), [
                        'receipt_line_id' => $line->id,
                        'inventory_unit_id' => $movement->inventory_unit_id,
                        'reversal_of_id' => $movement->id,
                    ]);
                }
                foreach ($units as $unit) {
                    // Freeing the numbers lets a wrong receipt be entered again correctly.
                    InventoryIdentifier::query()->where('inventory_unit_id', $unit->id)->delete();
                    $unit->update(['status' => 'VOID']);
                }
            }
            $receipt->update(['status' => 'VOIDED']);

            return $this->toResponse($receipt);
        });
    }

    /** True if goods sold since this receipt are still with customers. */
    private function soldSince(StockReceiptLine $line, int $movementId): bool
    {
        return StockMovement::query()->where('product_variant_id', $line->product_variant_id)
            ->where('movement_type', 'SALE')->where('id', '>', $movementId)->get()
            ->contains(fn (StockMovement $sale) => ! StockMovement::query()->where('reversal_of_id', $sale->id)->exists()
                && Money::cmp($this->inventory->returnedQuantity((int) $sale->bill_item_id), Money::sub('0', $sale->quantity_delta)) < 0);
    }

    private function addLine(StockReceipt $receipt, array $item): void
    {
        $variant = $this->resolveVariant($item);
        $serialized = $variant->tracking_mode === InventoryService::SERIALIZED;
        $quantity = Money::round($item['quantity']);
        $units = $item['units'] ?? [];
        if ($serialized && (Money::cmp($quantity, (string) count($units)) !== 0)) {
            throw ApiException::invalid('Enter one IMEI or serial number row for each unit received.');
        }
        if (! $serialized && $units !== []) {
            throw ApiException::invalid('This product is tracked by quantity, so it takes no IMEI or serial rows.');
        }

        $line = StockReceiptLine::query()->create([
            'receipt_id' => $receipt->id,
            'product_variant_id' => $variant->id,
            'quantity_received' => $quantity,
            'purchase_unit_cost' => Money::round($item['purchaseUnitCost']),
            'line_cost_snapshot' => Money::mul($item['purchaseUnitCost'], $quantity),
        ]);

        if (! $serialized) {
            $this->inventory->move($variant->id, 'RECEIPT', $quantity, ['receipt_line_id' => $line->id]);

            return;
        }
        foreach ($units as $row) {
            $imei1 = InventoryService::normalizeImei($row['imei1'] ?? null);
            $imei2 = InventoryService::normalizeImei($row['imei2'] ?? null);
            $serial = InventoryService::normalizeSerial($row['serialNumber'] ?? null);
            $identifiers = array_values(array_filter([
                $imei1 ? ['IMEI', $imei1] : null,
                $imei2 ? ['IMEI', $imei2] : null,
                $serial ? ['SERIAL', $serial] : null,
            ]));
            if ($identifiers === []) {
                throw ApiException::invalid('Every unit needs an IMEI or a serial number.');
            }
            if ($imei1 !== null && $imei1 === $imei2) {
                throw ApiException::invalid('IMEI 2 must be different from IMEI 1');
            }
            foreach ($identifiers as [$type, $value]) {
                $this->inventory->assertIdentifierFree($type, $value);
            }
            $unit = InventoryUnit::query()->create([
                'product_variant_id' => $variant->id,
                'receipt_line_id' => $line->id,
                'status' => 'IN_STOCK',
                'imei1' => $imei1,
                'imei2' => $imei2,
                'serial_number' => $serial,
            ]);
            foreach ($identifiers as [$type, $value]) {
                InventoryIdentifier::query()->create([
                    'inventory_unit_id' => $unit->id,
                    'identifier_type' => $type,
                    'normalized_value' => $value,
                ]);
            }
            $this->inventory->move($variant->id, 'RECEIPT', '1.00', ['receipt_line_id' => $line->id, 'inventory_unit_id' => $unit->id]);
        }
    }

    /** Existing products are never overwritten; a new one goes through the normal product rules. */
    private function resolveVariant(array $item): ProductVariant
    {
        $mode = $item['variant']['trackingMode'];
        if (! empty($item['existingProductId'])) {
            $product = $this->products->entity((int) $item['existingProductId']);
            if ($product->used_phone_purchase_id || $product->imei) {
                throw ApiException::invalid("'{$product->name}' is a single phone with its own IMEI. Receive stock as a new product.");
            }
            if (! $product->is_active) {
                throw ApiException::invalid("Product '{$product->name}' is deactivated.");
            }
            $variant = $this->inventory->variantFor($product->id);
            if ($variant) {
                if ($variant->tracking_mode !== $mode) {
                    throw ApiException::invalid("'{$product->name}' is tracked by ".($variant->tracking_mode === 'QUANTITY' ? 'quantity.' : 'IMEI or serial number.'));
                }

                return $variant;
            }
        } else {
            $new = $item['product'];
            $created = $this->products->create([
                'name' => $new['name'],
                'description' => $new['description'] ?? null,
                'price' => $new['sellingPrice'],
                'taxPercentage' => $new['taxPercentage'] ?? 0,
                'hsnSacCode' => $new['hsnSacCode'] ?? null,
                'unit' => $new['unitOfMeasure'] ?? 'pcs',
            ]);
            $product = Product::query()->findOrFail($created['id']);
        }

        $family = $item['family'] ?? [];
        $variant = $item['variant'];

        return ProductVariant::query()->create([
            'product_id' => $product->id,
            'family_id' => $this->familyId($family),
            'ram' => $variant['ram'] ?? null,
            'storage' => $variant['storage'] ?? null,
            'colour' => $variant['colour'] ?? null,
            'variant_label' => $variant['variantLabel'] ?? null,
            'barcode' => $variant['barcode'] ?? null,
            'tracking_mode' => $mode,
        ]);
    }

    private function familyId(array $family): ?int
    {
        $brand = $family['brand'] ?? null;
        $model = $family['model'] ?? null;
        if (! $brand && ! $model) {
            return null;
        }

        return ProductFamily::query()->firstOrCreate(['brand' => $brand, 'model_name' => $model], [
            'display_name' => trim("$brand $model"),
            'model_number' => $family['modelNumber'] ?? null,
            'category' => $family['category'] ?? null,
            'manufacturer' => $family['manufacturer'] ?? null,
        ])->id;
    }

    /** @return list<AiStockAnalysis> */
    private function claimAnalyses(array $ids): array
    {
        return array_map(function (string $id) {
            $analysis = AiStockAnalysis::query()->whereKey($id)->where('user_id', ShopContext::user()?->id)->lockForUpdate()->first();
            if (! $analysis) {
                throw ApiException::notFound('Analysis', $id);
            }
            if ($analysis->status !== 'SUCCEEDED' || $analysis->consumed_at || $analysis->expires_at?->isPast()) {
                throw ApiException::invalid('This AI result has expired or was already used. Analyze the photos again.');
            }

            return $analysis;
        }, array_values(array_unique($ids)));
    }

    private function ensureSeries(): void
    {
        if (! NumberSeries::query()->where('series_type', 'STOCK_RECEIPT')->where('is_active', true)->exists()) {
            NumberSeries::query()->create([
                'series_type' => 'STOCK_RECEIPT',
                'prefix' => 'GRN',
                'financial_year_format' => 'NONE',
                'starting_number' => 1,
                'current_number' => 0,
                'is_active' => true,
                'deleted' => false,
                'version' => 0,
            ]);
        }
    }

    private function sorted(array $value): array
    {
        ksort($value);

        return array_map(fn ($v) => is_array($v) ? $this->sorted($v) : $v, $value);
    }

    private function toResponse(StockReceipt $receipt): array
    {
        $lines = StockReceiptLine::query()->where('receipt_id', $receipt->id)->orderBy('id')->get();

        return [
            'id' => $receipt->id,
            'receiptNumber' => $receipt->receipt_number,
            'status' => $receipt->status,
            'supplierName' => $receipt->supplier_name,
            'supplierInvoiceNumber' => $receipt->supplier_invoice_number,
            'purchaseDate' => $receipt->purchase_date->toDateString(),
            'lines' => $lines->map(function (StockReceiptLine $line) {
                $variant = ProductVariant::query()->with('balance')->find($line->product_variant_id);

                return [
                    'id' => $line->id,
                    'productId' => $variant->product_id,
                    'productName' => Product::query()->withTrashed()->find($variant->product_id)?->name,
                    'quantity' => Money::num($line->quantity_received),
                    'purchaseUnitCost' => Money::num($line->purchase_unit_cost),
                    'onHand' => Money::num($variant->balance?->quantity_on_hand ?? 0),
                ];
            })->all(),
        ];
    }

    private function find(int $id): StockReceipt
    {
        return StockReceipt::query()->find($id) ?? throw ApiException::notFound('Stock receipt', $id);
    }
}
