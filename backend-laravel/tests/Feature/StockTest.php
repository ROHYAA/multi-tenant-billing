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
}
