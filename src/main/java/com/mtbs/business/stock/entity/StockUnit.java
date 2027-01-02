package com.mtbs.business.stock.entity;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;

@Entity
@Table(name = "stock_units")
@Getter
@Setter
@NoArgsConstructor
public class StockUnit {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    private Long productId;
    private Long receiptLineId;
    private String status;
    private String imei1;
    private String imei2;
    private String serialNumber;
    
    public String label() {
        return imei1 != null ? "IMEI " + imei1 : imei2 != null ? "IMEI " + imei2 : "S/N " + serialNumber;
    }
}
