/** Mirrors backend-laravel AiStockAnalysisService. Money, quantity and supplier are never AI-supplied. */
export const AI_TEXT_FIELDS = [
  'brand',
  'model',
  'modelNumber',
  'category',
  'manufacturer',
  'ram',
  'storage',
  'colour',
  'variantLabel',
  'barcode',
  'description',
] as const;

export type AiTextField = (typeof AI_TEXT_FIELDS)[number];

/** Mirrors backend-laravel StockController::store. */
export interface StockReceiptRequest {
  idempotencyKey: string;
  analysisIds: string[];
  supplierName: string | null;
  supplierInvoiceNumber: string | null;
  purchaseDate: string;
  items: {
    existingProductId: number | null;
    product: {
      name: string;
      description: string | null;
      sellingPrice: number;
      taxPercentage: number;
      hsnSacCode: string | null;
      unitOfMeasure: string | null;
    } | null;
    family: Record<'brand' | 'model' | 'modelNumber' | 'category' | 'manufacturer', string | null>;
    variant: Record<'ram' | 'storage' | 'colour' | 'variantLabel' | 'barcode', string | null> & {
      trackingMode: 'QUANTITY' | 'SERIALIZED';
    };
    quantity: number;
    purchaseUnitCost: number;
    units: Record<'imei1' | 'imei2' | 'serialNumber', string | null>[];
  }[];
}

export interface StockReceipt {
  id: number;
  receiptNumber: string;
}

export interface AiStockDraft {
  analysisId: string;
  product: Record<AiTextField | 'imei1' | 'imei2', string | null> & { serialNumbers: string[] };
  confidence: Record<string, number>;
  fieldsRequiringVerification: string[];
  warnings: string[];
}
