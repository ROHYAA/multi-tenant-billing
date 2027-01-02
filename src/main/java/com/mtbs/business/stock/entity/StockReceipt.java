package com.mtbs.business.stock.entity;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;

@Entity
@Table(name = "stock_receipts")
@Getter
@Setter
@NoArgsConstructor
public class StockReceipt {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    private String supplierName;
    private String supplierInvoiceNumber;
    private LocalDate purchaseDate;
    private String idempotencyKey;
    private String requestHash;
    private Long createdBy;
    private Instant createdAt = Instant.now();
}
