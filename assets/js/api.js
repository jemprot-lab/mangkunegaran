/**
 * api.js — Client API GAS via HTTPS POST, Token sessionStorage & Auto-Logout
 * Token tidak pernah dikirim lewat URL query string dan tidak disimpan di localStorage.
 */
(function (global) {
  'use strict';

  var cfg = global.MN_CONFIG;
  var serverTimeOffsetMs = 0;
  var lastActivityAt = Date.now();
  var onAutoLogoutCallback = null;
  var idleTimerId = null;

  function isConfigured() {
    var url = (cfg && cfg.GAS_WEB_APP_URL) || '';
    return /^https:\/\/script\.google\.com\/macros\/s\/.+\/exec/.test(url.trim());
  }

  function getSession() {
    try {
      var raw = sessionStorage.getItem(cfg.SESSION_STORAGE_KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (!parsed || !parsed.token || !parsed.user) return null;
      return parsed;
    } catch (e) {
      return null;
    }
  }

  function setSession(sessionObj) {
    lastActivityAt = Date.now();
    sessionStorage.setItem(cfg.SESSION_STORAGE_KEY, JSON.stringify({
      token: sessionObj.token,
      expires_at: sessionObj.expires_at,
      user: sessionObj.user
    }));
  }

  function updateSessionUser(userObj) {
    var current = getSession();
    if (!current) return;
    current.user = Object.assign({}, current.user, userObj);
    sessionStorage.setItem(cfg.SESSION_STORAGE_KEY, JSON.stringify(current));
  }

  function clearSession() {
    try {
      sessionStorage.removeItem(cfg.SESSION_STORAGE_KEY);
    } catch (e) {}
  }

  function getServerTimeOffsetMs() {
    return serverTimeOffsetMs;
  }

  function syncServerTime(serverTimeIso) {
    if (!serverTimeIso) return;
    var parsed = Date.parse(serverTimeIso);
    if (!isNaN(parsed)) {
      serverTimeOffsetMs = parsed - Date.now();
    }
  }

  function markActivity() {
    lastActivityAt = Date.now();
  }

  function initIdleWatcher(onLogout) {
    onAutoLogoutCallback = onLogout;
    var events = ['click', 'keydown', 'mousemove', 'touchstart', 'scroll'];
    for (var i = 0; i < events.length; i++) {
      document.addEventListener(events[i], markActivity, { passive: true });
    }
    if (idleTimerId) clearInterval(idleTimerId);
    idleTimerId = setInterval(function () {
      var sess = getSession();
      if (!sess) return;
      var idleTooLong = (Date.now() - lastActivityAt) > cfg.IDLE_TIMEOUT_MS;
      var expMs = sess.expires_at ? Date.parse(sess.expires_at) : Infinity;
      var expired = !isNaN(expMs) && (Date.now() + serverTimeOffsetMs) > expMs;
      if (idleTooLong || expired) {
        clearSession();
        if (typeof onAutoLogoutCallback === 'function') {
          onAutoLogoutCallback(
            idleTooLong
              ? 'Sesi berakhir otomatis karena tidak ada aktivitas selama 45 menit.'
              : 'Masa berlaku sesi telah habis. Silakan login kembali.'
          );
        }
      }
    }, 15000);
  }

  function ApiError(code, message, details) {
    this.name = 'ApiError';
    this.code = code || 'INTERNAL_ERROR';
    this.message = message || 'Terjadi kesalahan saat menghubungi server.';
    this.details = details || null;
  }
  ApiError.prototype = Object.create(Error.prototype);

  async function apiCall(action, payload, options) {
    var opts = options || {};
    if (!isConfigured()) {
      throw new ApiError(
        'NOT_CONFIGURED',
        'URL Web App Google Apps Script belum diatur di assets/js/config.js.'
      );
    }

    var sess = getSession();
    var token = opts.skipAuth ? '' : (sess ? sess.token : '');

    var response;
    try {
      response = await fetch(cfg.GAS_WEB_APP_URL.trim(), {
        method: 'POST',
        headers: {
          'Content-Type': 'text/plain;charset=utf-8'
        },
        body: JSON.stringify({
          action: action,
          token: token,
          payload: payload || {}
        }),
        redirect: 'follow',
        cache: 'no-store'
      });
    } catch (networkErr) {
      throw new ApiError(
        'NETWORK_ERROR',
        'Tidak dapat terhubung ke server GAS. Periksa koneksi internet atau URL deployment Web App.'
      );
    }

    var json;
    try {
      json = await response.json();
    } catch (parseErr) {
      throw new ApiError(
        'INVALID_RESPONSE',
        'Respons server tidak valid. Pastikan Web App GAS di-deploy dengan akses "Anyone".'
      );
    }

    if (json && json.server_time) {
      syncServerTime(json.server_time);
    }

    if (!json || json.ok !== true) {
      var errObj = (json && json.error) || {};
      var code = errObj.code || 'INTERNAL_ERROR';
      var message = errObj.message || 'Permintaan gagal diproses.';

      if (
        !opts.skipAuth &&
        !opts.suppressAuthLogout &&
        (code === 'UNAUTHORIZED' || code === 'SESSION_EXPIRED') &&
        sess
      ) {
        clearSession();
        if (typeof onAutoLogoutCallback === 'function') {
          onAutoLogoutCallback(message);
        }
      }

      throw new ApiError(code, message, errObj.details || null);
    }

    markActivity();
    return json.data;
  }

  function apiCallLive(action, liveToken, payload) {
    return apiCall(
      action,
      Object.assign({ live_token: liveToken || '' }, payload || {}),
      { skipAuth: true, suppressAuthLogout: true }
    );
  }

  global.MN_API = {
    isConfigured: isConfigured,
    getSession: getSession,
    setSession: setSession,
    updateSessionUser: updateSessionUser,
    clearSession: clearSession,
    getServerTimeOffsetMs: getServerTimeOffsetMs,
    initIdleWatcher: initIdleWatcher,
    apiCall: apiCall,
    apiCallLive: apiCallLive,
    ApiError: ApiError
  };
})(window);
