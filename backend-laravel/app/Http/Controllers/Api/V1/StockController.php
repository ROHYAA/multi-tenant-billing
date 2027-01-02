<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Services\InventoryService;
use App\Services\BillService;
use App\Services\ProductService;
use App\Services\StockCorrectionService;
use App\Services\StockReceiptService;
use App\Support\ApiResponse;
use Illuminate\Http\Request;

class StockController extends Controller
{
    public function __construct(
        private StockReceiptService $receipts,
        private InventoryService $inventory,
        private ProductService $products,
        private StockCorrectionService $corrections,
        private BillService $bills,
    ) {}

    public function stock(int $id)
    {
        return ApiResponse::success($this->corrections->stock($id), 'Stock fetched successfully');
    }

    public function adjust(Request $request, int $id)
    {
        $data = $request->validate([
            'idempotencyKey' => ['required', 'uuid'],
            'type' => ['required', 'in:ADJUSTMENT,DAMAGE,LOSS'],
            'quantity' => ['nullable', 'numeric', 'min:-100000', 'max:100000'],
            'unitId' => ['nullable', 'integer'],
            'reason' => ['required', 'string', 'max:255'],
        ]);

        return ApiResponse::success($this->corrections->adjust($id, $data), 'Stock updated');
    }

    public function customerReturn(Request $request, int $id)
    {
        $data = $request->validate([
            'idempotencyKey' => ['required', 'uuid'],
            'itemId' => ['required', 'integer'],
            'quantity' => ['required', 'numeric', 'min:0.01'],
            'condition' => ['required', 'in:RESELLABLE,DAMAGED'],
            'reason' => ['required', 'string', 'max:255'],
        ]);
        $this->corrections->customerReturn($id, $data);

        return ApiResponse::success($this->bills->getById($id), 'Return recorded');
    }

    public function store(Request $request)
    {
        $data = $request->validate([
            'idempotencyKey' => ['required', 'uuid'],
            'analysisIds' => ['nullable', 'array', 'max:10'],
            'analysisIds.*' => ['uuid'],
            'supplierName' => ['nullable', 'string', 'max:255'],
            'supplierInvoiceNumber' => ['nullable', 'string', 'max:100'],
            'purchaseDate' => ['required', 'date_format:Y-m-d', 'before_or_equal:tomorrow'],
            'items' => ['required', 'array', 'min:1', 'max:50'],
            'items.*.existingProductId' => ['nullable', 'integer'],
            'items.*.product' => ['required_without:items.*.existingProductId', 'nullable', 'array'],
            'items.*.product.name' => ['required_without:items.*.existingProductId', 'string', 'max:255'],
            'items.*.product.description' => ['nullable', 'string', 'max:500'],
            'items.*.product.sellingPrice' => ['required_without:items.*.existingProductId', 'numeric', 'min:0', 'max:9999999999'],
            'items.*.product.taxPercentage' => ['nullable', 'numeric', 'min:0', 'max:100'],
            'items.*.product.hsnSacCode' => ['nullable', 'string', 'max:20'],
            'items.*.product.unitOfMeasure' => ['nullable', 'string', 'max:50'],
            'items.*.family' => ['nullable', 'array'],
            'items.*.family.brand' => ['nullable', 'string', 'max:100'],
            'items.*.family.model' => ['nullable', 'string', 'max:150'],
            'items.*.family.modelNumber' => ['nullable', 'string', 'max:100'],
            'items.*.family.category' => ['nullable', 'string', 'max:100'],
            'items.*.family.manufacturer' => ['nullable', 'string', 'max:150'],
            'items.*.variant' => ['required', 'array'],
            'items.*.variant.trackingMode' => ['required', 'in:QUANTITY,SERIALIZED'],
            'items.*.variant.ram' => ['nullable', 'string', 'max:30'],
            'items.*.variant.storage' => ['nullable', 'string', 'max:30'],
            'items.*.variant.colour' => ['nullable', 'string', 'max:50'],
            'items.*.variant.variantLabel' => ['nullable', 'string', 'max:100'],
            'items.*.variant.barcode' => ['nullable', 'string', 'max:50'],
            'items.*.quantity' => ['required', 'numeric', 'min:0.01', 'max:100000'],
            'items.*.purchaseUnitCost' => ['required', 'numeric', 'min:0', 'max:9999999999'],
            'items.*.units' => ['nullable', 'array', 'max:100'],
            'items.*.units.*.imei1' => ['nullable', 'string', 'max:25'],
            'items.*.units.*.imei2' => ['nullable', 'string', 'max:25'],
            'items.*.units.*.serialNumber' => ['nullable', 'string', 'max:100'],
        ]);

        $result = $this->receipts->create($data);

        return ApiResponse::success($result['receipt'], 'Stock received', $result['replayed'] ? 200 : 201);
    }

    public function index(Request $request)
    {
        $page = max(0, (int) $request->query('page', 0));
        $size = max(1, min(100, (int) $request->query('size', 20)));

        return ApiResponse::success($this->receipts->list($page, $size), 'Stock receipts fetched successfully');
    }

    public function lowStock()
    {
        return ApiResponse::success($this->products->lowStock(), 'Low stock fetched successfully');
    }

    public function reorderLevel(Request $request, int $id)
    {
        $data = $request->validate(['reorderLevel' => ['present', 'nullable', 'numeric', 'min:0', 'max:100000']]);

        return ApiResponse::success($this->corrections->setReorderLevel($id, $data['reorderLevel']), 'Alert level saved');
    }

    public function show(int $id)
    {
        return ApiResponse::success($this->receipts->getById($id), 'Stock receipt fetched successfully');
    }

    public function void(int $id)
    {
        return ApiResponse::success($this->receipts->void($id), 'Stock receipt voided');
    }

    public function units(int $id)
    {
        $this->products->entity($id);

        return ApiResponse::success($this->inventory->availableUnits($id), 'Units fetched successfully');
    }

    public function movements(int $id)
    {
        $this->products->entity($id);

        return ApiResponse::success($this->inventory->movements($id), 'Stock movements fetched successfully');
    }
}
