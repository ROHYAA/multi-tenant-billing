<?php

namespace Tests\Feature;

use App\Models\Customer;
use App\Models\InventoryUnit;
use App\Models\Product;
use App\Models\StockMovement;
use App\Models\StockReceipt;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\Concerns\CreatesApprovedShop;
use Tests\TestCase;

class StockTest extends TestCase
{
    use CreatesApprovedShop;
    use RefreshDatabase;

    private const IMEI_A = '356938035643809';

    private const IMEI_B = '490154203237518';

    private string $token;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(DatabaseSeeder::class);
        $this->token = $this->approvedOwnerToken();
    }

    private function api(string $method, string $uri, array $body = [], ?string $token = null)
    {
        return $this->withHeader('Authorization', 'Bearer '.($token ?? $this->token))->json($method, '/api/v1'.$uri, $body);
    }

    private function receipt(array $item, ?string $key = null): array
    {
        return ['idempotencyKey' => $key ?? (string) Str::uuid(), 'purchaseDate' => now()->toDateString(), 'items' => [$item]];
    }

    private function item(string $name, int $quantity, array $units = [], array $extra = []): array
    {
        return $extra + [
            'product' => ['name' => $name, 'sellingPrice' => 100, 'taxPercentage' => 18],
            'variant' => ['trackingMode' => $units ? 'SERIALIZED' : 'QUANTITY'],
            'quantity' => $quantity,
            'purchaseUnitCost' => 60,
            'units' => $units,
        ];
    }

    private function receive(array $item): array
    {
        return $this->api('POST', '/stock-receipts', $this->receipt($item))->assertCreated()->json('data');
    }

    private function bill(array $line)
    {
        $customer = Customer::withoutGlobalScopes()->where('is_walkin', true)->firstOrFail();

        return $this->api('POST', '/business-invoices', ['customerId' => $customer->id, 'items' => [$line]]);
    }

    private function onHand(int $productId): float
    {
        return (float) $this->api('GET', "/products/$productId")->assertOk()->json('data.inventory.onHand');
    }

    public function test_sale_reduces_stock_void_restores_it_and_shortage_rolls_back(): void
    {
        $productId = $this->receive($this->item('Cable', 5))['lines'][0]['productId'];

        $billId = $this->bill(['productId' => $productId, 'quantity' => 2])->assertCreated()->json('data.id');
        $this->assertSame(5.0, $this->onHand($productId), 'drafts do not reserve stock');
        $this->api('POST', "/business-invoices/$billId/finalize")->assertOk();
        $this->assertSame(3.0, $this->onHand($productId));
        $this->api('POST', "/business-invoices/$billId/finalize")->assertStatus(400);
        $this->assertSame(3.0, $this->onHand($productId));

        // An edited price must still reduce stock, at the price on the bill.
        $edited = $this->bill(['stockProductId' => $productId, 'description' => 'Cable', 'unitPrice' => 80, 'quantity' => 4])->assertCreated()->json('data');
        $this->assertSame(80, (int) $edited['items'][0]['unitPrice']);
        $this->api('POST', "/business-invoices/{$edited['id']}/finalize")->assertStatus(409);
        $this->assertSame(3.0, $this->onHand($productId));
        $this->api('GET', "/business-invoices/{$edited['id']}")->assertJsonPath('data.status', 'DRAFT');

        $this->api('POST', "/business-invoices/$billId/void")->assertOk();
        $this->assertSame(5.0, $this->onHand($productId));
        $this->assertSame(3, StockMovement::withoutGlobalScopes()->count());
    }

    public function test_serialized_unit_is_picked_sold_once_and_returned(): void
    {
        $productId = $this->receive($this->item('Phone', 2, [['imei1' => self::IMEI_A], ['serialNumber' => 'sn 42']]))['lines'][0]['productId'];
        $units = $this->api('GET', "/products/$productId/units")->assertOk()->json('data');
        $this->assertSame('SN42', $units[1]['serialNumber']);

        $this->bill(['productId' => $productId, 'quantity' => 1])->assertStatus(400);
        $this->bill(['productId' => $productId, 'quantity' => 2, 'inventoryUnitId' => $units[0]['id']])->assertStatus(400);
        $first = $this->bill(['productId' => $productId, 'quantity' => 1, 'inventoryUnitId' => $units[0]['id']])->assertCreated()->json('data');
        $second = $this->bill(['productId' => $productId, 'quantity' => 1, 'inventoryUnitId' => $units[0]['id']])->assertCreated()->json('data');
        $this->assertSame(self::IMEI_A, $first['items'][0]['imei']);

        $this->api('POST', "/business-invoices/{$first['id']}/finalize")->assertOk();
        $this->api('POST', "/business-invoices/{$second['id']}/finalize")->assertStatus(400);
        $this->assertCount(1, $this->api('GET', "/products/$productId/units")->json('data'));

        $this->api('POST', "/business-invoices/{$first['id']}/void")->assertOk();
        $this->assertSame(2.0, $this->onHand($productId));
        $this->assertSame(2, InventoryUnit::withoutGlobalScopes()->where('status', 'IN_STOCK')->count());
    }

    public function test_duplicates_and_bad_numbers_roll_the_whole_receipt_back(): void
    {
        $this->receive($this->item('Phone', 1, [['imei1' => self::IMEI_A]]));

        $this->api('POST', '/stock-receipts', $this->receipt($this->item('Other', 1, [['imei1' => self::IMEI_A]])))->assertStatus(409);
        $this->api('POST', '/stock-receipts', $this->receipt($this->item('Other', 2, [['imei1' => self::IMEI_B], ['imei1' => self::IMEI_B]])))->assertStatus(409);
        $this->api('POST', '/stock-receipts', $this->receipt($this->item('Other', 1, [['imei1' => '356938035643800']])))->assertStatus(400);
        $this->api('POST', '/stock-receipts', $this->receipt($this->item('Other', 2, [['imei1' => self::IMEI_B]])))->assertStatus(400);
        $this->api('POST', '/products', ['name' => 'Manual', 'price' => 1, 'imei' => self::IMEI_A])->assertStatus(409);

        $this->assertSame(1, Product::withoutGlobalScopes()->count());
        $this->assertSame(1, StockReceipt::withoutGlobalScopes()->count());
    }

    public function test_retry_returns_the_same_receipt(): void
    {
        $body = $this->receipt($this->item('Cable', 5));
        $id = $this->api('POST', '/stock-receipts', $body)->assertCreated()->json('data.id');
        $this->api('POST', '/stock-receipts', $body)->assertOk()->assertJsonPath('data.id', $id);
        $body['items'][0]['quantity'] = 6;
        $this->api('POST', '/stock-receipts', $body)->assertStatus(409);
        $this->assertSame(1, StockReceipt::withoutGlobalScopes()->count());
    }

    public function test_receipt_void_only_before_any_sale(): void
    {
        $receipt = $this->receive($this->item('Phone', 1, [['imei1' => self::IMEI_A]]));
        $this->api('POST', "/stock-receipts/{$receipt['id']}/void")->assertOk()->assertJsonPath('data.status', 'VOIDED');
        $this->assertSame(0.0, $this->onHand($receipt['lines'][0]['productId']));
        $this->receive($this->item('Phone again', 1, [['imei1' => self::IMEI_A]]));

        $cable = $this->receive($this->item('Cable', 5));
        $billId = $this->bill(['productId' => $cable['lines'][0]['productId'], 'quantity' => 1])->json('data.id');
        $this->api('POST', "/business-invoices/$billId/finalize")->assertOk();
        $this->api('POST', "/stock-receipts/{$cable['id']}/void")->assertStatus(400);
    }

    public function test_another_shop_cannot_see_or_use_stock(): void
    {
        $receipt = $this->receive($this->item('Cable', 5));
        $productId = $receipt['lines'][0]['productId'];
        $other = $this->approvedOwnerToken('second@example.com', 'Second');

        $this->api('GET', "/stock-receipts/{$receipt['id']}", [], $other)->assertStatus(404);
        $this->api('GET', "/products/$productId/units", [], $other)->assertStatus(404);
        $this->api('POST', '/stock-receipts', $this->receipt(['existingProductId' => $productId] + $this->item('x', 1)), $other)->assertStatus(404);
    }

    public function test_untracked_products_bill_as_before(): void
    {
        $productId = $this->api('POST', '/products', ['name' => 'Service', 'price' => 10])->assertCreated()->json('data.id');
        $billId = $this->bill(['productId' => $productId, 'quantity' => 50])->assertCreated()->json('data.id');
        $this->api('POST', "/business-invoices/$billId/finalize")->assertOk();
        $this->assertSame(0, StockMovement::withoutGlobalScopes()->count());
    }

    private function adjust(int $productId, array $body)
    {
        return $this->api('POST', "/products/$productId/stock-adjustments", $body + ['idempotencyKey' => (string) Str::uuid(), 'reason' => 'count']);
    }

    private function sold(int $productId, int $quantity, ?int $unitId = null): array
    {
        $line = ['productId' => $productId, 'quantity' => $quantity] + ($unitId ? ['inventoryUnitId' => $unitId] : []);
        $bill = $this->bill($line)->assertCreated()->json('data');

        return $this->api('POST', "/business-invoices/{$bill['id']}/finalize")->assertOk()->json('data');
    }

    private function giveBack(array $bill, float $quantity, string $condition = 'RESELLABLE', ?string $key = null)
    {
        return $this->api('POST', "/business-invoices/{$bill['id']}/returns", [
            'idempotencyKey' => $key ?? (string) Str::uuid(), 'itemId' => $bill['items'][0]['id'],
            'quantity' => $quantity, 'condition' => $condition, 'reason' => 'changed mind',
        ]);
    }

    public function test_adjustments_apply_once_and_never_go_below_zero(): void
    {
        $productId = $this->receive($this->item('Cable', 5))['lines'][0]['productId'];
        $key = (string) Str::uuid();
        $body = ['type' => 'DAMAGE', 'quantity' => 2, 'idempotencyKey' => $key];

        $this->adjust($productId, $body)->assertOk()->assertJsonPath('data.onHand', 3);
        $this->adjust($productId, $body)->assertOk()->assertJsonPath('data.onHand', 3);
        $this->adjust($productId, ['type' => 'LOSS', 'quantity' => 4])->assertStatus(400);
        $this->adjust($productId, ['type' => 'LOSS', 'quantity' => -1])->assertStatus(400);
        $this->adjust($productId, ['type' => 'ADJUSTMENT', 'quantity' => 4])->assertOk()->assertJsonPath('data.onHand', 7);
        $this->adjust($productId, ['type' => 'ADJUSTMENT', 'quantity' => -1, 'reason' => ''])->assertStatus(400);
        $this->assertSame(7.0, $this->onHand($productId));
    }

    public function test_lost_unit_leaves_stock_and_can_be_found_again(): void
    {
        $productId = $this->receive($this->item('Phone', 1, [['imei1' => self::IMEI_A]]))['lines'][0]['productId'];
        $unitId = $this->api('GET', "/products/$productId/units")->json('data.0.id');

        $this->adjust($productId, ['type' => 'ADJUSTMENT', 'unitId' => $unitId])->assertStatus(400);
        $this->adjust($productId, ['type' => 'LOSS', 'unitId' => $unitId])->assertOk()->assertJsonPath('data.units.0.status', 'LOST');
        $this->bill(['productId' => $productId, 'quantity' => 1, 'inventoryUnitId' => $unitId])->assertStatus(400);
        $this->adjust($productId, ['type' => 'ADJUSTMENT', 'unitId' => $unitId])->assertOk()
            ->assertJsonPath('data.onHand', 1)
            ->assertJsonPath('data.movements.0.unit', 'IMEI '.self::IMEI_A);
    }

    public function test_return_then_void_never_restocks_twice(): void
    {
        $receipt = $this->receive($this->item('Cable', 5));
        $productId = $receipt['lines'][0]['productId'];
        $bill = $this->sold($productId, 3);
        $key = (string) Str::uuid();

        $this->giveBack($bill, 1, 'RESELLABLE', $key)->assertOk()->assertJsonPath('data.items.0.returnedQuantity', 1);
        $this->giveBack($bill, 1, 'RESELLABLE', $key)->assertOk();
        $this->giveBack($bill, 3)->assertStatus(400);
        $this->giveBack($bill, 1, 'DAMAGED')->assertOk();
        $this->assertSame(3.0, $this->onHand($productId), '2 left after sale, +1 returned; the damaged one is written off');
        $this->api('POST', "/stock-receipts/{$receipt['id']}/void")->assertStatus(400);

        $this->api('POST', "/business-invoices/{$bill['id']}/void")->assertOk();
        $this->assertSame(4.0, $this->onHand($productId));
        $this->giveBack($bill, 1)->assertStatus(400);
    }

    public function test_returned_unit_can_be_resold_and_voiding_the_old_bill_leaves_it_sold(): void
    {
        $productId = $this->receive($this->item('Phone', 1, [['imei1' => self::IMEI_A]]))['lines'][0]['productId'];
        $unitId = $this->api('GET', "/products/$productId/units")->json('data.0.id');
        $first = $this->sold($productId, 1, $unitId);
        $this->giveBack($first, 1)->assertOk();
        $this->sold($productId, 1, $unitId);

        $this->api('POST', "/business-invoices/{$first['id']}/void")->assertOk();
        $this->assertSame(0.0, $this->onHand($productId));
        $this->assertSame('SOLD', InventoryUnit::withoutGlobalScopes()->find($unitId)->status);
    }

    public function test_receipts_are_listed_and_low_stock_follows_the_level(): void
    {
        $plain = $this->api('POST', '/products', ['name' => 'Opening item', 'price' => 10])->json('data.id');
        $body = $this->receipt(['existingProductId' => $plain, 'variant' => ['trackingMode' => 'QUANTITY'], 'quantity' => 8, 'purchaseUnitCost' => 0]);
        $body['items'][] = $this->item('Cable', 3);
        $this->api('POST', '/stock-receipts', $body)->assertCreated();

        $this->api('GET', '/stock-receipts')->assertOk()
            ->assertJsonPath('data.totalElements', 1)
            ->assertJsonPath('data.content.0.lines.0.productName', 'Opening item');
        $this->assertSame(['Cable'], $this->api('GET', '/stock/low')->json('data.*.name'));

        $this->api('PUT', "/products/$plain/reorder-level", ['reorderLevel' => 10])->assertOk()->assertJsonPath('data.reorderLevel', 10);
        $this->assertSame(['Cable', 'Opening item'], $this->api('GET', '/stock/low')->json('data.*.name'));
        $this->api('PUT', "/products/$plain/reorder-level", ['reorderLevel' => null])->assertJsonPath('data.reorderLevel', 5);

        $other = $this->approvedOwnerToken('second@example.com', 'Second');
        $this->api('GET', '/stock-receipts', [], $other)->assertJsonPath('data.totalElements', 0);
        $this->api('GET', '/stock/low', [], $other)->assertJsonPath('data', []);
    }
}
