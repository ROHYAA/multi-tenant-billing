package com.mtbs.business.stock.repository;

import com.mtbs.business.stock.entity.StockIdentifier;
import org.springframework.data.jpa.repository.JpaRepository;

public interface StockIdentifierRepository extends JpaRepository<StockIdentifier, Long> {

    boolean existsByIdentifierTypeAndIdentifier(String identifierType, String identifier);
}
