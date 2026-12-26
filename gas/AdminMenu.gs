/**
 * AdminMenu.gs — Custom Menu Google Spreadsheet & Pemulihan Darurat Password
 * Sistem Penjadwalan & Informasi Acara Pura Mangkunegaran (MN)
 *
 * Seluruh fungsi menu hanya dapat diakses oleh pemilik/editor akun Google
 * (terlindungi Google 2FA) dan TIDAK pernah diekspos ke endpoint HTTP web.
 */

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('🔐 Mangkunegaran Security')
    .addItem('⚙️ Setup Awal Database & Secret Key', 'menuSetupSystem')
    .addSeparator()
    .addItem('🔑 Reset / Set Password Super Admin', 'menuResetSuperAdmin')
    .addItem('🔑 Reset / Set Password Admin', 'menuResetAdmin')
    .addItem('🔑 Reset / Set Password View Only', 'menuResetViewOnly')
    .addSeparator()
    .addItem('🔓 Buka Kunci Akun (Unlock)', 'menuUnlockUser')
    .addItem('🚫 Cabut Semua Sesi Aktif', 'menuRevokeAllSessions')
    .addToUi();
}

function menuSetupSystem() {
  var ui = SpreadsheetApp.getUi();
  var ss = getSpreadsheet_();

  // 1. Buat 5 sheet beserta header & styling Pareanom
  var sheetOrder = [
    SHEET_NAMES_.PLACES,
    SHEET_NAMES_.EVENTS,
    SHEET_NAMES_.USERS,
    SHEET_NAMES_.SESSIONS,
    SHEET_NAMES_.AUDIT,
    SHEET_NAMES_.LIVE_LINKS
  ];

  var createdSheets = [];
  for (var i = 0; i < sheetOrder.length; i++) {
    var name = sheetOrder[i];
    var headers = HEADERS_[name];
    var sheet = ss.getSheetByName(name);
    if (!sheet) {
      sheet = ss.insertSheet(name);
      createdSheets.push(name);
    }
    var headerRange = sheet.getRange(1, 1, 1, headers.length);
    headerRange.setNumberFormat('@');
    headerRange.setValues([headers]);
    headerRange.setBackground('#0F4C3A');
    headerRange.setFontColor('#FFFFFF');
    headerRange.setFontWeight('bold');
    sheet.setFrozenRows(1);

    // Format kolom isi sebagai teks biasa agar tanggal/jam/no HP tidak berubah otomatis
    if (sheet.getMaxRows() >= 2) {
      sheet.getRange(2, 1, sheet.getMaxRows() - 1, headers.length).setNumberFormat('@');
    }
  }

  // 2. Buat PEPPER rahasia di ScriptProperties (terpisah dari Spreadsheet)
  var props = PropertiesService.getScriptProperties();
  var pepperStatus = 'Sudah ada (tidak diubah)';
  if (!props.getProperty(SCRIPT_PROP_PEPPER_)) {
    props.setProperty(SCRIPT_PROP_PEPPER_, generateRandomHex_(64));
    pepperStatus = 'Berhasil dibuat';
  }

  // 3. Seed tempat awal Mangkunegaran bila sheet Places masih kosong
  var placesSheet = ss.getSheetByName(SHEET_NAMES_.PLACES);
  var seededPlaces = false;
  if (placesSheet.getLastRow() < 2) {
    var now = nowWibIso_();
    var defaults = [
      { id_tempat: 'PLC-PENDOPO', nama_tempat: 'Pendopo Ageng', warna: '#0F4C3A', status: 'aktif' },
      { id_tempat: 'PLC-PAMEDAN', nama_tempat: 'Pamedan', warna: '#B5942B', status: 'aktif' },
      { id_tempat: 'PLC-PRACIMA', nama_tempat: 'Pracima Tuin', warna: '#1E6B52', status: 'aktif' },
      { id_tempat: 'PLC-PRINGGITAN', nama_tempat: 'Pringgitan', warna: '#7C5C2B', status: 'aktif' }
    ];
    for (var j = 0; j < defaults.length; j++) {
      appendPlainTextRow_(SHEET_NAMES_.PLACES, {
        id_tempat: defaults[j].id_tempat,
        nama_tempat: defaults[j].nama_tempat,
        warna: defaults[j].warna,
        status: defaults[j].status,
        created_at: now,
        updated_at: now,
        urutan: String(j + 1)
      });
    }
    seededPlaces = true;
  }

  writeAuditLog_('system_gas', 'system', 'system.setup', 'spreadsheet', ss.getId(), 'Setup database selesai');

  // 4. Cek apakah sudah ada akun super_admin
  var users = readSheetObjects_(SHEET_NAMES_.USERS);
  var hasSuperAdmin = false;
  for (var k = 0; k < users.length; k++) {
    if (cellToStr_(users[k].role) === ROLE_.SUPER_ADMIN) {
      hasSuperAdmin = true;
      break;
    }
  }

  var summary =
    'Setup Awal Database selesai!\n\n' +
    '• Sheet baru dibuat: ' + (createdSheets.length ? createdSheets.join(', ') : 'Tidak ada (semua sudah tersedia)') + '\n' +
    '• Secret Pepper (ScriptProperties): ' + pepperStatus + '\n' +
    '• Data awal tempat: ' + (seededPlaces ? '4 tempat contoh ditambahkan' : 'Sudah terisi') + '\n';

  if (!hasSuperAdmin) {
    var ask = ui.alert(
      'Setup Selesai — Buat Super Admin?',
      summary + '\nBelum ada akun Super Admin. Buat akun Super Admin pertama sekarang?',
      ui.ButtonSet.YES_NO
    );
    if (ask === ui.Button.YES) {
      promptResetByRole_(ROLE_.SUPER_ADMIN, 'Super Admin');
    }
  } else {
    ui.alert('Setup Selesai', summary + '\n• Akun Super Admin: Sudah tersedia.', ui.ButtonSet.OK);
  }
}

function menuResetSuperAdmin() {
  promptResetByRole_(ROLE_.SUPER_ADMIN, 'Super Admin');
}

function menuResetAdmin() {
  promptResetByRole_(ROLE_.ADMIN, 'Admin (Abdi Dalem)');
}

function menuResetViewOnly() {
  promptResetByRole_(ROLE_.VIEW_ONLY, 'View Only');
}

function promptResetByRole_(targetRole, label) {
  var ui = SpreadsheetApp.getUi();
  try {
    getPepper_();
  } catch (err) {
    ui.alert('Belum Di-setup', 'Jalankan menu "⚙️ Setup Awal Database & Secret Key" terlebih dahulu.', ui.ButtonSet.OK);
    return;
  }

  var userPrompt = ui.prompt(
    'Reset / Set Password ' + label,
    'Masukkan username ' + label + ' (3–32 karakter, huruf kecil/angka/._-):',
    ui.ButtonSet.OK_CANCEL
  );
  if (userPrompt.getSelectedButton() !== ui.Button.OK) return;

  var username;
  try {
    username = validateUsername_(userPrompt.getResponseText());
  } catch (valErr) {
    ui.alert('Username Tidak Valid', valErr.message, ui.ButtonSet.OK);
    return;
  }

  var pwdPrompt = ui.prompt(
    'Password Baru untuk "' + username + '"',
    'Masukkan password baru (minimal 8 karakter):',
    ui.ButtonSet.OK_CANCEL
  );
  if (pwdPrompt.getSelectedButton() !== ui.Button.OK) return;

  var newPassword;
  try {
    newPassword = validatePasswordStrength_(pwdPrompt.getResponseText());
  } catch (pwdErr) {
    ui.alert('Password Tidak Valid', pwdErr.message, ui.ButtonSet.OK);
    return;
  }

  var existing = findUserRowByUsername_(username);
  var now = nowWibIso_();

  if (existing) {
    var existingRole = cellToStr_(existing.role);
    if (existingRole !== targetRole) {
      var confirmRole = ui.alert(
        'Konfirmasi Perbedaan Role',
        'Username "' + username + '" saat ini ber-role "' + existingRole + '".\n' +
        'Tetap reset password dan ubah role menjadi "' + targetRole + '"?',
        ui.ButtonSet.YES_NO
      );
      if (confirmRole !== ui.Button.YES) return;
    }

    var newSalt = generateRandomHex_(32);
    existing.role = targetRole;
    existing.password_salt = newSalt;
    existing.password_hash = hashPassword_(newPassword, newSalt);
    existing.status = 'aktif';
    existing.must_change_password = 'FALSE';
    existing.failed_attempts = '0';
    existing.locked_until = '';
    existing.updated_at = now;
    setPlainTextRow_(SHEET_NAMES_.USERS, existing._rowIndex, existing);

    var revoked = revokeUserSessions_(cellToStr_(existing.id_user), null);
    writeAuditLog_('system_gas', 'system', 'gas.reset_password', 'user', cellToStr_(existing.id_user), 'Reset password ' + username + ' (' + targetRole + '); ' + revoked + ' sesi dicabut');

    ui.alert(
      'Berhasil',
      'Password untuk akun "' + username + '" (' + label + ') berhasil diperbarui!\n' +
      '• Kunci login (lockout) dibuka\n' +
      '• ' + revoked + ' sesi login lama dicabut\n\n' +
      'Password disimpan dalam bentuk hash 1-arah yang aman.',
      ui.ButtonSet.OK
    );
  } else {
    var createConfirm = ui.alert(
      'Akun Belum Ada — Buat Baru?',
      'Username "' + username + '" belum ditemukan.\nBuat akun baru dengan role "' + label + '" menggunakan password tersebut?',
      ui.ButtonSet.YES_NO
    );
    if (createConfirm !== ui.Button.YES) return;

    var namePrompt = ui.prompt(
      'Nama Lengkap',
      'Masukkan nama tampilan untuk "' + username + '" (kosongkan jika ingin memakai username):',
      ui.ButtonSet.OK_CANCEL
    );
    if (namePrompt.getSelectedButton() !== ui.Button.OK) return;
    var namaLengkap = namePrompt.getResponseText().trim() || username;

    var idUser = 'USR-' + Utilities.formatDate(new Date(), TIMEZONE_, 'yyyyMMdd') + '-' + generateRandomHex_(4).toUpperCase();
    var salt = generateRandomHex_(32);
    appendPlainTextRow_(SHEET_NAMES_.USERS, {
      id_user: idUser,
      username: username,
      nama_lengkap: namaLengkap,
      role: targetRole,
      password_salt: salt,
      password_hash: hashPassword_(newPassword, salt),
      status: 'aktif',
      must_change_password: 'FALSE',
      failed_attempts: '0',
      locked_until: '',
      created_at: now,
      updated_at: now
    });

    writeAuditLog_('system_gas', 'system', 'gas.create_user', 'user', idUser, 'Membuat akun ' + username + ' (' + targetRole + ') via Spreadsheet Menu');
    ui.alert(
      'Akun Dibuat',
      'Akun "' + username + '" (' + label + ') berhasil dibuat dan siap digunakan untuk login!',
      ui.ButtonSet.OK
    );
  }
}

function menuUnlockUser() {
  var ui = SpreadsheetApp.getUi();
  var prompt = ui.prompt(
    'Buka Kunci Akun (Unlock)',
    'Masukkan username yang ingin dibuka kunci login-nya:',
    ui.ButtonSet.OK_CANCEL
  );
  if (prompt.getSelectedButton() !== ui.Button.OK) return;

  var username = cellToStr_(prompt.getResponseText()).trim().toLowerCase();
  var existing = findUserRowByUsername_(username);
  if (!existing) {
    ui.alert('Tidak Ditemukan', 'Username "' + username + '" tidak ditemukan.', ui.ButtonSet.OK);
    return;
  }

  existing.failed_attempts = '0';
  existing.locked_until = '';
  existing.updated_at = nowWibIso_();
  setPlainTextRow_(SHEET_NAMES_.USERS, existing._rowIndex, existing);
  writeAuditLog_('system_gas', 'system', 'gas.unlock_user', 'user', cellToStr_(existing.id_user), 'Membuka kunci akun ' + username);

  ui.alert('Berhasil', 'Akun "' + username + '" sudah dibuka kuncinya dan dapat login kembali.', ui.ButtonSet.OK);
}

function menuRevokeAllSessions() {
  var ui = SpreadsheetApp.getUi();
  var confirm = ui.alert(
    'Cabut Semua Sesi Aktif?',
    'Seluruh pengguna (View Only, Admin, & Super Admin) akan otomatis logout dan wajib login ulang. Lanjutkan?',
    ui.ButtonSet.YES_NO
  );
  if (confirm !== ui.Button.YES) return;

  var rows = readSheetObjects_(SHEET_NAMES_.SESSIONS);
  var keysToRemove = [];
  var count = 0;
  for (var i = 0; i < rows.length; i++) {
    if (!cellToBool_(rows[i].revoked)) {
      var hash = cellToStr_(rows[i].token_hash);
      rows[i].revoked = 'TRUE';
      setPlainTextRow_(SHEET_NAMES_.SESSIONS, rows[i]._rowIndex, rows[i]);
      if (hash) keysToRemove.push('sess_' + hash);
      count++;
    }
  }

  var liveCount = 0;
  var liveSheet = getSpreadsheet_().getSheetByName(SHEET_NAMES_.LIVE_LINKS);
  if (liveSheet) {
    var liveRows = readSheetObjects_(SHEET_NAMES_.LIVE_LINKS);
    for (var j = 0; j < liveRows.length; j++) {
      if (!cellToBool_(liveRows[j].revoked)) {
        var liveHash = cellToStr_(liveRows[j].token_hash).trim().toLowerCase();
        liveRows[j].revoked = 'TRUE';
        setPlainTextRow_(SHEET_NAMES_.LIVE_LINKS, liveRows[j]._rowIndex, liveRows[j]);
        if (liveHash) keysToRemove.push('live_' + liveHash);
        liveCount++;
      }
    }
  }

  try {
    if (keysToRemove.length > 0) {
      CacheService.getScriptCache().removeAll(keysToRemove);
    }
  } catch (ignore) {}

  writeAuditLog_(
    'system_gas',
    'system',
    'gas.revoke_all_sessions',
    'session',
    'ALL',
    'Mencabut ' + count + ' sesi aktif & ' + liveCount + ' tautan Live'
  );
  ui.alert(
    'Berhasil',
    count + ' sesi aktif dan ' + liveCount + ' tautan Live berhasil dicabut.',
    ui.ButtonSet.OK
  );
}

/**
 * Fungsi cadangan darurat langsung dari Apps Script Editor (bila UI menu tidak tersedia).
 * Tidak diekspos ke HTTP / doPost / doGet.
 * Contoh pemakaian: buat fungsi sementara atau panggil emergencyResetFromEditor('superadmin', 'PasswordBaru#123')
 */
function emergencyResetFromEditor(username, newPassword) {
  if (!username || !newPassword) {
    Logger.log('Gunakan: emergencyResetFromEditor("username", "PasswordMinimal8Karakter")');
    return;
  }
  var userNorm = validateUsername_(username);
  var pwd = validatePasswordStrength_(newPassword);
  var existing = findUserRowByUsername_(userNorm);
  var now = nowWibIso_();

  if (existing) {
    var salt = generateRandomHex_(32);
    existing.password_salt = salt;
    existing.password_hash = hashPassword_(pwd, salt);
    existing.status = 'aktif';
    existing.must_change_password = 'FALSE';
    existing.failed_attempts = '0';
    existing.locked_until = '';
    existing.updated_at = now;
    setPlainTextRow_(SHEET_NAMES_.USERS, existing._rowIndex, existing);
    revokeUserSessions_(cellToStr_(existing.id_user), null);
    writeAuditLog_('system_gas', 'system', 'gas.emergency_reset', 'user', cellToStr_(existing.id_user), 'Emergency reset untuk ' + userNorm);
    Logger.log('OK: Password ' + userNorm + ' berhasil direset & sesi lama dicabut.');
  } else {
    var idUser = 'USR-' + Utilities.formatDate(new Date(), TIMEZONE_, 'yyyyMMdd') + '-' + generateRandomHex_(4).toUpperCase();
    var newSalt = generateRandomHex_(32);
    appendPlainTextRow_(SHEET_NAMES_.USERS, {
      id_user: idUser,
      username: userNorm,
      nama_lengkap: userNorm,
      role: ROLE_.SUPER_ADMIN,
      password_salt: newSalt,
      password_hash: hashPassword_(pwd, newSalt),
      status: 'aktif',
      must_change_password: 'FALSE',
      failed_attempts: '0',
      locked_until: '',
      created_at: now,
      updated_at: now
    });
    writeAuditLog_('system_gas', 'system', 'gas.emergency_create', 'user', idUser, 'Emergency create super_admin ' + userNorm);
    Logger.log('OK: Akun super_admin ' + userNorm + ' berhasil dibuat.');
  }
}
