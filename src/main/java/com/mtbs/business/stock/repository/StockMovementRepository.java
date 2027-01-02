package com.mtbs.business.stock.repository;

import com.mtbs.business.stock.entity.StockMovement;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface StockMovementRepository extends JpaRepository<StockMovement, Long> {

    List<StockMovement> findTop200ByProductIdOrderByIdDesc(Long productId);

    List<StockMovement> findAllByBillIdAndMovementTypeOrderByProductIdAscIdAsc(Long billId, String movementType);

    boolean existsByReversalOfId(Long reversalOfId);
}
