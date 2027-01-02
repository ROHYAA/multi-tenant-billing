package com.mtbs.business.stock.repository;

import com.mtbs.business.stock.entity.StockReceiptLine;
import org.springframework.data.jpa.repository.JpaRepository;

public interface StockReceiptLineRepository extends JpaRepository<StockReceiptLine, Long> {
}
