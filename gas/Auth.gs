/**
 * Auth.gs — Autentikasi, Hashing 1-Arah, Token Sesi, RBAC, Lockout & AuditLog
 * Sistem Penjadwalan & Informasi Acara Pura Mangkunegaran (MN)
 */

function getPepper_() {
  var props = PropertiesService.getScriptProperties();
  var pepper = props.getProperty(SCRIPT_PROP_PEPPER_);
  if (!pepper || pepper.length < 32) {
    throw createApiError_(
      'INTERNAL_ERROR',
      'Secret key keamanan belum diinisialisasi. Jalankan menu Mangkunegaran Security > Setup Awal Database & Secret Key.'
    );
  }
  return pepper;
}

function bytesToHex_(bytes) {
  var hex = '';
  for (var i = 0; i < bytes.length; i++) {
    var b = bytes[i] < 0 ? bytes[i] + 256 : bytes[i];
    var h = b.toString(16);
    hex += (h.length === 1 ? '0' + h : h);
  }
  return hex;
}

function sha256Hex_(text) {
  var digest = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    String(text),
    Utilities.Charset.UTF_8
  );
  return bytesToHex_(digest);
}

function generateRandomHex_(length) {
  var raw = '';
  while (raw.length < length) {
    raw += sha256Hex_(
      Utilities.getUuid() + '|' +
      Utilities.getUuid() + '|' +
      Date.now() + '|' +
      Math.random()
    );
  }
  return raw.substring(0, length);
}

function constantTimeEquals_(a, b) {
  var strA = String(a || '');
  var strB = String(b || '');
  if (strA.length !== strB.length) return false;
  var diff = 0;
  for (var i = 0; i < strA.length; i++) {
    diff |= strA.charCodeAt(i) ^ strB.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Hash password 1-arah: Salted Iterative HMAC-SHA256 + Secret Pepper (ScriptProperties).
 */
function hashPassword_(password, salt) {
  var pepper = getPepper_();
  var pwd = String(password || '');
  var slt = String(salt || '');
  var current = bytesToHex_(
    Utilities.computeHmacSha256Signature(
      slt + ':' + pwd + ':' + pepper,
      pepper,
      Utilities.Charset.UTF_8
    )
  );
  for (var i = 1; i < HASH_ITERATIONS_; i++) {
    current = bytesToHex_(
      Utilities.computeHmacSha256Signature(
        current + ':' + slt + ':' + i,
        pepper,
        Utilities.Charset.UTF_8
      )
    );
  }
  return current;
}

function generateSessionToken_() {
  var pepper = getPepper_();
  return sha256Hex_(
    Utilities.getUuid() + '|' +
    Utilities.getUuid() + '|' +
    Utilities.getUuid() + '|' +
    Date.now() + '|' +
    Math.random() + '|' +
    pepper
  );
}

function cacheSession_(tokenHash, sessionData) {
  try {
    var cache = CacheService.getScriptCache();
    cache.put('sess_' + tokenHash, JSON.stringify(sessionData), 21600); // max 6 jam cache
  } catch (ignore) {}
}

function removeCachedSession_(tokenHash) {
  try {
    if (!tokenHash) return;
    CacheService.getScriptCache().remove('sess_' + tokenHash);
  } catch (ignore) {}
}

function writeAuditLog_(username, role, action, targetType, targetId, detail) {
  try {
    var idLog = 'LOG-' + Utilities.formatDate(new Date(), TIMEZONE_, 'yyyyMMddHHmmss') + '-' + generateRandomHex_(4).toUpperCase();
    appendPlainTextRow_(SHEET_NAMES_.AUDIT, {
      id_log: idLog,
      timestamp: nowWibIso_(),
      username: cellToStr_(username),
      role: cellToStr_(role),
      action: cellToStr_(action),
      target_type: cellToStr_(targetType),
      target_id: cellToStr_(targetId),
      detail: sanitizeAuditDetail_(detail)
    });
  } catch (ignore) {
    // Logging tidak boleh menggagalkan transaksi utama
  }
}

function requireRole_(session, allowedRoles) {
  if (!session || allowedRoles.indexOf(session.role) === -1) {
    throw createApiError_('FORBIDDEN', 'Anda tidak memiliki hak akses untuk tindakan ini.');
  }
}

function findUserRowByUsername_(usernameNorm) {
  var users = readSheetObjects_(SHEET_NAMES_.USERS);
  for (var i = 0; i < users.length; i++) {
    if (cellToStr_(users[i].username).trim().toLowerCase() === usernameNorm) {
      return users[i];
    }
  }
  return null;
}

function findUserRowById_(idUser) {
  var users = readSheetObjects_(SHEET_NAMES_.USERS);
  for (var i = 0; i < users.length; i++) {
    if (cellToStr_(users[i].id_user).trim() === idUser) {
      return users[i];
    }
  }
  return null;
}

function normalizeUserObject_(row) {
  return {
    id_user: cellToStr_(row.id_user),
    username: cellToStr_(row.username).toLowerCase(),
    nama_lengkap: cellToStr_(row.nama_lengkap),
    role: cellToStr_(row.role),
    status: cellToStr_(row.status),
    must_change_password: cellToBool_(row.must_change_password),
    failed_attempts: cellToNumber_(row.failed_attempts, 0),
    locked_until: cellToStr_(row.locked_until),
    created_at: cellToStr_(row.created_at),
    updated_at: cellToStr_(row.updated_at)
  };
}

function validatePasswordStrength_(password) {
  var pwd = String(password || '');
  if (pwd.length < 8) {
    throw createApiError_('VALIDATION_ERROR', 'Password minimal 8 karakter.');
  }
  if (pwd.length > 128) {
    throw createApiError_('VALIDATION_ERROR', 'Password maksimal 128 karakter.');
  }
  return pwd;
}

function validateUsername_(username) {
  var u = String(username || '').trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,32}$/.test(u)) {
    throw createApiError_('VALIDATION_ERROR', 'Username harus 3–32 karakter (huruf kecil, angka, titik, garis bawah, atau strip).');
  }
  return u;
}

function revokeUserSessions_(idUser, exceptTokenHash) {
  var sheet = getSheet_(SHEET_NAMES_.SESSIONS);
  var sessions = readSheetObjects_(SHEET_NAMES_.SESSIONS);
  var count = 0;
  for (var i = 0; i < sessions.length; i++) {
    var row = sessions[i];
    var rowHash = cellToStr_(row.token_hash);
    if (
      cellToStr_(row.id_user) === idUser &&
      !cellToBool_(row.revoked) &&
      (!exceptTokenHash || rowHash !== exceptTokenHash)
    ) {
      row.revoked = 'TRUE';
      setPlainTextRow_(SHEET_NAMES_.SESSIONS, row._rowIndex, row);
      removeCachedSession_(rowHash);
      count++;
    }
  }
  return count;
}

/**
 * Validasi token sesi dari CacheService + fallback Sheet Sessions.
 */
function validateSession_(rawToken) {
  if (!rawToken || rawToken.length < 32) {
    throw createApiError_('UNAUTHORIZED', 'Sesi tidak valid. Silakan login kembali.');
  }

  var tokenHash = sha256Hex_(rawToken);
  var nowMs = Date.now();
  var cacheKey = 'sess_' + tokenHash;
  var cache = CacheService.getScriptCache();
  var sess = null;

  try {
    var cached = cache.get(cacheKey);
    if (cached) {
      sess = JSON.parse(cached);
    }
  } catch (ignore) {}

  var sheetRow = null;
  if (!sess) {
    var rows = readSheetObjects_(SHEET_NAMES_.SESSIONS);
    for (var i = 0; i < rows.length; i++) {
      if (cellToStr_(rows[i].token_hash) === tokenHash) {
        sheetRow = rows[i];
        break;
      }
    }
    if (!sheetRow) {
      throw createApiError_('UNAUTHORIZED', 'Sesi tidak ditemukan. Silakan login kembali.');
    }
    if (cellToBool_(sheetRow.revoked)) {
      throw createApiError_('SESSION_EXPIRED', 'Sesi telah berakhir atau dicabut. Silakan login kembali.');
    }
    sess = {
      token_hash: tokenHash,
      id_user: cellToStr_(sheetRow.id_user),
      username: cellToStr_(sheetRow.username),
      role: cellToStr_(sheetRow.role),
      created_at: cellToStr_(sheetRow.created_at),
      last_active_at: cellToStr_(sheetRow.last_active_at),
      expires_at: cellToStr_(sheetRow.expires_at),
      last_persisted_ms: new Date(cellToStr_(sheetRow.last_active_at)).getTime() || nowMs,
      _rowIndex: sheetRow._rowIndex
    };
  }

  var expiresMs = new Date(sess.expires_at).getTime();
  var lastActiveMs = new Date(sess.last_active_at).getTime();

  if (isNaN(expiresMs) || nowMs > expiresMs) {
    removeCachedSession_(tokenHash);
    if (sheetRow) {
      sheetRow.revoked = 'TRUE';
      setPlainTextRow_(SHEET_NAMES_.SESSIONS, sheetRow._rowIndex, sheetRow);
    }
    throw createApiError_('SESSION_EXPIRED', 'Masa berlaku sesi telah habis. Silakan login ulang.');
  }

  if (isNaN(lastActiveMs) || (nowMs - lastActiveMs) > SESSION_IDLE_MS_) {
    removeCachedSession_(tokenHash);
    if (!sheetRow) {
      var sRows = readSheetObjects_(SHEET_NAMES_.SESSIONS);
      for (var k = 0; k < sRows.length; k++) {
        if (cellToStr_(sRows[k].token_hash) === tokenHash) {
          sheetRow = sRows[k];
          break;
        }
      }
    }
    if (sheetRow) {
      sheetRow.revoked = 'TRUE';
      setPlainTextRow_(SHEET_NAMES_.SESSIONS, sheetRow._rowIndex, sheetRow);
    }
    throw createApiError_('SESSION_EXPIRED', 'Sesi otomatis berakhir karena tidak ada aktivitas selama 45 menit.');
  }

  // Verifikasi akun masih aktif & role terbaru
  var userRow = findUserRowById_(sess.id_user);
  if (!userRow || cellToStr_(userRow.status) !== 'aktif') {
    removeCachedSession_(tokenHash);
    throw createApiError_('UNAUTHORIZED', 'Akun tidak aktif atau sudah dihapus.');
  }

  sess.role = cellToStr_(userRow.role);
  sess.username = cellToStr_(userRow.username).toLowerCase();
  sess.nama_lengkap = cellToStr_(userRow.nama_lengkap);
  sess.must_change_password = cellToBool_(userRow.must_change_password);
  sess.last_active_at = formatWibIso_(new Date(nowMs));

  // Throttle penulisan last_active_at ke sheet (tiap >= 5 menit)
  if (!sess.last_persisted_ms || (nowMs - sess.last_persisted_ms) >= SESSION_TOUCH_MS_) {
    if (!sheetRow) {
      var findRows = readSheetObjects_(SHEET_NAMES_.SESSIONS);
      for (var m = 0; m < findRows.length; m++) {
        if (cellToStr_(findRows[m].token_hash) === tokenHash) {
          sheetRow = findRows[m];
          break;
        }
      }
    }
    if (sheetRow) {
      if (cellToBool_(sheetRow.revoked)) {
        removeCachedSession_(tokenHash);
        throw createApiError_('SESSION_EXPIRED', 'Sesi telah dicabut. Silakan login kembali.');
      }
      sheetRow.last_active_at = sess.last_active_at;
      setPlainTextRow_(SHEET_NAMES_.SESSIONS, sheetRow._rowIndex, sheetRow);
      sess.last_persisted_ms = nowMs;
    }
  }

  cacheSession_(tokenHash, sess);
  return sess;
}

function handleLogin_(payload) {
  return withScriptLock_(10000, function() {
    var username = cellToStr_(payload.username).trim().toLowerCase();
    var password = String(payload.password || '');

    if (!username || !password) {
      throw createApiError_('VALIDATION_ERROR', 'Username dan password wajib diisi.');
    }

    var userRow = findUserRowByUsername_(username);
    var genericErr = 'Username atau password salah.';

    if (!userRow || cellToStr_(userRow.status) !== 'aktif') {
      throw createApiError_('UNAUTHORIZED', genericErr);
    }

    var nowMs = Date.now();
    var lockedUntilStr = cellToStr_(userRow.locked_until);
    if (lockedUntilStr) {
      var lockedUntilMs = new Date(lockedUntilStr).getTime();
      if (!isNaN(lockedUntilMs) && nowMs < lockedUntilMs) {
        var minsLeft = Math.max(1, Math.ceil((lockedUntilMs - nowMs) / 60000));
        throw createApiError_(
          'LOCKED',
          'Akun dikunci sementara karena terlalu banyak percobaan login gagal. Coba lagi dalam ' + minsLeft + ' menit.'
        );
      }
    }

    var salt = cellToStr_(userRow.password_salt);
    var expectedHash = cellToStr_(userRow.password_hash);
    var candidateHash = hashPassword_(password, salt);

    if (!expectedHash || !constantTimeEquals_(candidateHash, expectedHash)) {
      var attempts = cellToNumber_(userRow.failed_attempts, 0) + 1;
      userRow.failed_attempts = String(attempts);
      userRow.updated_at = nowWibIso_();

      if (attempts >= LOCKOUT_THRESHOLD_) {
        userRow.locked_until = formatWibIso_(new Date(nowMs + LOCKOUT_DURATION_MS_));
        setPlainTextRow_(SHEET_NAMES_.USERS, userRow._rowIndex, userRow);
        writeAuditLog_(username, cellToStr_(userRow.role), 'auth.lockout', 'user', cellToStr_(userRow.id_user), 'Akun terkunci 15 menit setelah ' + attempts + 'x gagal login');
        throw createApiError_('LOCKED', 'Akun dikunci 15 menit setelah 5 kali percobaan login gagal.');
      }

      setPlainTextRow_(SHEET_NAMES_.USERS, userRow._rowIndex, userRow);
      writeAuditLog_(username, cellToStr_(userRow.role), 'auth.login_failed', 'user', cellToStr_(userRow.id_user), 'Percobaan gagal ke-' + attempts);
      throw createApiError_('UNAUTHORIZED', genericErr);
    }

    // Login sukses: reset counter & buat token 256-bit
    userRow.failed_attempts = '0';
    userRow.locked_until = '';
    userRow.updated_at = nowWibIso_();
    setPlainTextRow_(SHEET_NAMES_.USERS, userRow._rowIndex, userRow);

    var rawToken = generateSessionToken_();
    var tokenHash = sha256Hex_(rawToken);
    var createdIso = formatWibIso_(new Date(nowMs));
    var expiresIso = formatWibIso_(new Date(nowMs + SESSION_MAX_MS_));
    var role = cellToStr_(userRow.role);

    appendPlainTextRow_(SHEET_NAMES_.SESSIONS, {
      token_hash: tokenHash,
      id_user: cellToStr_(userRow.id_user),
      username: username,
      role: role,
      created_at: createdIso,
      last_active_at: createdIso,
      expires_at: expiresIso,
      revoked: 'FALSE'
    });

    cacheSession_(tokenHash, {
      token_hash: tokenHash,
      id_user: cellToStr_(userRow.id_user),
      username: username,
      role: role,
      nama_lengkap: cellToStr_(userRow.nama_lengkap),
      must_change_password: cellToBool_(userRow.must_change_password),
      created_at: createdIso,
      last_active_at: createdIso,
      expires_at: expiresIso,
      last_persisted_ms: nowMs
    });

    writeAuditLog_(username, role, 'auth.login', 'session', tokenHash.substring(0, 12), 'Login berhasil');

    return {
      token: rawToken,
      expires_at: expiresIso,
      user: {
        id_user: cellToStr_(userRow.id_user),
        username: username,
        nama_lengkap: cellToStr_(userRow.nama_lengkap),
        role: role,
        must_change_password: cellToBool_(userRow.must_change_password)
      }
    };
  });
}

function handleLogout_(session, rawToken) {
  var tokenHash = sha256Hex_(rawToken);
  var rows = readSheetObjects_(SHEET_NAMES_.SESSIONS);
  for (var i = 0; i < rows.length; i++) {
    if (cellToStr_(rows[i].token_hash) === tokenHash) {
      rows[i].revoked = 'TRUE';
      setPlainTextRow_(SHEET_NAMES_.SESSIONS, rows[i]._rowIndex, rows[i]);
      break;
    }
  }
  removeCachedSession_(tokenHash);
  writeAuditLog_(session.username, session.role, 'auth.logout', 'session', tokenHash.substring(0, 12), 'Logout berhasil');
  return { logged_out: true };
}

function handleMe_(session) {
  return {
    expires_at: session.expires_at,
    user: {
      id_user: session.id_user,
      username: session.username,
      nama_lengkap: session.nama_lengkap,
      role: session.role,
      must_change_password: session.must_change_password
    }
  };
}

/**
 * Ganti password sendiri lewat web: HANYA diizinkan untuk role `admin`.
 * Password `super_admin` wajib diubah/direset langsung melalui Spreadsheet / GAS.
 */
function handleChangeOwnPassword_(session, payload) {
  if (session.role === ROLE_.SUPER_ADMIN) {
    throw createApiError_(
      'FORBIDDEN',
      'Password Super Admin tidak dapat diubah lewat web. Gunakan menu Mangkunegaran Security di Google Spreadsheet.'
    );
  }
  requireRole_(session, [ROLE_.ADMIN]);

  var currentPassword = String(payload.current_password || '');
  var newPassword = validatePasswordStrength_(payload.new_password);
  if (!currentPassword) {
    throw createApiError_('VALIDATION_ERROR', 'Password saat ini wajib diisi.');
  }
  if (currentPassword === newPassword) {
    throw createApiError_('VALIDATION_ERROR', 'Password baru harus berbeda dari password saat ini.');
  }

  return withScriptLock_(10000, function() {
    var userRow = findUserRowById_(session.id_user);
    if (!userRow) {
      throw createApiError_('NOT_FOUND', 'Akun tidak ditemukan.');
    }

    var currentHash = hashPassword_(currentPassword, cellToStr_(userRow.password_salt));
    if (!constantTimeEquals_(currentHash, cellToStr_(userRow.password_hash))) {
      throw createApiError_('UNAUTHORIZED', 'Password saat ini tidak sesuai.');
    }

    var newSalt = generateRandomHex_(32);
    userRow.password_salt = newSalt;
    userRow.password_hash = hashPassword_(newPassword, newSalt);
    userRow.must_change_password = 'FALSE';
    userRow.updated_at = nowWibIso_();
    setPlainTextRow_(SHEET_NAMES_.USERS, userRow._rowIndex, userRow);

    // Perbarui cache sesi saat ini agar must_change_password langsung false
    session.must_change_password = false;
    cacheSession_(session.token_hash, session);

    // Cabut sesi perangkat lain
    var revokedCount = revokeUserSessions_(session.id_user, session.token_hash);
    writeAuditLog_(session.username, session.role, 'auth.change_own_password', 'user', session.id_user, 'Mengganti password sendiri; ' + revokedCount + ' sesi lain dicabut');

    return { changed: true, revoked_other_sessions: revokedCount };
  });
}

function handleUsersList_(session) {
  requireRole_(session, [ROLE_.SUPER_ADMIN]);
  var rows = readSheetObjects_(SHEET_NAMES_.USERS);
  var result = [];
  for (var i = 0; i < rows.length; i++) {
    var role = cellToStr_(rows[i].role);
    // Hanya tampilkan akun admin & view_only di dashboard web
    if (role === ROLE_.ADMIN || role === ROLE_.VIEW_ONLY) {
      result.push(normalizeUserObject_(rows[i]));
    }
  }
  result.sort(function(a, b) {
    if (a.role !== b.role) return a.role === ROLE_.ADMIN ? -1 : 1;
    return a.username.localeCompare(b.username);
  });
  return { users: result };
}

function handleUsersCreate_(session, payload) {
  requireRole_(session, [ROLE_.SUPER_ADMIN]);

  var username = validateUsername_(payload.username);
  var namaLengkap = cellToStr_(payload.nama_lengkap).trim().substring(0, 100);
  var role = cellToStr_(payload.role).trim();
  var password = validatePasswordStrength_(payload.password);

  if (!namaLengkap) {
    throw createApiError_('VALIDATION_ERROR', 'Nama lengkap wajib diisi.');
  }
  if (role === ROLE_.SUPER_ADMIN) {
    throw createApiError_('FORBIDDEN', 'Akun Super Admin hanya dapat dibuat atau dikelola melalui Google Spreadsheet / GAS.');
  }
  if (role !== ROLE_.ADMIN && role !== ROLE_.VIEW_ONLY) {
    throw createApiError_('VALIDATION_ERROR', 'Role harus admin atau view_only.');
  }

  return withScriptLock_(10000, function() {
    if (findUserRowByUsername_(username)) {
      throw createApiError_('CONFLICT', 'Username "' + username + '" sudah digunakan.');
    }

    var now = nowWibIso_();
    var idUser = 'USR-' + Utilities.formatDate(new Date(), TIMEZONE_, 'yyyyMMdd') + '-' + generateRandomHex_(4).toUpperCase();
    var salt = generateRandomHex_(32);
    var rowObj = {
      id_user: idUser,
      username: username,
      nama_lengkap: namaLengkap,
      role: role,
      password_salt: salt,
      password_hash: hashPassword_(password, salt),
      status: 'aktif',
      must_change_password: role === ROLE_.ADMIN ? 'TRUE' : 'FALSE',
      failed_attempts: '0',
      locked_until: '',
      created_at: now,
      updated_at: now
    };
    appendPlainTextRow_(SHEET_NAMES_.USERS, rowObj);
    writeAuditLog_(session.username, session.role, 'users.create', 'user', idUser, 'Membuat akun ' + username + ' (' + role + ')');

    return { user: normalizeUserObject_(rowObj) };
  });
}

function handleUsersUpdateStatus_(session, payload) {
  requireRole_(session, [ROLE_.SUPER_ADMIN]);

  var idUser = cellToStr_(payload.id_user).trim();
  var status = cellToStr_(payload.status).trim();
  if (!idUser || (status !== 'aktif' && status !== 'nonaktif')) {
    throw createApiError_('VALIDATION_ERROR', 'Parameter id_user dan status (aktif/nonaktif) wajib valid.');
  }

  return withScriptLock_(10000, function() {
    var userRow = findUserRowById_(idUser);
    if (!userRow) {
      throw createApiError_('NOT_FOUND', 'Akun tidak ditemukan.');
    }
    var targetRole = cellToStr_(userRow.role);
    if (targetRole === ROLE_.SUPER_ADMIN) {
      throw createApiError_('FORBIDDEN', 'Status akun Super Admin tidak dapat diubah lewat web.');
    }

    userRow.status = status;
    userRow.updated_at = nowWibIso_();
    setPlainTextRow_(SHEET_NAMES_.USERS, userRow._rowIndex, userRow);

    var revokedCount = 0;
    if (status === 'nonaktif') {
      revokedCount = revokeUserSessions_(idUser, null);
    }

    writeAuditLog_(
      session.username,
      session.role,
      'users.update_status',
      'user',
      idUser,
      'Ubah status ' + cellToStr_(userRow.username) + ' -> ' + status + (revokedCount ? ' (' + revokedCount + ' sesi dicabut)' : '')
    );

    return { user: normalizeUserObject_(userRow), revoked_sessions: revokedCount };
  });
}

function handleUsersResetPassword_(session, payload) {
  requireRole_(session, [ROLE_.SUPER_ADMIN]);

  var idUser = cellToStr_(payload.id_user).trim();
  var newPassword = validatePasswordStrength_(payload.new_password);
  if (!idUser) {
    throw createApiError_('VALIDATION_ERROR', 'Parameter id_user wajib diisi.');
  }

  return withScriptLock_(10000, function() {
    var userRow = findUserRowById_(idUser);
    if (!userRow) {
      throw createApiError_('NOT_FOUND', 'Akun tidak ditemukan.');
    }
    var targetRole = cellToStr_(userRow.role);
    if (targetRole === ROLE_.SUPER_ADMIN) {
      throw createApiError_('FORBIDDEN', 'Password Super Admin tidak dapat direset lewat web. Gunakan menu Mangkunegaran Security di Google Spreadsheet.');
    }

    var newSalt = generateRandomHex_(32);
    userRow.password_salt = newSalt;
    userRow.password_hash = hashPassword_(newPassword, newSalt);
    userRow.failed_attempts = '0';
    userRow.locked_until = '';
    userRow.must_change_password = targetRole === ROLE_.ADMIN ? 'TRUE' : 'FALSE';
    userRow.updated_at = nowWibIso_();
    setPlainTextRow_(SHEET_NAMES_.USERS, userRow._rowIndex, userRow);

    var revokedCount = revokeUserSessions_(idUser, null);
    writeAuditLog_(
      session.username,
      session.role,
      'users.reset_password',
      'user',
      idUser,
      'Reset password ' + cellToStr_(userRow.username) + ' (' + targetRole + '); ' + revokedCount + ' sesi dicabut'
    );

    return { reset: true, username: cellToStr_(userRow.username), revoked_sessions: revokedCount };
  });
}

function handleUsersDelete_(session, payload) {
  requireRole_(session, [ROLE_.SUPER_ADMIN]);

  var idUser = cellToStr_(payload.id_user).trim();
  if (!idUser) {
    throw createApiError_('VALIDATION_ERROR', 'Parameter id_user wajib diisi.');
  }

  return withScriptLock_(10000, function() {
    var userRow = findUserRowById_(idUser);
    if (!userRow) {
      throw createApiError_('NOT_FOUND', 'Akun tidak ditemukan.');
    }
    if (cellToStr_(userRow.role) === ROLE_.SUPER_ADMIN) {
      throw createApiError_('FORBIDDEN', 'Akun Super Admin tidak dapat dihapus lewat web.');
    }

    var username = cellToStr_(userRow.username);
    revokeUserSessions_(idUser, null);
    getSheet_(SHEET_NAMES_.USERS).deleteRow(userRow._rowIndex);
    writeAuditLog_(session.username, session.role, 'users.delete', 'user', idUser, 'Menghapus akun ' + username);

    return { deleted: true, id_user: idUser };
  });
}

function handleAuditList_(session, payload) {
  requireRole_(session, [ROLE_.SUPER_ADMIN]);
  var limit = Math.min(300, Math.max(10, cellToNumber_(payload.limit, 100)));
  var rows = readSheetObjects_(SHEET_NAMES_.AUDIT);
  var out = [];
  for (var i = rows.length - 1; i >= 0 && out.length < limit; i--) {
    out.push({
      id_log: cellToStr_(rows[i].id_log),
      timestamp: cellToStr_(rows[i].timestamp),
      username: cellToStr_(rows[i].username),
      role: cellToStr_(rows[i].role),
      action: cellToStr_(rows[i].action),
      target_type: cellToStr_(rows[i].target_type),
      target_id: cellToStr_(rows[i].target_id),
      detail: cellToStr_(rows[i].detail)
    });
  }
  return { logs: out };
}

function handleSessionsList_(session) {
  requireRole_(session, [ROLE_.SUPER_ADMIN]);
  var rows = readSheetObjects_(SHEET_NAMES_.SESSIONS);
  var nowMs = Date.now();
  var out = [];
  for (var i = 0; i < rows.length; i++) {
    if (cellToBool_(rows[i].revoked)) continue;
    var expiresMs = new Date(cellToStr_(rows[i].expires_at)).getTime();
    var lastActiveMs = new Date(cellToStr_(rows[i].last_active_at)).getTime();
    if (isNaN(expiresMs) || nowMs > expiresMs) continue;
    if (isNaN(lastActiveMs) || (nowMs - lastActiveMs) > SESSION_IDLE_MS_) continue;

    var hash = cellToStr_(rows[i].token_hash);
    out.push({
      session_ref: hash.substring(0, 12),
      id_user: cellToStr_(rows[i].id_user),
      username: cellToStr_(rows[i].username),
      role: cellToStr_(rows[i].role),
      created_at: cellToStr_(rows[i].created_at),
      last_active_at: cellToStr_(rows[i].last_active_at),
      expires_at: cellToStr_(rows[i].expires_at),
      is_current: hash === session.token_hash
    });
  }
  out.sort(function(a, b) {
    return b.last_active_at.localeCompare(a.last_active_at);
  });
  return { sessions: out };
}

function handleSessionsRevoke_(session, payload) {
  requireRole_(session, [ROLE_.SUPER_ADMIN]);
  var ref = cellToStr_(payload.session_ref).trim().toLowerCase();
  if (!ref || ref.length < 10) {
    throw createApiError_('VALIDATION_ERROR', 'Referensi sesi tidak valid.');
  }

  return withScriptLock_(10000, function() {
    var rows = readSheetObjects_(SHEET_NAMES_.SESSIONS);
    var matches = [];
    for (var i = 0; i < rows.length; i++) {
      var hash = cellToStr_(rows[i].token_hash).toLowerCase();
      if (hash.indexOf(ref) === 0 && !cellToBool_(rows[i].revoked)) {
        matches.push(rows[i]);
      }
    }
    if (matches.length === 0) {
      throw createApiError_('NOT_FOUND', 'Sesi aktif tidak ditemukan.');
    }
    if (matches.length > 1) {
      throw createApiError_('CONFLICT', 'Referensi sesi ambigu.');
    }
    var target = matches[0];
    target.revoked = 'TRUE';
    setPlainTextRow_(SHEET_NAMES_.SESSIONS, target._rowIndex, target);
    removeCachedSession_(cellToStr_(target.token_hash));
    writeAuditLog_(session.username, session.role, 'sessions.revoke', 'session', ref, 'Mencabut sesi milik ' + cellToStr_(target.username));
    return { revoked: true, session_ref: ref };
  });
}

/* ==================== LIVE MAGIC LINK (6 JAM, READ-ONLY) ==================== */

function cacheLiveLink_(tokenHash, liveData, ttlSec) {
  try {
    var sec = Math.max(1, Math.min(21600, Math.floor(ttlSec || 21600)));
    CacheService.getScriptCache().put('live_' + tokenHash, JSON.stringify(liveData), sec);
  } catch (ignore) {}
}

function removeCachedLiveLink_(tokenHash) {
  try {
    if (!tokenHash) return;
    CacheService.getScriptCache().remove('live_' + tokenHash);
  } catch (ignore) {}
}

function validateLiveToken_(rawLiveToken) {
  var raw = String(rawLiveToken || '').trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(raw)) {
    throw createApiError_('UNAUTHORIZED', 'Tautan Live tidak valid.');
  }

  var tokenHash = sha256Hex_(raw);
  var nowMs = Date.now();
  var cacheKey = 'live_' + tokenHash;
  var liveRec = null;

  try {
    var cached = CacheService.getScriptCache().get(cacheKey);
    if (cached) {
      liveRec = JSON.parse(cached);
    }
  } catch (ignore) {}

  var sheetRow = null;
  if (!liveRec) {
    var sheet = getSpreadsheet_().getSheetByName(SHEET_NAMES_.LIVE_LINKS);
    if (!sheet) {
      throw createApiError_('UNAUTHORIZED', 'Tautan Live tidak ditemukan atau tidak valid.');
    }
    var rows = readSheetObjects_(SHEET_NAMES_.LIVE_LINKS);
    for (var i = 0; i < rows.length; i++) {
      if (cellToStr_(rows[i].token_hash).trim().toLowerCase() === tokenHash) {
        sheetRow = rows[i];
        break;
      }
    }
    if (!sheetRow) {
      throw createApiError_('UNAUTHORIZED', 'Tautan Live tidak ditemukan atau tidak valid.');
    }
    if (cellToBool_(sheetRow.revoked)) {
      removeCachedLiveLink_(tokenHash);
      throw createApiError_('LIVE_EXPIRED', 'Tautan Live sudah dicabut atau tidak berlaku.');
    }
    liveRec = {
      id_link: cellToStr_(sheetRow.id_link).trim(),
      token_hash: tokenHash,
      created_by: cellToStr_(sheetRow.created_by).trim(),
      created_at: cellToStr_(sheetRow.created_at).trim(),
      expires_at: cellToStr_(sheetRow.expires_at).trim()
    };
  }

  var expiresMs = new Date(liveRec.expires_at).getTime();
  if (isNaN(expiresMs) || nowMs > expiresMs) {
    removeCachedLiveLink_(tokenHash);
    if (!sheetRow) {
      var checkSheet = getSpreadsheet_().getSheetByName(SHEET_NAMES_.LIVE_LINKS);
      if (checkSheet) {
        var checkRows = readSheetObjects_(SHEET_NAMES_.LIVE_LINKS);
        for (var j = 0; j < checkRows.length; j++) {
          if (cellToStr_(checkRows[j].token_hash).trim().toLowerCase() === tokenHash) {
            sheetRow = checkRows[j];
            break;
          }
        }
      }
    }
    if (sheetRow && !cellToBool_(sheetRow.revoked)) {
      sheetRow.revoked = 'TRUE';
      setPlainTextRow_(SHEET_NAMES_.LIVE_LINKS, sheetRow._rowIndex, sheetRow);
    }
    throw createApiError_('LIVE_EXPIRED', 'Masa berlaku Tautan Live (6 jam) telah berakhir.');
  }

  var ttlSec = Math.max(1, Math.min(21600, Math.floor((expiresMs - nowMs) / 1000)));
  cacheLiveLink_(tokenHash, liveRec, ttlSec);

  return {
    id_link: liveRec.id_link,
    token_hash: tokenHash,
    created_by: liveRec.created_by,
    created_at: liveRec.created_at,
    expires_at: liveRec.expires_at
  };
}

function handleLiveCreate_(session) {
  requireRole_(session, [ROLE_.ADMIN, ROLE_.SUPER_ADMIN]);

  return withScriptLock_(10000, function() {
    ensureLiveLinksSheet_();
    var nowMs = Date.now();
    var rawToken = generateSessionToken_();
    var tokenHash = sha256Hex_(rawToken);
    var createdIso = formatWibIso_(new Date(nowMs));
    var expiresIso = formatWibIso_(new Date(nowMs + LIVE_LINK_TTL_MS_));
    var idLink = 'LIVE-' + Utilities.formatDate(new Date(nowMs), TIMEZONE_, 'yyyyMMddHHmm') + '-' + generateRandomHex_(4).toUpperCase();

    appendPlainTextRow_(SHEET_NAMES_.LIVE_LINKS, {
      id_link: idLink,
      token_hash: tokenHash,
      created_by: session.username,
      created_at: createdIso,
      expires_at: expiresIso,
      revoked: 'FALSE'
    });

    cacheLiveLink_(tokenHash, {
      id_link: idLink,
      token_hash: tokenHash,
      created_by: session.username,
      created_at: createdIso,
      expires_at: expiresIso
    }, 21600);

    writeAuditLog_(
      session.username,
      session.role,
      'live.create',
      'live_link',
      idLink,
      'Membuat Tautan Live 6 jam (s.d. ' + expiresIso + ')'
    );

    return {
      id_link: idLink,
      live_token: rawToken,
      created_at: createdIso,
      expires_at: expiresIso,
      ttl_hours: 6
    };
  });
}

function handleLiveList_(session) {
  requireRole_(session, [ROLE_.ADMIN, ROLE_.SUPER_ADMIN]);

  var sheet = getSpreadsheet_().getSheetByName(SHEET_NAMES_.LIVE_LINKS);
  if (!sheet) {
    return { links: [] };
  }

  var rows = readSheetObjects_(SHEET_NAMES_.LIVE_LINKS);
  var nowMs = Date.now();
  var out = [];

  for (var i = 0; i < rows.length; i++) {
    if (cellToBool_(rows[i].revoked)) continue;
    var expStr = cellToStr_(rows[i].expires_at).trim();
    var expMs = new Date(expStr).getTime();
    if (isNaN(expMs) || nowMs > expMs) continue;
    out.push({
      id_link: cellToStr_(rows[i].id_link).trim(),
      created_by: cellToStr_(rows[i].created_by).trim(),
      created_at: cellToStr_(rows[i].created_at).trim(),
      expires_at: expStr
    });
  }

  out.sort(function(a, b) {
    return b.created_at.localeCompare(a.created_at);
  });

  return { links: out };
}

function handleLiveRevoke_(session, payload) {
  requireRole_(session, [ROLE_.ADMIN, ROLE_.SUPER_ADMIN]);

  var idLink = cellToStr_(payload.id_link).trim();
  if (!idLink || !/^LIVE-[A-Z0-9-]+$/i.test(idLink)) {
    throw createApiError_('VALIDATION_ERROR', 'ID Tautan Live tidak valid.');
  }

  return withScriptLock_(10000, function() {
    var sheet = getSpreadsheet_().getSheetByName(SHEET_NAMES_.LIVE_LINKS);
    if (!sheet) {
      throw createApiError_('NOT_FOUND', 'Tautan Live tidak ditemukan.');
    }
    var rows = readSheetObjects_(SHEET_NAMES_.LIVE_LINKS);
    var target = null;
    for (var i = 0; i < rows.length; i++) {
      if (cellToStr_(rows[i].id_link).trim() === idLink && !cellToBool_(rows[i].revoked)) {
        target = rows[i];
        break;
      }
    }
    if (!target) {
      throw createApiError_('NOT_FOUND', 'Tautan Live aktif tidak ditemukan atau sudah dicabut.');
    }

    var hash = cellToStr_(target.token_hash).trim().toLowerCase();
    target.revoked = 'TRUE';
    setPlainTextRow_(SHEET_NAMES_.LIVE_LINKS, target._rowIndex, target);
    removeCachedLiveLink_(hash);
    writeAuditLog_(session.username, session.role, 'live.revoke', 'live_link', idLink, 'Mencabut Tautan Live');

    return { revoked: true, id_link: idLink };
  });
}
