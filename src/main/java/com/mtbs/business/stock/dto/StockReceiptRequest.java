package com.mtbs.business.stock.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

public record StockReceiptRequest(
        @NotNull @Pattern(regexp = "[0-9a-fA-F-]{36}") String idempotencyKey,
        @Size(max = 255) String supplierName,
        @Size(max = 100) String supplierInvoiceNumber,
        @NotNull LocalDate purchaseDate,
        @NotEmpty @Size(max = 50) List<@Valid Item> items) {

    public record Item(
            Long existingProductId,
            @Valid NewProduct product,
            @Valid Family family,
            @NotNull @Valid Variant variant,
            @NotNull @DecimalMin("0.01") @DecimalMax("100000") @Digits(integer = 10, fraction = 2) BigDecimal quantity,
            @NotNull @DecimalMin("0") @Digits(integer = 10, fraction = 2) BigDecimal purchaseUnitCost,
            @Size(max = 100) List<@Valid Unit> units) {
    }

    public record NewProduct(
            @NotBlank @Size(max = 255) String name,
            @Size(max = 500) String description,
            @NotNull @DecimalMin("0") @Digits(integer = 10, fraction = 2) BigDecimal sellingPrice,
            @DecimalMin("0") @DecimalMax("100") BigDecimal taxPercentage,
            @Size(max = 20) String hsnSacCode,
            @Size(max = 50) String unitOfMeasure) {
    }

    public record Family(@Size(max = 100) String brand, @Size(max = 150) String model) {
    }

    public record Variant(
            @NotNull @Pattern(regexp = "QUANTITY|SERIALIZED") String trackingMode,
            @Size(max = 30) String ram,
            @Size(max = 30) String storage,
            @Size(max = 50) String colour,
            @Size(max = 100) String variantLabel,
            @Size(max = 50) String barcode) {
    }

    public record Unit(@Size(max = 25) String imei1, @Size(max = 25) String imei2, @Size(max = 100) String serialNumber) {
    }
}
