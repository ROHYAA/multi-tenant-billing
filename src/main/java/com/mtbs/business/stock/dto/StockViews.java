package com.mtbs.business.stock.dto;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;

/** Response shapes the Angular stock screens read. */
public final class StockViews {

    private StockViews() {
    }

    public record Summary(String trackingMode, BigDecimal onHand) {
    }

    public record Unit(Long id, String status, String imei1, String imei2, String serialNumber) {
    }

    public record Movement(Long id, String type, BigDecimal quantity, String unit, String reason, Instant createdAt) {
    }

    public record Detail(String trackingMode, BigDecimal onHand, List<Unit> units, List<Movement> movements) {
    }

    public record Receipt(Long id, String receiptNumber) {
    }
}
