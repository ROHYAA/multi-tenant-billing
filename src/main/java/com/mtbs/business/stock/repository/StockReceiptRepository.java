package com.mtbs.business.stock.repository;

import com.mtbs.business.stock.entity.StockReceipt;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface StockReceiptRepository extends JpaRepository<StockReceipt, Long> {

    Optional<StockReceipt> findByIdempotencyKey(String idempotencyKey);
}
