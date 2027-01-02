package com.mtbs.business.stock.entity;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;

@Entity
@Table(name = "product_stock")
@Getter
@Setter
@NoArgsConstructor
public class ProductStock {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    private Long productId;
    private String trackingMode;
    private BigDecimal quantity = BigDecimal.ZERO;
    private String brand;
    private String model;
    private String ram;
    private String storage;
    private String colour;
    private String variantLabel;
    private String barcode;
}
