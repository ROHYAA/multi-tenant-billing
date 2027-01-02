export const environment = {
  production: true,
  /**
   * Public HTTPS Laravel API. Replace the host before `npm run cap:release`.
   * Capacitor's WebView origin is https://localhost — add that to CORS.
   */
  apiBaseUrl: 'https://REPLACE_WITH_YOUR_API_HOST/api/v1',
  nativeClient: true,
  adsenseClient: '',
  adsenseSlot: '',
  /** AI stock entry needs the Laravel API; the Java API has no such endpoint. */
  aiStockEntry: true,
  /** Receiving stock, unit tracking and history; both APIs have these. */
  stockTracking: true,
};
