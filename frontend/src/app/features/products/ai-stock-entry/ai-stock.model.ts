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

export interface AiStockDraft {
  analysisId: string;
  product: Record<AiTextField | 'imei1' | 'imei2', string | null> & { serialNumbers: string[] };
  confidence: Record<string, number>;
  fieldsRequiringVerification: string[];
  warnings: string[];
}
