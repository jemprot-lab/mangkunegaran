/**
 * config.js — Konfigurasi Frontend (tanpa secret key / password / token)
 * Isi GAS_WEB_APP_URL dengan URL hasil Deploy Web App Google Apps Script.
 */
window.MN_CONFIG = {
  GAS_WEB_APP_URL: 'https://script.google.com/macros/s/AKfycbyo9YMi4qFqBY3NlEVzHoM--TWHHOIszZI_Qp4EIqCFBvm-dVC_TCBlEp4-E0ZsASXFiQ/exec',
  AUTO_REFRESH_MS: 3 * 60 * 1000,     // Silent refresh penuh dari GAS tiap 3 menit
  VERSION_POLL_MS: 10 * 1000,         // Cek ringan versi data tiap 10 detik (auto-refresh saat ada CRUD)
  LIVE_TICK_MS: 30 * 1000,            // Evaluasi status live lokal tiap 30 detik
  IDLE_TIMEOUT_MS: 30 * 60 * 1000,    // Auto-logout jika tidak aktif 30 menit
  SOON_THRESHOLD_MS: 60 * 60 * 1000,  // Badge "Segera Dimulai" <= 60 menit sebelum mulai
  SESSION_STORAGE_KEY: 'mn_session_v1',
  LIVE_STORAGE_KEY: 'mn_live_link_v1',
  PLACE_COLOR_PRESETS: [
    '#0F4C3A',
    '#1E6B52',
    '#B5942B',
    '#7C5C2B',
    '#2C5F6E',
    '#6B3F4A',
    '#4A5D23',
    '#3E4A61'
  ]
};
