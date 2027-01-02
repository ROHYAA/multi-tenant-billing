/** Minimal slice of com.mtbs.business.product.dto.ProductResponse this feature reads. */
export interface Product {
  id: number;
  name: string;
  price: number;
  taxPercentage: number;
  imei?: string;
  /** Set when this product is a second-hand phone bought in via Used Phones. */
  usedPhonePurchaseId?: number | null;
  /** Set only for stock-tracked products (Laravel API). */
  inventory?: { trackingMode: 'QUANTITY' | 'SERIALIZED'; onHand: number } | null;
  isActive: boolean;
}

export interface StockUnit {
  id: number;
  imei1: string | null;
  imei2: string | null;
  serialNumber: string | null;
}

/**
 * UI-only cart line — nothing here is persisted until Save. CGST/SGST are
 * tracked as separate editable rates (standard intra-state GST split) rather
 * than one combined "tax %" field — the backend still only stores one
 * combined taxPercentage per line, computed as cgstPercentage + sgstPercentage
 * when the bill is submitted.
 */
export interface CartLine {
  localId: string;
  productId: number | null;
  description: string;
  imei?: string | null;
  /** Set for stock-tracked products, so an edited price still reduces stock. */
  stockProductId?: number | null;
  inventoryUnitId?: number | null;
  unitLabel?: string | null;
  quantity: number;
  unitPrice: number;
  cgstPercentage: number;
  sgstPercentage: number;
}

/** Matches backend PaymentMethod enum exactly (CASH, CARD, UPI, NETBANKING, BANK_TRANSFER, CREDIT). */
export type PaymentMethod = 'CASH' | 'CARD' | 'UPI' | 'NETBANKING' | 'BANK_TRANSFER' | 'CREDIT';

/** Mirrors com.mtbs.business.invoice.dto.CreateBillRequest. */
export interface CreateBillRequest {
  customerId: number;
  notes?: string | null;
  discountAmount?: number;
  items: {
    productId?: number | null;
    description?: string;
    imei?: string | null;
    stockProductId?: number | null;
    inventoryUnitId?: number | null;
    quantity: number;
    unitPrice?: number;
    taxPercentage?: number;
  }[];
}

/** Minimal slice of com.mtbs.business.invoice.dto.BillResponse this feature reads. */
export interface Bill {
  id: number;
  invoiceNumber: string;
  customerId: number;
  customerName: string;
  customerPhone?: string | null;
  status: 'DRAFT' | 'OPEN' | 'PAID' | 'VOID' | 'UNCOLLECTIBLE';
  subtotal: number;
  taxAmount: number;
  discountAmount: number;
  totalAmount: number;
  currency: string;
  createdAt: string;
  items?: BillLine[];
}

export interface BillLine {
  id: number;
  description: string;
  imei?: string | null;
  quantity: number;
  /** True when finalizing this line reduced stock (Laravel API). */
  stockTracked?: boolean;
  returnedQuantity?: number;
}

/** Mirrors com.mtbs.business.payment.dto.RecordPaymentRequest. */
export interface RecordPaymentRequest {
  amount: number;
  method: PaymentMethod;
  notes?: string | null;
  /** ISO-8601 instant. Optional — defaults to now server-side; set to backdate an offline payment. */
  paidAt?: string;
}
