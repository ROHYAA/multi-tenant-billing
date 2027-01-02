package com.mtbs.business.stock.repository;

import com.mtbs.business.stock.entity.StockUnit;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface StockUnitRepository extends JpaRepository<StockUnit, Long> {

    List<StockUnit> findAllByProductIdOrderByIdAsc(Long productId);
}
