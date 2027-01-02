import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiClient } from '../../core/api/api-client';
import { PageResponse } from '../../core/models/api-response.model';
import { Product } from '../products/product.model';

export interface ReceiptSummary {
  id: number;
  receiptNumber: string;
  status: 'CONFIRMED' | 'VOIDED';
  supplierName: string | null;
  supplierInvoiceNumber: string | null;
  purchaseDate: string;
  lines: { id: number; productName: string | null; quantity: number; purchaseUnitCost: number; onHand: number }[];
}

export interface OpeningStockRequest {
  idempotencyKey: string;
  supplierName: string;
  purchaseDate: string;
  items: {
    existingProductId: number;
    variant: { trackingMode: 'QUANTITY' };
    quantity: number;
    purchaseUnitCost: number;
  }[];
}

@Injectable({ providedIn: 'root' })
export class StockReceiptsService {
  private readonly api = inject(ApiClient);

  list(page: number): Observable<PageResponse<ReceiptSummary>> {
    return this.api.get<PageResponse<ReceiptSummary>>('/stock-receipts', { page, size: 20 });
  }

  void(id: number): Observable<ReceiptSummary> {
    return this.api.post<ReceiptSummary>(`/stock-receipts/${id}/void`);
  }

  receive(request: OpeningStockRequest): Observable<ReceiptSummary> {
    return this.api.post<ReceiptSummary>('/stock-receipts', request);
  }

  activeProducts(): Observable<Product[]> {
    return this.api.get<Product[]>('/products/active');
  }

  lowStock(): Observable<Product[]> {
    return this.api.get<Product[]>('/stock/low');
  }
}
