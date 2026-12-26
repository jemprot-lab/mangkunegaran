/**
 * Schedule.gs — CRUD Places & Events, Algoritma Anti-Bentrok WIB & Data Filtering RBAC
 * Sistem Penjadwalan & Informasi Acara Pura Mangkunegaran (MN)
 */

var CACHE_KEY_SCHED_VER_ = 'mn_sched_ver';
var PROP_KEY_SCHED_VER_ = 'MN_SCHED_VER';

function getScheduleVersion_() {
  try {
    var cached = CacheService.getScriptCache().get(CACHE_KEY_SCHED_VER_);
    if (cached) return cached;
  } catch (ignore) {}

  var props = PropertiesService.getScriptProperties();
  var ver = props.getProperty(PROP_KEY_SCHED_VER_);
  if (!ver) {
    ver = '1';
    props.setProperty(PROP_KEY_SCHED_VER_, ver);
  }
  try {
    CacheService.getScriptCache().put(CACHE_KEY_SCHED_VER_, ver, 21600);
  } catch (ignore) {}
  return ver;
}

function bumpScheduleVersion_() {
  var nextVer = String(Date.now());
  try {
    PropertiesService.getScriptProperties().setProperty(PROP_KEY_SCHED_VER_, nextVer);
  } catch (ignore) {}
  try {
    CacheService.getScriptCache().put(CACHE_KEY_SCHED_VER_, nextVer, 21600);
  } catch (ignore) {}
  return nextVer;
}

function handleScheduleVersion_(session) {
  return {
    data_version: getScheduleVersion_()
  };
}

function isValidDateStr_(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  var p = s.split('-');
  var y = Number(p[0]);
  var m = Number(p[1]);
  var d = Number(p[2]);
  var dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function isValidTimeStr_(s) {
  if (!/^\d{2}:\d{2}$/.test(s)) return false;
  var p = s.split(':');
  var hh = Number(p[0]);
  var mm = Number(p[1]);
  return hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59;
}

function addDaysIso_(dateStr, days) {
  var p = dateStr.split('-');
  var dt = new Date(Date.UTC(Number(p[0]), Number(p[1]) - 1, Number(p[2]) + days));
  var y = dt.getUTCFullYear();
  var m = ('0' + (dt.getUTCMonth() + 1)).slice(-2);
  var d = ('0' + dt.getUTCDate()).slice(-2);
  return y + '-' + m + '-' + d;
}

function getMonthBoundsWib_(monthStr) {
  var mStr = /^\d{4}-\d{2}$/.test(monthStr || '') ? monthStr : getCurrentMonthWib_();
  var p = mStr.split('-');
  var y = Number(p[0]);
  var m = Number(p[1]);
  var startDate = mStr + '-01';
  var nextYear = m === 12 ? y + 1 : y;
  var nextMonth = m === 12 ? 1 : m + 1;
  var nextStartDate = nextYear + '-' + ('0' + nextMonth).slice(-2) + '-01';
  return {
    month: mStr,
    startMs: parseWibEpoch_(startDate, '00:00'),
    endMs: parseWibEpoch_(nextStartDate, '00:00')
  };
}

/**
 * Mengonversi tanggal & jam WIB (UTC+7) ke UTC epoch milliseconds.
 * Menggunakan Date.UTC agar konsisten di seluruh lingkungan (GAS maupun Node test).
 */
function parseWibEpoch_(dateStr, timeStr) {
  var dp = dateStr.split('-');
  var tp = (timeStr || '00:00').split(':');
  var utcMs = Date.UTC(
    Number(dp[0]),
    Number(dp[1]) - 1,
    Number(dp[2]),
    Number(tp[0]),
    Number(tp[1]),
    0,
    0
  );
  return utcMs - WIB_OFFSET_MS_;
}

/**
 * Rentang interval half-open [start, end) dalam WIB epoch ms.
 * Full Day: [tanggal_mulai 00:00, tanggal_selesai + 1 hari 00:00)
 * Timed:    [tanggal_mulai jam_mulai, tanggal_selesai jam_selesai)
 */
function computeEventEpochs_(ev) {
  var startDate = ev.tanggal_mulai;
  var endDate = ev.tanggal_selesai || startDate;
  if (ev.is_full_day) {
    return {
      start: parseWibEpoch_(startDate, '00:00'),
      end: parseWibEpoch_(addDaysIso_(endDate, 1), '00:00')
    };
  }
  return {
    start: parseWibEpoch_(startDate, ev.jam_mulai),
    end: parseWibEpoch_(endDate, ev.jam_selesai)
  };
}

/**
 * Deteksi bentrok pada satu tempat yang sama dengan half-open interval:
 *   startA < endB && startB < endA
 * Sehingga selesai 12:00 dan mulai 12:00 TIDAK dianggap bentrok.
 */
function findConflict_(events, candidate, excludeEventId) {
  var candRange = computeEventEpochs_(candidate);
  for (var i = 0; i < events.length; i++) {
    var ev = events[i];
    if (excludeEventId && ev.id_acara === excludeEventId) continue;
    if (ev.id_tempat !== candidate.id_tempat) continue;
    var evRange = computeEventEpochs_(ev);
    if (candRange.start < evRange.end && evRange.start < candRange.end) {
      return ev;
    }
  }
  return null;
}

function ensurePlacesUrutanColumn_() {
  var sheet = getSheet_(SHEET_NAMES_.PLACES);
  var colIdx = HEADERS_.Places.indexOf('urutan') + 1;
  var cell = sheet.getRange(1, colIdx);
  if (cellToStr_(cell.getValue()).trim() !== 'urutan') {
    cell.setNumberFormat('@');
    cell.setValue('urutan');
    cell.setBackground('#0F4C3A');
    cell.setFontColor('#FFFFFF');
    cell.setFontWeight('bold');
  }
}

function normalizePlaceRow_(row) {
  var rawUrutan = cellToStr_(row.urutan).trim();
  var urutanVal = rawUrutan !== '' ? cellToNumber_(rawUrutan, 9999) : (row._rowIndex || 9999);
  return {
    _rowIndex: row._rowIndex,
    id_tempat: cellToStr_(row.id_tempat).trim(),
    nama_tempat: cellToStr_(row.nama_tempat).trim(),
    warna: cellToStr_(row.warna).trim() || '#0F4C3A',
    status: cellToStr_(row.status).trim() || 'aktif',
    urutan: urutanVal,
    created_at: cellToStr_(row.created_at),
    updated_at: cellToStr_(row.updated_at)
  };
}

function readPlacesMap_() {
  var rows = readSheetObjects_(SHEET_NAMES_.PLACES);
  var list = [];
  var map = {};
  for (var i = 0; i < rows.length; i++) {
    var p = normalizePlaceRow_(rows[i]);
    if (!p.id_tempat) continue;
    list.push(p);
    map[p.id_tempat] = p;
  }
  list.sort(function(a, b) {
    if (a.urutan !== b.urutan) return a.urutan - b.urutan;
    return a.nama_tempat.localeCompare(b.nama_tempat);
  });
  return { list: list, map: map };
}

function normalizeEventRow_(row) {
  var startDate = cellToDateStr_(row.tanggal_mulai);
  var endDate = cellToDateStr_(row.tanggal_selesai) || startDate;
  var isFullDay = cellToBool_(row.is_full_day);
  var jamMulai = isFullDay ? '' : cellToTimeStr_(row.jam_mulai);
  var jamSelesai = isFullDay ? '' : cellToTimeStr_(row.jam_selesai);
  var jenisPeserta = cellToStr_(row.jenis_peserta).trim() === 'Undangan' ? 'Undangan' : 'Umum';
  var jmlRaw = cellToStr_(row.jumlah_peserta).trim();
  return {
    _rowIndex: row._rowIndex,
    id_acara: cellToStr_(row.id_acara).trim(),
    id_tempat: cellToStr_(row.id_tempat).trim(),
    nama_tempat_snapshot: cellToStr_(row.nama_tempat_snapshot).trim(),
    nama_acara: cellToStr_(row.nama_acara).trim(),
    tanggal_mulai: startDate,
    tanggal_selesai: endDate,
    is_full_day: isFullDay,
    jam_mulai: jamMulai,
    jam_selesai: jamSelesai,
    penanggung_jawab: cellToStr_(row.penanggung_jawab).trim(),
    cp: cellToStr_(row.cp).trim(),
    jenis_peserta: jenisPeserta,
    jumlah_peserta: jenisPeserta === 'Undangan' && jmlRaw !== '' ? cellToNumber_(jmlRaw, '') : '',
    created_by: cellToStr_(row.created_by),
    updated_by: cellToStr_(row.updated_by),
    created_at: cellToStr_(row.created_at),
    updated_at: cellToStr_(row.updated_at)
  };
}

function readAllEvents_() {
  var rows = readSheetObjects_(SHEET_NAMES_.EVENTS);
  var out = [];
  for (var i = 0; i < rows.length; i++) {
    var ev = normalizeEventRow_(rows[i]);
    if (!ev.id_acara || !ev.tanggal_mulai) continue;
    out.push(ev);
  }
  return out;
}

function sortEventsChronologically_(events) {
  return events.slice().sort(function(a, b) {
    var ra = computeEventEpochs_(a);
    var rb = computeEventEpochs_(b);
    if (ra.start !== rb.start) return ra.start - rb.start;
    if (ra.end !== rb.end) return ra.end - rb.end;
    return a.nama_acara.localeCompare(b.nama_acara);
  });
}

function sanitizePlaceForOutput_(place, role) {
  var base = {
    id_tempat: place.id_tempat,
    nama_tempat: place.nama_tempat,
    warna: place.warna,
    status: place.status,
    urutan: cellToNumber_(place.urutan, 9999)
  };
  if (role === ROLE_.VIEW_ONLY) {
    return base;
  }
  base.created_at = place.created_at;
  base.updated_at = place.updated_at;
  return base;
}

/**
 * Server-side data filtering ketat:
 * Role `view_only` HANYA menerima jadwal & jenis peserta (Umum / Undangan).
 * PJ, CP, Jumlah Peserta Undangan, created_by, updated_by TIDAK PERNAH dikirim.
 */
function sanitizeEventForRole_(ev, placesMap, role) {
  var place = placesMap[ev.id_tempat];
  var namaTempat = place ? place.nama_tempat : (ev.nama_tempat_snapshot || 'Tempat Dihapus');
  var warna = place ? place.warna : '#0F4C3A';

  var base = {
    id_acara: ev.id_acara,
    id_tempat: ev.id_tempat,
    nama_tempat: namaTempat,
    warna: warna,
    nama_acara: ev.nama_acara,
    tanggal_mulai: ev.tanggal_mulai,
    tanggal_selesai: ev.tanggal_selesai,
    is_full_day: ev.is_full_day,
    jam_mulai: ev.jam_mulai,
    jam_selesai: ev.jam_selesai,
    jenis_peserta: ev.jenis_peserta
  };

  if (role === ROLE_.VIEW_ONLY) {
    return base;
  }

  base.penanggung_jawab = ev.penanggung_jawab;
  base.cp = ev.cp;
  base.jumlah_peserta = ev.jenis_peserta === 'Undangan' ? ev.jumlah_peserta : '';
  base.created_by = ev.created_by;
  base.updated_by = ev.updated_by;
  base.created_at = ev.created_at;
  base.updated_at = ev.updated_at;
  return base;
}

function validateEventPayload_(payload, placesMap, existingEvent) {
  var idTempat = cellToStr_(payload.id_tempat).trim();
  var namaAcara = cellToStr_(payload.nama_acara).trim();
  var tanggalMulai = cellToDateStr_(payload.tanggal_mulai);
  var tanggalSelesaiRaw = cellToDateStr_(payload.tanggal_selesai);
  var tanggalSelesai = tanggalSelesaiRaw || tanggalMulai;
  var jamMulai = cellToTimeStr_(payload.jam_mulai);
  var jamSelesai = cellToTimeStr_(payload.jam_selesai);
  var penanggungJawab = cellToStr_(payload.penanggung_jawab).trim();
  var cp = cellToStr_(payload.cp).trim();
  var jenisPeserta = cellToStr_(payload.jenis_peserta).trim();
  var jumlahPesertaRaw = cellToStr_(payload.jumlah_peserta).trim();

  var place = placesMap[idTempat];
  if (!place) {
    throw createApiError_('VALIDATION_ERROR', 'Tempat acara tidak ditemukan.');
  }
  var placeChanged = !existingEvent || existingEvent.id_tempat !== idTempat;
  if (placeChanged && place.status !== 'aktif') {
    throw createApiError_('VALIDATION_ERROR', 'Tempat "' + place.nama_tempat + '" sedang nonaktif dan tidak dapat dipilih untuk acara baru.');
  }

  if (!namaAcara) {
    throw createApiError_('VALIDATION_ERROR', 'Nama acara wajib diisi.');
  }
  if (namaAcara.length > 160) {
    throw createApiError_('VALIDATION_ERROR', 'Nama acara maksimal 160 karakter.');
  }

  if (!isValidDateStr_(tanggalMulai)) {
    throw createApiError_('VALIDATION_ERROR', 'Tanggal mulai harus berformat YYYY-MM-DD yang valid.');
  }
  if (!isValidDateStr_(tanggalSelesai)) {
    throw createApiError_('VALIDATION_ERROR', 'Tanggal selesai harus berformat YYYY-MM-DD yang valid.');
  }
  if (tanggalSelesai < tanggalMulai) {
    throw createApiError_('VALIDATION_ERROR', 'Tanggal selesai tidak boleh sebelum tanggal mulai.');
  }

  var isFullDay = false;
  if (!jamMulai && !jamSelesai) {
    isFullDay = true;
  } else if (!jamMulai || !jamSelesai) {
    throw createApiError_('VALIDATION_ERROR', 'Isi jam mulai dan jam selesai keduanya, atau kosongkan keduanya untuk acara Sehari Penuh.');
  } else {
    if (!isValidTimeStr_(jamMulai) || !isValidTimeStr_(jamSelesai)) {
      throw createApiError_('VALIDATION_ERROR', 'Format jam harus HH:mm (24 jam).');
    }
    var startEpoch = parseWibEpoch_(tanggalMulai, jamMulai);
    var endEpoch = parseWibEpoch_(tanggalSelesai, jamSelesai);
    if (endEpoch <= startEpoch) {
      throw createApiError_('VALIDATION_ERROR', 'Waktu selesai harus lebih akhir daripada waktu mulai.');
    }
  }

  if (!penanggungJawab) {
    throw createApiError_('VALIDATION_ERROR', 'Nama Penanggung Jawab wajib diisi.');
  }
  if (penanggungJawab.length > 120) {
    throw createApiError_('VALIDATION_ERROR', 'Nama Penanggung Jawab maksimal 120 karakter.');
  }

  if (!cp) {
    throw createApiError_('VALIDATION_ERROR', 'Kontak / CP wajib diisi.');
  }
  if (!/^0\d{5,13}$/.test(cp)) {
    throw createApiError_('VALIDATION_ERROR', 'Kontak / CP harus berupa angka dengan awalan 0 dan maksimal 14 digit (6–14 digit).');
  }

  if (jenisPeserta !== 'Umum' && jenisPeserta !== 'Undangan') {
    throw createApiError_('VALIDATION_ERROR', 'Jenis peserta harus Umum atau Undangan.');
  }

  var jumlahPeserta = '';
  if (jenisPeserta === 'Undangan') {
    if (!/^\d+$/.test(jumlahPesertaRaw) || Number(jumlahPesertaRaw) <= 0) {
      throw createApiError_('VALIDATION_ERROR', 'Jumlah peserta wajib diisi angka bulat lebih dari 0 untuk acara Undangan.');
    }
    if (Number(jumlahPesertaRaw) > 100000) {
      throw createApiError_('VALIDATION_ERROR', 'Jumlah peserta melebihi batas wajar (100.000).');
    }
    jumlahPeserta = String(Number(jumlahPesertaRaw));
  }

  return {
    id_tempat: idTempat,
    nama_tempat_snapshot: place.nama_tempat,
    nama_acara: namaAcara,
    tanggal_mulai: tanggalMulai,
    tanggal_selesai: tanggalSelesai,
    is_full_day: isFullDay,
    jam_mulai: isFullDay ? '' : jamMulai,
    jam_selesai: isFullDay ? '' : jamSelesai,
    penanggung_jawab: penanggungJawab,
    cp: cp,
    jenis_peserta: jenisPeserta,
    jumlah_peserta: jumlahPeserta
  };
}

function formatConflictMessage_(conflictEv, placeName) {
  var dateText = conflictEv.tanggal_mulai === conflictEv.tanggal_selesai
    ? conflictEv.tanggal_mulai
    : (conflictEv.tanggal_mulai + ' s.d. ' + conflictEv.tanggal_selesai);
  var timeText = conflictEv.is_full_day
    ? 'Sehari Penuh'
    : (conflictEv.jam_mulai + '–' + conflictEv.jam_selesai + ' WIB');
  return placeName + ' sudah digunakan pada waktu tersebut untuk acara "' + conflictEv.nama_acara + '" (' + dateText + ', ' + timeText + ').';
}

function handleScheduleBootstrap_(session, payload) {
  var bounds = getMonthBoundsWib_(cellToStr_(payload.month).trim());
  var placeData = readPlacesMap_();
  var allEvents = readAllEvents_();
  var nowMs = Date.now();

  var placesOut = [];
  for (var i = 0; i < placeData.list.length; i++) {
    var p = placeData.list[i];
    if (session.role === ROLE_.VIEW_ONLY && p.status !== 'aktif') continue;
    placesOut.push(sanitizePlaceForOutput_(p, session.role));
  }

  var calendarEvents = [];
  var activeUpcoming = [];

  for (var j = 0; j < allEvents.length; j++) {
    var ev = allEvents[j];
    var range = computeEventEpochs_(ev);
    var overlapsMonth = range.start < bounds.endMs && bounds.startMs < range.end;
    var notFinished = range.end > nowMs;

    if (overlapsMonth) {
      calendarEvents.push(sanitizeEventForRole_(ev, placeData.map, session.role));
    }
    if (notFinished) {
      activeUpcoming.push(sanitizeEventForRole_(ev, placeData.map, session.role));
    }
  }

  return {
    data_version: getScheduleVersion_(),
    month: bounds.month,
    places: placesOut,
    calendar_events: sortEventsChronologically_(calendarEvents),
    active_upcoming_events: sortEventsChronologically_(activeUpcoming)
  };
}

function handleEventsList_(session, payload) {
  var monthRaw = cellToStr_(payload.month).trim();
  var idTempatFilter = cellToStr_(payload.id_tempat).trim();
  var useMonthFilter = /^\d{4}-\d{2}$/.test(monthRaw);
  var bounds = useMonthFilter ? getMonthBoundsWib_(monthRaw) : null;

  var placeData = readPlacesMap_();
  var allEvents = readAllEvents_();
  var out = [];

  for (var i = 0; i < allEvents.length; i++) {
    var ev = allEvents[i];
    if (idTempatFilter && ev.id_tempat !== idTempatFilter) continue;
    if (bounds) {
      var range = computeEventEpochs_(ev);
      if (!(range.start < bounds.endMs && bounds.startMs < range.end)) continue;
    }
    out.push(sanitizeEventForRole_(ev, placeData.map, session.role));
  }

  return {
    month: useMonthFilter ? bounds.month : null,
    events: sortEventsChronologically_(out)
  };
}

function handleEventsCreate_(session, payload) {
  requireRole_(session, [ROLE_.ADMIN, ROLE_.SUPER_ADMIN]);

  return withScriptLock_(15000, function() {
    var placeData = readPlacesMap_();
    var valid = validateEventPayload_(payload, placeData.map, null);
    var allEvents = readAllEvents_();
    var conflict = findConflict_(allEvents, valid, null);
    if (conflict) {
      throw createApiError_(
        'CONFLICT',
        formatConflictMessage_(conflict, placeData.map[valid.id_tempat].nama_tempat),
        { conflict_event_id: conflict.id_acara }
      );
    }

    var now = nowWibIso_();
    var idAcara = 'EVT-' + valid.tanggal_mulai.replace(/-/g, '') + '-' + generateRandomHex_(6).toUpperCase();
    var rowObj = {
      id_acara: idAcara,
      id_tempat: valid.id_tempat,
      nama_tempat_snapshot: valid.nama_tempat_snapshot,
      nama_acara: valid.nama_acara,
      tanggal_mulai: valid.tanggal_mulai,
      tanggal_selesai: valid.tanggal_selesai,
      is_full_day: valid.is_full_day ? 'TRUE' : 'FALSE',
      jam_mulai: valid.jam_mulai,
      jam_selesai: valid.jam_selesai,
      penanggung_jawab: valid.penanggung_jawab,
      cp: valid.cp,
      jenis_peserta: valid.jenis_peserta,
      jumlah_peserta: valid.jumlah_peserta,
      created_by: session.username,
      updated_by: session.username,
      created_at: now,
      updated_at: now
    };
    appendPlainTextRow_(SHEET_NAMES_.EVENTS, rowObj);
    var newVer = bumpScheduleVersion_();
    writeAuditLog_(
      session.username,
      session.role,
      'events.create',
      'event',
      idAcara,
      valid.nama_acara + ' @ ' + valid.nama_tempat_snapshot + ' (' + valid.tanggal_mulai + ')'
    );

    return {
      data_version: newVer,
      event: sanitizeEventForRole_(
        normalizeEventRow_(rowObj),
        placeData.map,
        session.role
      )
    };
  });
}

function handleEventsUpdate_(session, payload) {
  requireRole_(session, [ROLE_.ADMIN, ROLE_.SUPER_ADMIN]);
  var idAcara = cellToStr_(payload.id_acara).trim();
  if (!idAcara) {
    throw createApiError_('VALIDATION_ERROR', 'Parameter id_acara wajib diisi.');
  }

  return withScriptLock_(15000, function() {
    var allEvents = readAllEvents_();
    var existing = null;
    for (var i = 0; i < allEvents.length; i++) {
      if (allEvents[i].id_acara === idAcara) {
        existing = allEvents[i];
        break;
      }
    }
    if (!existing) {
      throw createApiError_('NOT_FOUND', 'Acara tidak ditemukan.');
    }

    var placeData = readPlacesMap_();
    var valid = validateEventPayload_(payload, placeData.map, existing);
    var conflict = findConflict_(allEvents, valid, idAcara);
    if (conflict) {
      throw createApiError_(
        'CONFLICT',
        formatConflictMessage_(conflict, placeData.map[valid.id_tempat].nama_tempat),
        { conflict_event_id: conflict.id_acara }
      );
    }

    var now = nowWibIso_();
    var updatedObj = {
      id_acara: idAcara,
      id_tempat: valid.id_tempat,
      nama_tempat_snapshot: valid.nama_tempat_snapshot,
      nama_acara: valid.nama_acara,
      tanggal_mulai: valid.tanggal_mulai,
      tanggal_selesai: valid.tanggal_selesai,
      is_full_day: valid.is_full_day ? 'TRUE' : 'FALSE',
      jam_mulai: valid.jam_mulai,
      jam_selesai: valid.jam_selesai,
      penanggung_jawab: valid.penanggung_jawab,
      cp: valid.cp,
      jenis_peserta: valid.jenis_peserta,
      jumlah_peserta: valid.jumlah_peserta,
      created_by: existing.created_by,
      updated_by: session.username,
      created_at: existing.created_at,
      updated_at: now
    };
    setPlainTextRow_(SHEET_NAMES_.EVENTS, existing._rowIndex, updatedObj);
    var newVer = bumpScheduleVersion_();
    writeAuditLog_(
      session.username,
      session.role,
      'events.update',
      'event',
      idAcara,
      valid.nama_acara + ' @ ' + valid.nama_tempat_snapshot + ' (' + valid.tanggal_mulai + ')'
    );

    return {
      data_version: newVer,
      event: sanitizeEventForRole_(
        normalizeEventRow_(updatedObj),
        placeData.map,
        session.role
      )
    };
  });
}

function handleEventsDelete_(session, payload) {
  requireRole_(session, [ROLE_.ADMIN, ROLE_.SUPER_ADMIN]);
  var idAcara = cellToStr_(payload.id_acara).trim();
  if (!idAcara) {
    throw createApiError_('VALIDATION_ERROR', 'Parameter id_acara wajib diisi.');
  }

  return withScriptLock_(15000, function() {
    var allEvents = readAllEvents_();
    var existing = null;
    for (var i = 0; i < allEvents.length; i++) {
      if (allEvents[i].id_acara === idAcara) {
        existing = allEvents[i];
        break;
      }
    }
    if (!existing) {
      throw createApiError_('NOT_FOUND', 'Acara tidak ditemukan.');
    }
    getSheet_(SHEET_NAMES_.EVENTS).deleteRow(existing._rowIndex);
    var newVer = bumpScheduleVersion_();
    writeAuditLog_(
      session.username,
      session.role,
      'events.delete',
      'event',
      idAcara,
      'Hapus acara "' + existing.nama_acara + '" (' + existing.tanggal_mulai + ')'
    );
    return { deleted: true, id_acara: idAcara, data_version: newVer };
  });
}

function handlePlacesList_(session, payload) {
  var includeInactive = session.role !== ROLE_.VIEW_ONLY && payload.include_inactive !== false;
  var placeData = readPlacesMap_();
  var out = [];
  for (var i = 0; i < placeData.list.length; i++) {
    var p = placeData.list[i];
    if (!includeInactive && p.status !== 'aktif') continue;
    out.push(sanitizePlaceForOutput_(p, session.role));
  }
  return { places: out };
}

function validatePlacePayload_(payload) {
  var namaTempat = cellToStr_(payload.nama_tempat).trim();
  var warna = cellToStr_(payload.warna).trim().toUpperCase();
  var status = cellToStr_(payload.status).trim() || 'aktif';

  if (!namaTempat) {
    throw createApiError_('VALIDATION_ERROR', 'Nama tempat wajib diisi.');
  }
  if (namaTempat.length > 80) {
    throw createApiError_('VALIDATION_ERROR', 'Nama tempat maksimal 80 karakter.');
  }
  if (!/^#[0-9A-F]{6}$/.test(warna)) {
    throw createApiError_('VALIDATION_ERROR', 'Kode warna penanda harus berformat hex (contoh: #0F4C3A).');
  }
  if (status !== 'aktif' && status !== 'nonaktif') {
    throw createApiError_('VALIDATION_ERROR', 'Status tempat harus aktif atau nonaktif.');
  }
  return {
    nama_tempat: namaTempat,
    warna: warna,
    status: status
  };
}

function handlePlacesCreate_(session, payload) {
  requireRole_(session, [ROLE_.ADMIN, ROLE_.SUPER_ADMIN]);
  var valid = validatePlacePayload_(payload);

  return withScriptLock_(15000, function() {
    ensurePlacesUrutanColumn_();
    var placeData = readPlacesMap_();
    var targetLower = valid.nama_tempat.toLowerCase();
    var maxUrutan = 0;
    for (var i = 0; i < placeData.list.length; i++) {
      if (placeData.list[i].nama_tempat.toLowerCase() === targetLower) {
        throw createApiError_('CONFLICT', 'Nama tempat "' + valid.nama_tempat + '" sudah terdaftar.');
      }
      if (placeData.list[i].urutan > maxUrutan && placeData.list[i].urutan < 9000) {
        maxUrutan = placeData.list[i].urutan;
      }
    }

    var now = nowWibIso_();
    var idTempat = 'PLC-' + generateRandomHex_(6).toUpperCase();
    var rowObj = {
      id_tempat: idTempat,
      nama_tempat: valid.nama_tempat,
      warna: valid.warna,
      status: valid.status,
      created_at: now,
      updated_at: now,
      urutan: String(maxUrutan + 1)
    };
    appendPlainTextRow_(SHEET_NAMES_.PLACES, rowObj);
    var newVer = bumpScheduleVersion_();
    writeAuditLog_(session.username, session.role, 'places.create', 'place', idTempat, valid.nama_tempat + ' (' + valid.status + ')');
    return { data_version: newVer, place: sanitizePlaceForOutput_(rowObj, session.role) };
  });
}

function handlePlacesUpdate_(session, payload) {
  requireRole_(session, [ROLE_.ADMIN, ROLE_.SUPER_ADMIN]);
  var idTempat = cellToStr_(payload.id_tempat).trim();
  if (!idTempat) {
    throw createApiError_('VALIDATION_ERROR', 'Parameter id_tempat wajib diisi.');
  }
  var valid = validatePlacePayload_(payload);

  return withScriptLock_(15000, function() {
    var placeData = readPlacesMap_();
    var existing = placeData.map[idTempat];
    if (!existing) {
      throw createApiError_('NOT_FOUND', 'Tempat tidak ditemukan.');
    }

    var targetLower = valid.nama_tempat.toLowerCase();
    for (var i = 0; i < placeData.list.length; i++) {
      var p = placeData.list[i];
      if (p.id_tempat !== idTempat && p.nama_tempat.toLowerCase() === targetLower) {
        throw createApiError_('CONFLICT', 'Nama tempat "' + valid.nama_tempat + '" sudah digunakan.');
      }
    }

    ensurePlacesUrutanColumn_();
    var nameChanged = existing.nama_tempat !== valid.nama_tempat;
    var rowObj = {
      id_tempat: idTempat,
      nama_tempat: valid.nama_tempat,
      warna: valid.warna,
      status: valid.status,
      created_at: existing.created_at,
      updated_at: nowWibIso_(),
      urutan: String(existing.urutan || existing._rowIndex || 9999)
    };
    setPlainTextRow_(SHEET_NAMES_.PLACES, existing._rowIndex, rowObj);

    // Sinkronkan nama_tempat_snapshot pada acara yang sedang berlangsung / belum selesai
    if (nameChanged) {
      var nowMs = Date.now();
      var allEvents = readAllEvents_();
      for (var j = 0; j < allEvents.length; j++) {
        var ev = allEvents[j];
        if (ev.id_tempat === idTempat && computeEventEpochs_(ev).end > nowMs) {
          ev.nama_tempat_snapshot = valid.nama_tempat;
          ev.updated_at = nowWibIso_();
          setPlainTextRow_(SHEET_NAMES_.EVENTS, ev._rowIndex, {
            id_acara: ev.id_acara,
            id_tempat: ev.id_tempat,
            nama_tempat_snapshot: ev.nama_tempat_snapshot,
            nama_acara: ev.nama_acara,
            tanggal_mulai: ev.tanggal_mulai,
            tanggal_selesai: ev.tanggal_selesai,
            is_full_day: ev.is_full_day ? 'TRUE' : 'FALSE',
            jam_mulai: ev.jam_mulai,
            jam_selesai: ev.jam_selesai,
            penanggung_jawab: ev.penanggung_jawab,
            cp: ev.cp,
            jenis_peserta: ev.jenis_peserta,
            jumlah_peserta: ev.jumlah_peserta,
            created_by: ev.created_by,
            updated_by: ev.updated_by,
            created_at: ev.created_at,
            updated_at: ev.updated_at
          });
        }
      }
    }

    var newVer = bumpScheduleVersion_();
    writeAuditLog_(session.username, session.role, 'places.update', 'place', idTempat, valid.nama_tempat + ' (' + valid.status + ')');
    return { data_version: newVer, place: sanitizePlaceForOutput_(rowObj, session.role) };
  });
}

function handlePlacesDelete_(session, payload) {
  requireRole_(session, [ROLE_.ADMIN, ROLE_.SUPER_ADMIN]);
  var idTempat = cellToStr_(payload.id_tempat).trim();
  if (!idTempat) {
    throw createApiError_('VALIDATION_ERROR', 'Parameter id_tempat wajib diisi.');
  }

  return withScriptLock_(15000, function() {
    var placeData = readPlacesMap_();
    var existing = placeData.map[idTempat];
    if (!existing) {
      throw createApiError_('NOT_FOUND', 'Tempat tidak ditemukan.');
    }

    var nowMs = Date.now();
    var allEvents = readAllEvents_();
    var activeCount = 0;
    for (var i = 0; i < allEvents.length; i++) {
      var ev = allEvents[i];
      if (ev.id_tempat === idTempat && computeEventEpochs_(ev).end > nowMs) {
        activeCount++;
      }
    }
    if (activeCount > 0) {
      throw createApiError_(
        'CONFLICT',
        'Tempat "' + existing.nama_tempat + '" masih memiliki ' + activeCount + ' acara aktif/terjadwal. Ubah statusnya menjadi Nonaktif atau pindahkan acaranya terlebih dahulu.'
      );
    }

    getSheet_(SHEET_NAMES_.PLACES).deleteRow(existing._rowIndex);
    var newVer = bumpScheduleVersion_();
    writeAuditLog_(session.username, session.role, 'places.delete', 'place', idTempat, 'Hapus tempat "' + existing.nama_tempat + '"');
    return { deleted: true, id_tempat: idTempat, data_version: newVer };
  });
}

function handlePlacesReorder_(session, payload) {
  requireRole_(session, [ROLE_.ADMIN, ROLE_.SUPER_ADMIN]);
  var orderedIds = Array.isArray(payload.ordered_ids) ? payload.ordered_ids : [];
  if (orderedIds.length === 0) {
    throw createApiError_('VALIDATION_ERROR', 'Daftar urutan tempat tidak boleh kosong.');
  }

  return withScriptLock_(15000, function() {
    ensurePlacesUrutanColumn_();
    var placeData = readPlacesMap_();
    var seen = {};
    var rank = 1;
    var now = nowWibIso_();

    for (var i = 0; i < orderedIds.length; i++) {
      var id = cellToStr_(orderedIds[i]).trim();
      if (!id || seen[id] || !placeData.map[id]) continue;
      seen[id] = true;
      var p = placeData.map[id];
      p.urutan = rank++;
      p.updated_at = now;
      setPlainTextRow_(SHEET_NAMES_.PLACES, p._rowIndex, {
        id_tempat: p.id_tempat,
        nama_tempat: p.nama_tempat,
        warna: p.warna,
        status: p.status,
        created_at: p.created_at,
        updated_at: p.updated_at,
        urutan: String(p.urutan)
      });
    }

    // Tempat lain yang tidak tercantum tetap diletakkan rapi di akhir
    for (var j = 0; j < placeData.list.length; j++) {
      var rem = placeData.list[j];
      if (seen[rem.id_tempat]) continue;
      rem.urutan = rank++;
      rem.updated_at = now;
      setPlainTextRow_(SHEET_NAMES_.PLACES, rem._rowIndex, {
        id_tempat: rem.id_tempat,
        nama_tempat: rem.nama_tempat,
        warna: rem.warna,
        status: rem.status,
        created_at: rem.created_at,
        updated_at: rem.updated_at,
        urutan: String(rem.urutan)
      });
    }

    var newVer = bumpScheduleVersion_();
    var refreshed = readPlacesMap_();
    var placesOut = [];
    for (var k = 0; k < refreshed.list.length; k++) {
      placesOut.push(sanitizePlaceForOutput_(refreshed.list[k], session.role));
    }

    writeAuditLog_(session.username, session.role, 'places.reorder', 'place', 'ORDER', 'Mengatur ulang tata letak ' + (rank - 1) + ' tempat');
    return { data_version: newVer, places: placesOut };
  });
}

/**
 * Bootstrap khusus Live Magic Link (6 jam, strictly read-only).
 * Hanya mengirim tempat aktif & acara belum selesai tanpa PJ, CP, jumlah peserta, ataupun metadata admin.
 */
function handleLiveBootstrap_(liveObj) {
  var placeData = readPlacesMap_();
  var allEvents = readAllEvents_();
  var nowMs = Date.now();

  var placesOut = [];
  var activePlaceIds = {};
  for (var i = 0; i < placeData.list.length; i++) {
    var p = placeData.list[i];
    if (p.status !== 'aktif') continue;
    activePlaceIds[p.id_tempat] = true;
    placesOut.push(sanitizePlaceForOutput_(p, ROLE_.VIEW_ONLY));
  }

  var activeUpcoming = [];
  for (var j = 0; j < allEvents.length; j++) {
    var ev = allEvents[j];
    if (!activePlaceIds[ev.id_tempat]) continue;
    var range = computeEventEpochs_(ev);
    if (range.end > nowMs) {
      activeUpcoming.push(sanitizeEventForRole_(ev, placeData.map, ROLE_.VIEW_ONLY));
    }
  }

  return {
    id_link: liveObj.id_link,
    expires_at: liveObj.expires_at,
    data_version: getScheduleVersion_(),
    places: placesOut,
    active_upcoming_events: sortEventsChronologically_(activeUpcoming)
  };
}
