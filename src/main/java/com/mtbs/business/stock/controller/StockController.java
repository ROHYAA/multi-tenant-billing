package com.mtbs.business.stock.controller;

import com.mtbs.business.product.service.ProductService;
import com.mtbs.business.stock.dto.StockReceiptRequest;
import com.mtbs.business.stock.dto.StockViews;
import com.mtbs.business.stock.service.StockReceiptService;
import com.mtbs.business.stock.service.StockService;
import com.mtbs.shared.dto.common.ApiResponse;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/${api.version}")
@RequiredArgsConstructor
@Tag(name = "Stock", description = "Receive stock and read stock history")
@SecurityRequirement(name = "bearerAuth")
public class StockController {

    private final StockReceiptService receiptService;
    private final StockService stockService;
    private final ProductService productService;

    @PostMapping("/stock-receipts")
    @PreAuthorize("hasAuthority('PERMISSION_PRODUCT_MANAGE')")
    public ResponseEntity<ApiResponse<StockViews.Receipt>> receive(@Valid @RequestBody StockReceiptRequest request) {
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(ApiResponse.success(receiptService.create(request), "Stock received"));
    }

    @GetMapping("/products/{id}/stock")
    @PreAuthorize("hasAuthority('PERMISSION_PRODUCT_MANAGE')")
    public ResponseEntity<ApiResponse<StockViews.Detail>> stock(@PathVariable Long id) {
        productService.getEntityById(id);
        return ResponseEntity.ok(ApiResponse.success(stockService.detail(id), "Stock fetched successfully"));
    }

    @GetMapping("/products/{id}/units")
    @PreAuthorize("hasAuthority('PERMISSION_INVOICE_CREATE') or hasAuthority('PERMISSION_PRODUCT_MANAGE')")
    public ResponseEntity<ApiResponse<List<StockViews.Unit>>> units(@PathVariable Long id) {
        productService.getEntityById(id);
        return ResponseEntity.ok(ApiResponse.success(stockService.availableUnits(id), "Units fetched successfully"));
    }
}
