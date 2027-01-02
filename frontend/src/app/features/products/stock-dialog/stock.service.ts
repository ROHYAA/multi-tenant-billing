import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiClient } from '../../../core/api/api-client';

export interface StockDetail {
  trackingMode: 'QUANTITY' | 'SERIALIZED' | null;
  onHand: number;
  reorderLevel?: number;
  units: { id: number; status: 'IN_STOCK' | 'DAMAGED' | 'LOST'; imei1: string | null; serialNumber: string | null }[];
  movements: { id: number; type: string; quantity: number; unit?: string | null; reason: string | null; createdAt: string }[];
}

export interface StockAdjustment {
  idempotencyKey: string;
  type: 'ADJUSTMENT' | 'DAMAGE' | 'LOSS';
  quantity: number | null;
  unitId: number | null;
  reason: string;
}

@Injectable({ providedIn: 'root' })
export class StockService {
  private readonly api = inject(ApiClient);

  get(productId: number): Observable<StockDetail> {
    return this.api.get<StockDetail>(`/products/${productId}/stock`);
  }

  setReorderLevel(productId: number, reorderLevel: number | null): Observable<StockDetail> {
    return this.api.put<StockDetail>(`/products/${productId}/reorder-level`, { reorderLevel });
  }

  adjust(productId: number, request: StockAdjustment): Observable<StockDetail> {
    return this.api.post<StockDetail>(`/products/${productId}/stock-adjustments`, request);
  }
}
