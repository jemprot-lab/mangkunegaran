/**
 * Code.gs — Router Utama API & Helper Database Spreadsheet
 * Sistem Penjadwalan & Informasi Acara Pura Mangkunegaran (MN)
 *
 * Pasang bersama: Auth.gs, Schedule.gs, AdminMenu.gs
 * Deploy sebagai Web App: Execute as "Me", Who has access "Anyone"
 * (Keamanan dijaga penuh oleh token sesi server-side + RBAC + Restricted Spreadsheet).
 */

var TIMEZONE_ = 'Asia/Jakarta';
var WIB_OFFSET_MS_ = 7 * 60 * 60 * 1000;

var SHEET_NAMES_ = {
  PLACES: 'Places',
  EVENTS: 'Events',
  USERS: 'Users',
  SESSIONS: 'Sessions',
  AUDIT: 'AuditLog',
  LIVE_LINKS: 'LiveLinks'
};

var HEADERS_ = {
  Places: [
    'id_tempat',
    'nama_tempat',
    'warna',
    'status',
    'created_at',
    'updated_at',
    'urutan'
  ],
  Events: [
    'id_acara',
    'id_tempat',
    'nama_tempat_snapshot',
    'nama_acara',
    'tanggal_mulai',
    'tanggal_selesai',
    'is_full_day',
    'jam_mulai',
    'jam_selesai',
    'penanggung_jawab',
    'cp',
    'jenis_peserta',
    'jumlah_peserta',
    'created_by',
    'updated_by',
    'created_at',
    'updated_at'
  ],
  Users: [
    'id_user',
    'username',
    'nama_lengkap',
    'role',
    'password_salt',
    'password_hash',
    'status',
    'must_change_password',
    'failed_attempts',
    'locked_until',
    'created_at',
    'updated_at'
  ],
  Sessions: [
    'token_hash',
    'id_user',
    'username',
    'role',
    'created_at',
    'last_active_at',
    'expires_at',
    'revoked'
  ],
  AuditLog: [
    'id_log',
    'timestamp',
    'username',
    'role',
    'action',
    'target_type',
    'target_id',
    'detail'
  ],
  LiveLinks: [
    'id_link',
    'token_hash',
    'created_by',
    'created_at',
    'expires_at',
    'revoked'
  ]
};

var ROLE_ = {
  SUPER_ADMIN: 'super_admin',
  ADMIN: 'admin',
  VIEW_ONLY: 'view_only'
};

var SESSION_IDLE_MS_ = 30 * 60 * 1000;   // 30 menit sliding idle timeout
var SESSION_MAX_MS_ = 3 * 60 * 60 * 1000; // 3 jam maksimum umur sesi
var SESSION_TOUCH_MS_ = 5 * 60 * 1000;    // tulis last_active_at ke sheet tiap >= 5 menit
var LIVE_LINK_TTL_MS_ = 6 * 60 * 60 * 1000; // 6 jam masa berlaku Magic Link Live
var LOCKOUT_THRESHOLD_ = 5;
var LOCKOUT_DURATION_MS_ = 15 * 60 * 1000;
var HASH_ITERATIONS_ = 1000;
var SCRIPT_PROP_PEPPER_ = 'MN_AUTH_PEPPER';

/**
 * Health check statis tanpa mengembalikan data apa pun (Zero Data Leak).
 */
function doGet() {
  return jsonResponse_({
    ok: true,
    service: 'Mangkunegaran Schedule API',
    server_time: nowWibIso_(),
    message: 'Gunakan metode POST untuk mengakses API.'
  });
}

/**
 * Router utama POST HTTPS (Content-Type: text/plain;charset=utf-8).
 * Token tidak pernah dikirim lewat URL query string.
 */
function doPost(e) {
  var serverTime = nowWibIso_();
  try {
    if (!e || !e.postData || typeof e.postData.contents !== 'string') {
      throw createApiError_('VALIDATION_ERROR', 'Body permintaan tidak valid.');
    }

    var req;
    try {
      req = JSON.parse(e.postData.contents);
    } catch (parseErr) {
      throw createApiError_('VALIDATION_ERROR', 'Format JSON tidak valid.');
    }

    if (!req || typeof req !== 'object') {
      throw createApiError_('VALIDATION_ERROR', 'Payload permintaan harus berupa objek JSON.');
    }

    var action = cellToStr_(req.action).trim();
    var token = cellToStr_(req.token).trim();
    var payload = (req.payload && typeof req.payload === 'object') ? req.payload : {};

    if (!action) {
      throw createApiError_('VALIDATION_ERROR', 'Parameter action wajib diisi.');
    }

    // Endpoint tanpa token (hanya login)
    if (action === 'auth.login') {
      var loginData = handleLogin_(payload);
      return jsonResponse_({
        ok: true,
        server_time: nowWibIso_(),
        data: loginData,
        error: null
      });
    }

    // Endpoint khusus Live Magic Link (strictly read-only, divalidasi token_hash & TTL 6 jam)
    if (action === 'live.bootstrap') {
      var liveObj = validateLiveToken_(cellToStr_(payload.live_token).trim());
      return jsonResponse_({
        ok: true,
        server_time: nowWibIso_(),
        data: handleLiveBootstrap_(liveObj),
        error: null
      });
    }
    if (action === 'live.version') {
      var liveObjVer = validateLiveToken_(cellToStr_(payload.live_token).trim());
      return jsonResponse_({
        ok: true,
        server_time: nowWibIso_(),
        data: {
          id_link: liveObjVer.id_link,
          expires_at: liveObjVer.expires_at,
          data_version: getScheduleVersion_()
        },
        error: null
      });
    }

    // Seluruh endpoint lain wajib memiliki token sesi valid
    var session = validateSession_(token);
    var data;

    switch (action) {
      // Auth
      case 'auth.logout':
        data = handleLogout_(session, token);
        break;
      case 'auth.me':
        data = handleMe_(session);
        break;
      case 'auth.change_own_password':
        data = handleChangeOwnPassword_(session, payload);
        break;

      // Schedule & Events
      case 'schedule.version':
        data = handleScheduleVersion_(session);
        break;
      case 'schedule.bootstrap':
        data = handleScheduleBootstrap_(session, payload);
        break;
      case 'events.list':
        data = handleEventsList_(session, payload);
        break;
      case 'events.create':
        data = handleEventsCreate_(session, payload);
        break;
      case 'events.update':
        data = handleEventsUpdate_(session, payload);
        break;
      case 'events.delete':
        data = handleEventsDelete_(session, payload);
        break;

      // Places
      case 'places.list':
        data = handlePlacesList_(session, payload);
        break;
      case 'places.create':
        data = handlePlacesCreate_(session, payload);
        break;
      case 'places.update':
        data = handlePlacesUpdate_(session, payload);
        break;
      case 'places.delete':
        data = handlePlacesDelete_(session, payload);
        break;
      case 'places.reorder':
        data = handlePlacesReorder_(session, payload);
        break;

      // Users (Super Admin only; target hanya admin / view_only)
      case 'users.list':
        data = handleUsersList_(session);
        break;
      case 'users.create':
        data = handleUsersCreate_(session, payload);
        break;
      case 'users.update_status':
        data = handleUsersUpdateStatus_(session, payload);
        break;
      case 'users.reset_password':
        data = handleUsersResetPassword_(session, payload);
        break;
      case 'users.delete':
        data = handleUsersDelete_(session, payload);
        break;

      // Audit & Sessions (Super Admin only)
      case 'audit.list':
        data = handleAuditList_(session, payload);
        break;
      case 'sessions.list':
        data = handleSessionsList_(session);
        break;
      case 'sessions.revoke':
        data = handleSessionsRevoke_(session, payload);
        break;

      // Live Magic Links (Admin & Super Admin)
      case 'live.create':
        data = handleLiveCreate_(session);
        break;
      case 'live.list':
        data = handleLiveList_(session);
        break;
      case 'live.revoke':
        data = handleLiveRevoke_(session, payload);
        break;

      default:
        throw createApiError_('NOT_FOUND', 'Aksi API tidak dikenal.');
    }

    return jsonResponse_({
      ok: true,
      server_time: nowWibIso_(),
      data: data,
      error: null
    });
  } catch (err) {
    if (err && err.isApiError) {
      return jsonResponse_({
        ok: false,
        server_time: serverTime,
        data: null,
        error: {
          code: err.code,
          message: err.message,
          details: err.details || null
        }
      });
    }

    Logger.log('INTERNAL_ERROR: ' + (err && err.stack ? err.stack : String(err)));
    return jsonResponse_({
      ok: false,
      server_time: serverTime,
      data: null,
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Terjadi kesalahan pada server. Silakan coba lagi atau periksa konfigurasi Spreadsheet.',
        details: null
      }
    });
  }
}

function createApiError_(code, message, details) {
  var err = new Error(message);
  err.isApiError = true;
  err.code = code || 'INTERNAL_ERROR';
  err.details = details || null;
  return err;
}

function jsonResponse_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function nowWibIso_() {
  return formatWibIso_(new Date());
}

function formatWibIso_(date) {
  return Utilities.formatDate(date, TIMEZONE_, "yyyy-MM-dd'T'HH:mm:ss'+07:00'");
}

function getCurrentMonthWib_() {
  return Utilities.formatDate(new Date(), TIMEZONE_, 'yyyy-MM');
}

function getSpreadsheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) {
    throw createApiError_('INTERNAL_ERROR', 'Spreadsheet aktif tidak ditemukan. Pastikan skrip terhubung (Container-Bound) ke Spreadsheet.');
  }
  return ss;
}

function getSheet_(name) {
  var ss = getSpreadsheet_();
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    throw createApiError_(
      'INTERNAL_ERROR',
      'Sheet "' + name + '" belum tersedia. Jalankan menu Mangkunegaran Security > Setup Awal Database & Secret Key di Spreadsheet.'
    );
  }
  return sheet;
}

function readSheetObjects_(sheetName) {
  var sheet = getSheet_(sheetName);
  var headers = HEADERS_[sheetName];
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) {
    return [];
  }
  var values = sheet.getRange(2, 1, lastRow - 1, headers.length).getValues();
  var rows = [];
  for (var i = 0; i < values.length; i++) {
    var obj = { _rowIndex: i + 2 };
    for (var j = 0; j < headers.length; j++) {
      obj[headers[j]] = values[i][j];
    }
    rows.push(obj);
  }
  return rows;
}

function appendPlainTextRow_(sheetName, rowObj) {
  var sheet = getSheet_(sheetName);
  var headers = HEADERS_[sheetName];
  var rowValues = [];
  for (var i = 0; i < headers.length; i++) {
    var val = rowObj[headers[i]];
    rowValues.push(val === null || val === undefined ? '' : String(val));
  }
  var nextRow = sheet.getLastRow() + 1;
  var range = sheet.getRange(nextRow, 1, 1, headers.length);
  range.setNumberFormat('@');
  range.setValues([rowValues]);
  return nextRow;
}

function setPlainTextRow_(sheetName, rowIndex, rowObj) {
  var sheet = getSheet_(sheetName);
  var headers = HEADERS_[sheetName];
  var rowValues = [];
  for (var i = 0; i < headers.length; i++) {
    var val = rowObj[headers[i]];
    rowValues.push(val === null || val === undefined ? '' : String(val));
  }
  var range = sheet.getRange(rowIndex, 1, 1, headers.length);
  range.setNumberFormat('@');
  range.setValues([rowValues]);
}

function cellToStr_(val) {
  if (val === null || val === undefined) return '';
  if (val instanceof Date) return formatWibIso_(val);
  var s = String(val);
  if (s.charAt(0) === "'") s = s.substring(1);
  return s;
}

function cellToDateStr_(val) {
  if (val === null || val === undefined || val === '') return '';
  if (val instanceof Date) {
    return Utilities.formatDate(val, TIMEZONE_, 'yyyy-MM-dd');
  }
  var s = cellToStr_(val).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
    return s.substring(0, 10);
  }
  return s;
}

function cellToTimeStr_(val) {
  if (val === null || val === undefined || val === '') return '';
  if (val instanceof Date) {
    return Utilities.formatDate(val, TIMEZONE_, 'HH:mm');
  }
  var s = cellToStr_(val).trim();
  if (/^\d{1,2}:\d{2}/.test(s)) {
    var parts = s.split(':');
    var hh = ('0' + parts[0]).slice(-2);
    var mm = parts[1].substring(0, 2);
    return hh + ':' + mm;
  }
  return s;
}

function cellToBool_(val) {
  if (val === true) return true;
  if (val === false || val === null || val === undefined) return false;
  var s = String(val).trim().toUpperCase();
  return s === 'TRUE' || s === '1' || s === 'YES' || s === 'YA';
}

function cellToNumber_(val, fallback) {
  if (val === null || val === undefined || val === '') {
    return fallback !== undefined ? fallback : 0;
  }
  var n = Number(val);
  return isNaN(n) ? (fallback !== undefined ? fallback : 0) : n;
}

function withScriptLock_(timeoutMs, fn) {
  var lock = LockService.getScriptLock();
  var acquired = lock.tryLock(timeoutMs || 15000);
  if (!acquired) {
    throw createApiError_('SERVER_BUSY', 'Server sedang sibuk memproses permintaan lain. Silakan coba beberapa detik lagi.');
  }
  try {
    return fn();
  } finally {
    try {
      lock.releaseLock();
    } catch (ignore) {}
  }
}

function sanitizeAuditDetail_(str) {
  return cellToStr_(str).replace(/\s+/g, ' ').trim().substring(0, 240);
}

/**
 * Pastikan sheet LiveLinks tersedia (otomatis dibuat bila deployment lama belum memilikinya).
 */
function ensureLiveLinksSheet_() {
  var ss = getSpreadsheet_();
  var sheet = ss.getSheetByName(SHEET_NAMES_.LIVE_LINKS);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAMES_.LIVE_LINKS);
    var headers = HEADERS_.LiveLinks;
    var headerRange = sheet.getRange(1, 1, 1, headers.length);
    headerRange.setNumberFormat('@');
    headerRange.setValues([headers]);
    headerRange.setBackground('#0F4C3A');
    headerRange.setFontColor('#FFFFFF');
    headerRange.setFontWeight('bold');
    sheet.setFrozenRows(1);
    if (sheet.getMaxRows() >= 2) {
      sheet.getRange(2, 1, sheet.getMaxRows() - 1, headers.length).setNumberFormat('@');
    }
  }
  return sheet;
}
