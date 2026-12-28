import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { ApiClient } from '../../../core/api/api-client';
import { Product } from '../product.model';
import { AiStockDraft, StockReceipt, StockReceiptRequest } from './ai-stock.model';

@Injectable({ providedIn: 'root' })
export class AiStockService {
  private readonly api = inject(ApiClient);

  receive(request: StockReceiptRequest): Observable<StockReceipt> {
    return this.api.post<StockReceipt>('/stock-receipts', request);
  }

  /** Products stock can be added to. Single phones (own IMEI) are excluded. */
  stockableProducts(): Observable<Product[]> {
    return this.api
      .get<Product[]>('/products/active')
      .pipe(map((products) => products.filter((p) => !p.imei && !p.usedPhonePurchaseId)));
  }

  analyze(photos: File[]): Observable<AiStockDraft> {
    const formData = new FormData();
    photos.forEach((photo) => formData.append('images[]', photo, photo.name));
    return this.api.postFormData<AiStockDraft>('/ai-stock/analyze', formData);
  }
}
