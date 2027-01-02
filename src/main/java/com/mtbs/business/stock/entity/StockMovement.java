package com.mtbs.business.stock.entity;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;

@Entity
@Table(name = "stock_movements")
@Getter
@Setter
@NoArgsConstructor
public class StockMovement {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    private Long productId;
    private String movementType;
    private BigDecimal quantityDelta;
    private Long unitId;
    private Long billId;
    private Long billItemId;
    private Long reversalOfId;
    private Long createdBy;
    private Instant createdAt = Instant.now();
}
