package com.mtbs.business.stock.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.mtbs.business.product.dto.CreateProductRequest;
import com.mtbs.business.product.entity.Product;
import com.mtbs.business.product.service.ProductService;
import com.mtbs.business.stock.dto.StockReceiptRequest;
import com.mtbs.business.stock.dto.StockViews;
import com.mtbs.business.stock.entity.*;
import com.mtbs.business.stock.repository.*;
import com.mtbs.shared.exception.ResourceException;
import com.mtbs.shared.util.SecurityUtils;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;

/** Receiving goods. A receipt is saved whole or not at all. */
@Service
@RequiredArgsConstructor
public class StockReceiptService {

    private final StockReceiptRepository receipts;
    private final StockReceiptLineRepository lines;
    private final ProductStockRepository stocks;
    private final StockUnitRepository units;
    private final StockIdentifierRepository identifiers;
    private final StockService stockService;
    private final ProductService productService;
    private final ObjectMapper objectMapper;

    private record Identifier(String type, String value) {
    }

    @Transactional
    public StockViews.Receipt create(StockReceiptRequest request) {
        String hash = hash(request);
        StockReceipt existing = receipts.findByIdempotencyKey(request.idempotencyKey()).orElse(null);
        if (existing != null) {
            // A retry of the same request returns the first result instead of adding stock twice.
            if (!existing.getRequestHash().equals(hash)) {
                throw ResourceException.invalid("This request key was already used for a different receipt.");
            }
            return toView(existing);
        }
        if (request.purchaseDate().isAfter(LocalDate.now().plusDays(1))) {
            throw ResourceException.invalid("Purchase date cannot be in the future.");
        }

        StockReceipt receipt = new StockReceipt();
        receipt.setSupplierName(request.supplierName());
        receipt.setSupplierInvoiceNumber(request.supplierInvoiceNumber());
        receipt.setPurchaseDate(request.purchaseDate());
        receipt.setIdempotencyKey(request.idempotencyKey());
        receipt.setRequestHash(hash);
        receipt.setCreatedBy(SecurityUtils.getCurrentUserId());
        receipts.save(receipt);

        request.items().forEach(item -> addLine(receipt.getId(), item));
        return toView(receipt);
    }

    private void addLine(Long receiptId, StockReceiptRequest.Item item) {
        ProductStock stock = resolveStock(item);
        boolean serialized = StockService.SERIALIZED.equals(stock.getTrackingMode());
        List<StockReceiptRequest.Unit> rows = item.units() == null ? List.of() : item.units();
        if (serialized && item.quantity().compareTo(BigDecimal.valueOf(rows.size())) != 0) {
            throw ResourceException.invalid("Enter one IMEI or serial number row for each unit received.");
        }
        if (!serialized && !rows.isEmpty()) {
            throw ResourceException.invalid("This product is tracked by quantity, so it takes no IMEI or serial rows.");
        }

        StockReceiptLine line = new StockReceiptLine();
        line.setReceiptId(receiptId);
        line.setProductId(stock.getProductId());
        line.setQuantity(item.quantity());
        line.setUnitCost(item.purchaseUnitCost());
        lines.save(line);

        if (!serialized) {
            stockService.move(stock, "RECEIPT", item.quantity(), null, null, null, null);
            return;
        }
        rows.forEach(row -> addUnit(stock, line.getId(), row));
    }

    private void addUnit(ProductStock stock, Long lineId, StockReceiptRequest.Unit row) {
        String imei1 = normalizeImei(row.imei1());
        String imei2 = normalizeImei(row.imei2());
        String serial = normalizeSerial(row.serialNumber());
        List<Identifier> numbers = new ArrayList<>();
        if (imei1 != null) numbers.add(new Identifier("IMEI", imei1));
        if (imei2 != null) numbers.add(new Identifier("IMEI", imei2));
        if (serial != null) numbers.add(new Identifier("SERIAL", serial));
        if (numbers.isEmpty()) {
            throw ResourceException.invalid("Every unit needs an IMEI or a serial number.");
        }
        if (imei1 != null && imei1.equals(imei2)) {
            throw ResourceException.invalid("IMEI 2 must be different from IMEI 1.");
        }
        for (Identifier number : numbers) {
            if (identifiers.existsByIdentifierTypeAndIdentifier(number.type(), number.value())) {
                throw ResourceException.alreadyExists(number.type().equals("IMEI") ? "IMEI" : "Serial number", number.value());
            }
        }

        StockUnit unit = new StockUnit();
        unit.setProductId(stock.getProductId());
        unit.setReceiptLineId(lineId);
        unit.setStatus(StockService.IN_STOCK);
        unit.setImei1(imei1);
        unit.setImei2(imei2);
        unit.setSerialNumber(serial);
        units.save(unit);

        for (Identifier number : numbers) {
            StockIdentifier identifier = new StockIdentifier();
            identifier.setUnitId(unit.getId());
            identifier.setIdentifierType(number.type());
            identifier.setIdentifier(number.value());
            identifiers.save(identifier);
        }
        stockService.move(stock, "RECEIPT", BigDecimal.ONE, unit.getId(), null, null, null);
    }

    /** The product's stock row, creating the product and the row on a first receipt. */
    private ProductStock resolveStock(StockReceiptRequest.Item item) {
        String mode = item.variant().trackingMode();
        Long productId;
        if (item.existingProductId() != null) {
            Product product = productService.getEntityById(item.existingProductId());
            if (!product.getIsActive()) {
                throw ResourceException.invalid("Product '" + product.getName() + "' is deactivated.");
            }
            productId = product.getId();
            ProductStock stock = stocks.lockByProductId(productId).orElse(null);
            if (stock != null) {
                if (!stock.getTrackingMode().equals(mode)) {
                    throw ResourceException.invalid("'" + product.getName() + "' is tracked by "
                            + (StockService.QUANTITY.equals(stock.getTrackingMode()) ? "quantity." : "IMEI or serial number."));
                }
                return stock;
            }
        } else {
            StockReceiptRequest.NewProduct product = item.product();
            if (product == null) {
                throw ResourceException.invalid("Choose an existing product or enter a new one.");
            }
            productId = productService.create(CreateProductRequest.builder()
                    .name(product.name())
                    .description(product.description())
                    .price(product.sellingPrice())
                    .taxPercentage(product.taxPercentage())
                    .hsnSacCode(product.hsnSacCode())
                    .unit(product.unitOfMeasure() == null ? "pcs" : product.unitOfMeasure())
                    .build()).getId();
        }

        ProductStock stock = new ProductStock();
        stock.setProductId(productId);
        stock.setTrackingMode(mode);
        if (item.family() != null) {
            stock.setBrand(item.family().brand());
            stock.setModel(item.family().model());
        }
        stock.setRam(item.variant().ram());
        stock.setStorage(item.variant().storage());
        stock.setColour(item.variant().colour());
        stock.setVariantLabel(item.variant().variantLabel());
        stock.setBarcode(item.variant().barcode());
        return stocks.save(stock);
    }

    static String normalizeImei(String value) {
        String imei = value == null ? "" : value.replaceAll("[\\s\\-./]+", "");
        if (imei.isEmpty()) {
            return null;
        }
        int sum = 0;
        for (int i = 0; i < imei.length(); i++) {
            int n = Character.digit(imei.charAt(imei.length() - 1 - i), 10) * (i % 2 == 1 ? 2 : 1);
            sum += n > 9 ? n - 9 : n;
        }
        if (!imei.matches("\\d{15}") || sum % 10 != 0) {
            throw ResourceException.invalid("IMEI " + imei + " is not valid. Check all 15 digits.");
        }
        return imei;
    }

    private static String normalizeSerial(String value) {
        String serial = value == null ? "" : value.replaceAll("\\s+", "").toUpperCase();
        return serial.isEmpty() ? null : serial;
    }

    private String hash(StockReceiptRequest request) {
        try {
            byte[] json = objectMapper.writeValueAsString(request).getBytes(StandardCharsets.UTF_8);
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(json));
        } catch (JsonProcessingException | NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    private StockViews.Receipt toView(StockReceipt receipt) {
        return new StockViews.Receipt(receipt.getId(), String.format("GRN-%05d", receipt.getId()));
    }
}
