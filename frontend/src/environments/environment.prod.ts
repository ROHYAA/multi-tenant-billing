export const environment = {
  production: true,
  // Same-origin in production (Angular build served behind the same reverse
  // proxy/host as the API) — override at build time if that's ever not true.
  apiBaseUrl: '/api/v1',
  nativeClient: false,
  adsenseClient: '',
  adsenseSlot: '',
  /** AI stock entry needs the Laravel API; the Java API has no such endpoint. */
  aiStockEntry: false,
  /** Receiving stock, unit tracking and history; both APIs have these. */
  stockTracking: true,
};
