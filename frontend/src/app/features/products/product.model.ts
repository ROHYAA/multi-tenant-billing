/** Mirrors com.mtbs.business.product.dto.ProductResponse. */
export interface Product {
  id: number;
  name: string;
  description?: string;
  price: number;
  taxPercentage: number;
  hsnSacCode?: string;
  imei?: string;
  unit?: string;
  usedPhonePurchaseId?: number | null;
  /** Set only for stock-tracked products (Laravel API). */
  inventory?: { trackingMode: 'QUANTITY' | 'SERIALIZED'; onHand: number; reorderLevel?: number; lowStock?: boolean } | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

/** Mirrors com.mtbs.business.product.dto.CreateProductRequest. */
export interface CreateProductRequest {
  name: string;
  description?: string | null;
  price: number;
  taxPercentage?: number | null;
  hsnSacCode?: string | null;
  imei?: string | null;
  unit?: string | null;
}

/** Mirrors com.mtbs.business.product.dto.UpdateProductRequest — all fields optional. */
export type UpdateProductRequest = Partial<CreateProductRequest>;
