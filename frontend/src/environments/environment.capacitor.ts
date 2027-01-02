export const environment = {
  production: true,
  /**
   * Physical phone on the same Wi‑Fi as this PC (10.0.0.56).
   * Emulator instead: http://10.0.2.2:8000/api/v1
   * Store/release: HTTPS host in environment.capacitor.prod.ts
   */
  apiBaseUrl: 'http://10.0.0.56:8000/api/v1',
  nativeClient: true,
  adsenseClient: '',
  adsenseSlot: '',
  /** AI stock entry needs the Laravel API; the Java API has no such endpoint. */
  aiStockEntry: true,
  /** Receiving stock, unit tracking and history; both APIs have these. */
  stockTracking: true,
};
