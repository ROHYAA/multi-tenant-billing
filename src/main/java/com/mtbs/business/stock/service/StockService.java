package com.mtbs.business.stock.service;

import com.mtbs.business.stock.dto.StockViews;
import com.mtbs.business.stock.entity.ProductStock;
import com.mtbs.business.stock.entity.StockMovement;
import com.mtbs.business.stock.entity.StockUnit;
import com.mtbs.business.stock.repository.ProductStockRepository;
import com.mtbs.business.stock.repository.StockMovementRepository;
import com.mtbs.business.stock.repository.StockUnitRepository;
import com.mtbs.shared.exception.ResourceException;
import com.mtbs.shared.util.SecurityUtils;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;

/** Stock counts, unit status and the movement ledger. */
@Service
@RequiredArgsConstructor
public class StockService {

    public static final String QUANTITY = "QUANTITY";
    public static final String SERIALIZED = "SERIALIZED";
    public static final String IN_STOCK = "IN_STOCK";
    public static final String SOLD = "SOLD";

    private final ProductStockRepository stocks;
    private final StockUnitRepository units;
    private final StockMovementRepository movements;

    /** One bill line as far as stock is concerned. */
    public record SaleLine(Long billItemId, Long productId, String description, BigDecimal quantity, Long unitId) {
    }

    @Transactional(readOnly = true)
    public Map<Long, StockViews.Summary> summaries(Collection<Long> productIds) {
        return stocks.findAllByProductIdIn(productIds).stream().collect(Collectors.toMap(
                ProductStock::getProductId, s -> new StockViews.Summary(s.getTrackingMode(), s.getQuantity())));
    }

    @Transactional(readOnly = true)
    public List<StockViews.Unit> availableUnits(Long productId) {
        return units.findAllByProductIdOrderByIdAsc(productId).stream()
                .filter(u -> IN_STOCK.equals(u.getStatus()))
                .map(this::toView)
                .toList();
    }

    @Transactional(readOnly = true)
    public StockViews.Detail detail(Long productId) {
        ProductStock stock = stocks.findByProductId(productId).orElse(null);
        if (stock == null) {
            return new StockViews.Detail(null, BigDecimal.ZERO, List.of(), List.of());
        }
        Map<Long, StockUnit> byId = units.findAllByProductIdOrderByIdAsc(productId).stream()
                .collect(Collectors.toMap(StockUnit::getId, Function.identity()));
        List<StockViews.Movement> history = movements.findTop200ByProductIdOrderByIdDesc(productId).stream()
                .map(m -> new StockViews.Movement(m.getId(), m.getMovementType(), m.getQuantityDelta(),
                        m.getUnitId() == null ? null : byId.get(m.getUnitId()).label(), null, m.getCreatedAt()))
                .toList();
        return new StockViews.Detail(stock.getTrackingMode(), stock.getQuantity(), availableUnits(productId), history);
    }

    /**
     * The unit a bill line sells, or null when the product is not tracked by IMEI or serial.
     * Rejects a missing, unavailable or foreign unit.
     */
    @Transactional(readOnly = true)
    public StockUnit unitForLine(Long productId, Long unitId, BigDecimal quantity) {
        ProductStock stock = productId == null ? null : stocks.findByProductId(productId).orElse(null);
        if (stock == null || !SERIALIZED.equals(stock.getTrackingMode())) {
            return null;
        }
        if (unitId == null) {
            throw ResourceException.invalid("Select which unit (IMEI or serial number) is being sold.");
        }
        StockUnit unit = units.findById(unitId)
                .filter(u -> u.getProductId().equals(productId) && IN_STOCK.equals(u.getStatus()))
                .orElseThrow(() -> ResourceException.invalid("That unit is not in stock."));
        if (quantity.compareTo(BigDecimal.ONE) != 0) {
            throw ResourceException.invalid("Quantity must be 1 for an item tracked by IMEI or serial number.");
        }
        return unit;
    }

    /** Called when a bill is finalized. Lines for untracked products are ignored. */
    @Transactional
    public void consume(Long billId, List<SaleLine> lines) {
        // Product order, so two bills sharing products lock them in the same order.
        for (SaleLine line : lines.stream().filter(l -> l.productId() != null)
                .sorted(java.util.Comparator.comparing(SaleLine::productId)).toList()) {
            ProductStock stock = stocks.lockByProductId(line.productId()).orElse(null);
            if (stock == null) {
                continue;
            }
            StockUnit unit = unitForLine(line.productId(), line.unitId(), line.quantity());
            if (stock.getQuantity().compareTo(line.quantity()) < 0) {
                throw ResourceException.invalid("Not enough stock: " + line.description() + " has "
                        + stock.getQuantity().stripTrailingZeros().toPlainString() + " left.");
            }
            if (unit != null) {
                unit.setStatus(SOLD);
            }
            move(stock, "SALE", line.quantity().negate(), unit == null ? null : unit.getId(), billId, line.billItemId(), null);
        }
    }

    /** Called when a bill is voided: puts back whatever finalizing it took. */
    @Transactional
    public void restore(Long billId) {
        for (StockMovement sale : movements.findAllByBillIdAndMovementTypeOrderByProductIdAscIdAsc(billId, "SALE")) {
            if (movements.existsByReversalOfId(sale.getId())) {
                continue;
            }
            ProductStock stock = stocks.lockByProductId(sale.getProductId()).orElseThrow();
            if (sale.getUnitId() != null) {
                units.findById(sale.getUnitId()).ifPresent(u -> u.setStatus(IN_STOCK));
            }
            move(stock, "SALE_REVERSAL", sale.getQuantityDelta().negate(), sale.getUnitId(), billId,
                    sale.getBillItemId(), sale.getId());
        }
    }

    /** Changes the count and records why. The stock row must already be locked or newly created. */
    void move(ProductStock stock, String type, BigDecimal delta, Long unitId, Long billId, Long billItemId, Long reversalOf) {
        stock.setQuantity(stock.getQuantity().add(delta));
        stocks.save(stock);
        StockMovement movement = new StockMovement();
        movement.setProductId(stock.getProductId());
        movement.setMovementType(type);
        movement.setQuantityDelta(delta);
        movement.setUnitId(unitId);
        movement.setBillId(billId);
        movement.setBillItemId(billItemId);
        movement.setReversalOfId(reversalOf);
        movement.setCreatedBy(SecurityUtils.getCurrentUserId());
        movements.save(movement);
    }

    private StockViews.Unit toView(StockUnit u) {
        return new StockViews.Unit(u.getId(), u.getStatus(), u.getImei1(), u.getImei2(), u.getSerialNumber());
    }
}
