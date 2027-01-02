export const environment = {
  production: false,
  apiBaseUrl: 'http://localhost:8082/api/v1',
  nativeClient: false,
  adsenseClient: '',
  adsenseSlot: '',
  /** AI stock entry needs the Laravel API; the Java API has no such endpoint. */
  aiStockEntry: false,
  /** Receiving stock, unit tracking and history; both APIs have these. */
  stockTracking: true,
};
