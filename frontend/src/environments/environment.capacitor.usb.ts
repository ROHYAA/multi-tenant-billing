export const environment = {
  production: true,
  /**
   * Physical phone connected to this PC by USB. Run `adb reverse tcp:8000 tcp:8000`
   * so the phone's localhost:8000 reaches backend-laravel/scripts/lan-server.mjs over the
   * cable (no Wi-Fi needed). Build with `npm run cap:sync:usb`.
   */
  apiBaseUrl: 'http://localhost:8000/api/v1',
  nativeClient: true,
  adsenseClient: '',
  adsenseSlot: '',
  /** AI stock entry needs the Laravel API; the Java API has no such endpoint. */
  aiStockEntry: true,
  /** Receiving stock, unit tracking and history; both APIs have these. */
  stockTracking: true,
};
