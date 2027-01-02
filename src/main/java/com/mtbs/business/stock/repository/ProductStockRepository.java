package com.mtbs.business.stock.repository;

import com.mtbs.business.stock.entity.ProductStock;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ProductStockRepository extends JpaRepository<ProductStock, Long> {

    Optional<ProductStock> findByProductId(Long productId);

    List<ProductStock> findAllByProductIdIn(Collection<Long> productIds);

    /** Locks the row until the transaction ends, so two sales cannot take the same stock. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select s from ProductStock s where s.productId = :productId")
    Optional<ProductStock> lockByProductId(@Param("productId") Long productId);
}
