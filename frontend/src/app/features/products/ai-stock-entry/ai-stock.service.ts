import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiClient } from '../../../core/api/api-client';
import { AiStockDraft } from './ai-stock.model';

@Injectable({ providedIn: 'root' })
export class AiStockService {
  private readonly api = inject(ApiClient);

  analyze(photos: File[]): Observable<AiStockDraft> {
    const formData = new FormData();
    photos.forEach((photo) => formData.append('images[]', photo, photo.name));
    return this.api.postFormData<AiStockDraft>('/ai-stock/analyze', formData);
  }
}
