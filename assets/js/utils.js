/**
 * utils.js — Utilitas WIB, Sanitasi Anti-XSS, Status Live (Point 1) & Anti-Bentrok Client Hint
 * Point 1: Hanya ada status "Sedang Berlangsung" dan "Segera Dimulai" (<= 60 menit).
 * Acara > 60 menit tetap tampil bersih TANPA label "Mendatang".
 */
(function (global) {
  'use strict';

  var WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
  var SOON_THRESHOLD_MS = (global.MN_CONFIG && global.MN_CONFIG.SOON_THRESHOLD_MS) || 60 * 60 * 1000;

  var MONTH_NAMES_ID = [
    'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
    'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
  ];

  var MONTH_SHORT_ID = [
    'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun',
    'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'
  ];

  var DAY_NAMES_ID = [
    'Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'
  ];

  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function sanitizeHexColor(color, fallback) {
    var s = String(color || '').trim();
    return /^#[0-9A-Fa-f]{6}$/.test(s) ? s : (fallback || '#0F4C3A');
  }

  function getNowMs() {
    var offset = (global.MN_API && typeof global.MN_API.getServerTimeOffsetMs === 'function')
      ? global.MN_API.getServerTimeOffsetMs()
      : 0;
    return Date.now() + offset;
  }

  /**
   * Mendapatkan komponen tanggal/jam WIB dari epoch UTC ms.
   */
  function getWibParts(epochMs) {
    var dt = new Date((epochMs !== undefined ? epochMs : getNowMs()) + WIB_OFFSET_MS);
    var year = dt.getUTCFullYear();
    var month = dt.getUTCMonth() + 1;
    var day = dt.getUTCDate();
    var weekday = dt.getUTCDay();
    var hour = dt.getUTCHours();
    var minute = dt.getUTCMinutes();
    var second = dt.getUTCSeconds();
    return {
      year: year,
      month: month,
      day: day,
      weekday: weekday,
      hour: hour,
      minute: minute,
      second: second,
      dateStr: year + '-' + String(month).padStart(2, '0') + '-' + String(day).padStart(2, '0'),
      monthStr: year + '-' + String(month).padStart(2, '0'),
      timeStr: String(hour).padStart(2, '0') + ':' + String(minute).padStart(2, '0')
    };
  }

  function getCurrentMonthWib() {
    return getWibParts(getNowMs()).monthStr;
  }

  function getTodayDateWib() {
    return getWibParts(getNowMs()).dateStr;
  }

  function formatLiveClockWib(epochMs) {
    var p = getWibParts(epochMs);
    var sec = String(p.second).padStart(2, '0');
    return (
      DAY_NAMES_ID[p.weekday] + ', ' +
      p.day + ' ' + MONTH_SHORT_ID[p.month - 1] + ' ' + p.year +
      ' · ' + p.timeStr + ':' + sec + ' WIB'
    );
  }

  function parseWibEpoch(dateStr, timeStr) {
    var dp = String(dateStr || '').split('-');
    if (dp.length !== 3) return NaN;
    var tp = String(timeStr || '00:00').split(':');
    return Date.UTC(
      Number(dp[0]),
      Number(dp[1]) - 1,
      Number(dp[2]),
      Number(tp[0] || 0),
      Number(tp[1] || 0),
      0,
      0
    ) - WIB_OFFSET_MS;
  }

  function addDaysIso(dateStr, days) {
    var dp = String(dateStr || '').split('-');
    var dt = new Date(Date.UTC(Number(dp[0]), Number(dp[1]) - 1, Number(dp[2]) + days));
    return (
      dt.getUTCFullYear() + '-' +
      String(dt.getUTCMonth() + 1).padStart(2, '0') + '-' +
      String(dt.getUTCDate()).padStart(2, '0')
    );
  }

  function computeEventEpochs(ev) {
    var startDate = ev.tanggal_mulai;
    var endDate = ev.tanggal_selesai || startDate;
    if (ev.is_full_day) {
      return {
        start: parseWibEpoch(startDate, '00:00'),
        end: parseWibEpoch(addDaysIso(endDate, 1), '00:00')
      };
    }
    return {
      start: parseWibEpoch(startDate, ev.jam_mulai || '00:00'),
      end: parseWibEpoch(endDate, ev.jam_selesai || '23:59')
    };
  }

  function formatDurationShort(ms) {
    var totalMins = Math.max(1, Math.ceil(ms / 60000));
    if (totalMins < 60) return totalMins + ' menit';
    var h = Math.floor(totalMins / 60);
    var m = totalMins % 60;
    if (h >= 24) {
      var d = Math.floor(h / 24);
      var rh = h % 24;
      return rh > 0 ? (d + ' hari ' + rh + ' jam') : (d + ' hari');
    }
    return m > 0 ? (h + ' jam ' + m + ' mnt') : (h + ' jam');
  }

  /**
   * Status live WIB (Point 1):
   * - 'sedang_berlangsung': start <= now < end
   * - 'segera_dimulai':     0 < start - now <= 60 menit
   * - 'terjadwal':          start - now > 60 menit (tanpa badge "Mendatang")
   * - 'selesai':            now >= end
   */
  function getEventLiveStatus(ev, nowMsOverride) {
    var nowMs = nowMsOverride !== undefined ? nowMsOverride : getNowMs();
    var range = computeEventEpochs(ev);

    if (nowMs >= range.end) {
      return {
        state: 'selesai',
        label: 'Selesai',
        countdownText: ''
      };
    }

    if (nowMs >= range.start && nowMs < range.end) {
      return {
        state: 'sedang_berlangsung',
        label: 'Sedang Berlangsung',
        countdownText: 'Sisa ' + formatDurationShort(range.end - nowMs)
      };
    }

    var diffStart = range.start - nowMs;
    if (diffStart > 0 && diffStart <= SOON_THRESHOLD_MS) {
      return {
        state: 'segera_dimulai',
        label: 'Segera Dimulai',
        countdownText: 'Dalam ' + Math.max(1, Math.ceil(diffStart / 60000)) + ' menit'
      };
    }

    return {
      state: 'terjadwal',
      label: '',
      countdownText: ''
    };
  }

  function formatTanggalId(dateStr, includeDay) {
    if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr || '-';
    var p = dateStr.split('-');
    var y = Number(p[0]);
    var m = Number(p[1]);
    var d = Number(p[2]);
    var text = d + ' ' + MONTH_SHORT_ID[m - 1] + ' ' + y;
    if (includeDay) {
      var wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
      return DAY_NAMES_ID[wd] + ', ' + text;
    }
    return text;
  }

  function formatRentangTanggal(startDate, endDate, includeDay) {
    if (!endDate || endDate === startDate) {
      return formatTanggalId(startDate, includeDay);
    }
    return formatTanggalId(startDate, includeDay) + ' – ' + formatTanggalId(endDate, false);
  }

  function formatJamAcara(ev) {
    if (ev.is_full_day) return 'Sehari Penuh';
    if (ev.tanggal_mulai !== (ev.tanggal_selesai || ev.tanggal_mulai)) {
      return ev.jam_mulai + ' – ' + ev.jam_selesai + ' WIB';
    }
    return ev.jam_mulai + ' – ' + ev.jam_selesai + ' WIB';
  }

  function formatMonthLabel(monthStr) {
    if (!monthStr || !/^\d{4}-\d{2}$/.test(monthStr)) return monthStr || '';
    var p = monthStr.split('-');
    return MONTH_NAMES_ID[Number(p[1]) - 1] + ' ' + p[0];
  }

  function shiftMonth(monthStr, delta) {
    var p = monthStr.split('-');
    var dt = new Date(Date.UTC(Number(p[0]), Number(p[1]) - 1 + delta, 1));
    return dt.getUTCFullYear() + '-' + String(dt.getUTCMonth() + 1).padStart(2, '0');
  }

  function formatDateTimeShort(isoStr) {
    if (!isoStr) return '-';
    var ms = Date.parse(isoStr);
    if (isNaN(ms)) return String(isoStr);
    var p = getWibParts(ms);
    return p.day + ' ' + MONTH_SHORT_ID[p.month - 1] + ' ' + p.year + ' ' + p.timeStr + ' WIB';
  }

  function checkClientConflict(events, candidate, excludeId) {
    if (!candidate.id_tempat || !candidate.tanggal_mulai) return null;
    var normalized = {
      id_tempat: candidate.id_tempat,
      tanggal_mulai: candidate.tanggal_mulai,
      tanggal_selesai: candidate.tanggal_selesai || candidate.tanggal_mulai,
      is_full_day: !candidate.jam_mulai && !candidate.jam_selesai,
      jam_mulai: candidate.jam_mulai || '',
      jam_selesai: candidate.jam_selesai || ''
    };
    var candRange = computeEventEpochs(normalized);
    if (isNaN(candRange.start) || isNaN(candRange.end) || candRange.end <= candRange.start) {
      return null;
    }

    for (var i = 0; i < (events || []).length; i++) {
      var ev = events[i];
      if (excludeId && ev.id_acara === excludeId) continue;
      if (ev.id_tempat !== normalized.id_tempat) continue;
      var evRange = computeEventEpochs(ev);
      if (candRange.start < evRange.end && evRange.start < candRange.end) {
        return ev;
      }
    }
    return null;
  }

  function ensureToastContainer() {
    var el = document.getElementById('mn-toast-container');
    if (!el) {
      el = document.createElement('div');
      el.id = 'mn-toast-container';
      document.body.appendChild(el);
    }
    return el;
  }

  var ALERT_ICON_SVG =
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">' +
      '<circle cx="12" cy="12" r="10"/>' +
      '<line x1="12" y1="8" x2="12" y2="12"/>' +
      '<line x1="12" y1="16" x2="12.01" y2="16"/>' +
    '</svg>';

  var TOAST_META = {
    success: {
      title: 'Berhasil',
      duration: 3400,
      svg: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>'
    },
    error: {
      title: 'Terjadi Kesalahan',
      duration: 5000,
      svg: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>'
    },
    warning: {
      title: 'Perhatian',
      duration: 4400,
      svg: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>'
    },
    info: {
      title: 'Informasi',
      duration: 3200,
      svg: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>'
    }
  };

  function showToast(message, type, customTitle) {
    var container = ensureToastContainer();
    var kind = TOAST_META[type] ? type : 'success';
    var meta = TOAST_META[kind];

    var toast = document.createElement('div');
    toast.className = 'mn-toast mn-toast-' + kind;
    toast.setAttribute('role', kind === 'error' || kind === 'warning' ? 'alert' : 'status');
    toast.style.setProperty('--toast-duration', meta.duration + 'ms');

    var iconWrap = document.createElement('div');
    iconWrap.className = 'mn-toast-icon';
    iconWrap.innerHTML = meta.svg;

    var contentWrap = document.createElement('div');
    contentWrap.className = 'mn-toast-content';

    var titleEl = document.createElement('div');
    titleEl.className = 'mn-toast-title';
    titleEl.textContent = customTitle || meta.title;

    var msgEl = document.createElement('div');
    msgEl.className = 'mn-toast-message';
    msgEl.textContent = String(message || '');

    contentWrap.appendChild(titleEl);
    contentWrap.appendChild(msgEl);

    var closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'mn-toast-close';
    closeBtn.setAttribute('aria-label', 'Tutup notifikasi');
    closeBtn.textContent = '×';

    var progress = document.createElement('div');
    progress.className = 'mn-toast-progress';

    toast.appendChild(iconWrap);
    toast.appendChild(contentWrap);
    toast.appendChild(closeBtn);
    toast.appendChild(progress);
    container.appendChild(toast);

    var removed = false;
    function dismiss() {
      if (removed) return;
      removed = true;
      clearTimeout(timer);
      toast.style.transition = 'opacity 0.22s ease, transform 0.22s ease';
      toast.style.opacity = '0';
      toast.style.transform = 'translateX(16px)';
      setTimeout(function () {
        if (toast.parentNode) toast.parentNode.removeChild(toast);
      }, 240);
    }

    closeBtn.addEventListener('click', dismiss);

    if (global.MN_ANIM && typeof global.MN_ANIM.animateToastIn === 'function') {
      global.MN_ANIM.animateToastIn(toast);
    }

    var timer = setTimeout(dismiss, meta.duration);
  }

  /* =========== Custom Inline Form Validation (No Browser Tooltip) =========== */
  function getFieldAnchor(inputEl) {
    if (!inputEl) return null;
    if (inputEl.parentNode && inputEl.parentNode.classList && inputEl.parentNode.classList.contains('relative')) {
      return inputEl.parentNode;
    }
    return inputEl;
  }

  function clearFieldError(inputEl) {
    if (!inputEl) return;
    inputEl.classList.remove('is-invalid');
    inputEl.removeAttribute('aria-invalid');
    var anchor = getFieldAnchor(inputEl);
    if (anchor && anchor.nextElementSibling && anchor.nextElementSibling.classList && anchor.nextElementSibling.classList.contains('mn-field-error')) {
      anchor.nextElementSibling.parentNode.removeChild(anchor.nextElementSibling);
    }
  }

  function clearFormErrors(formEl) {
    if (!formEl) return;
    var invalids = formEl.querySelectorAll('.is-invalid');
    for (var i = 0; i < invalids.length; i++) {
      invalids[i].classList.remove('is-invalid');
      invalids[i].removeAttribute('aria-invalid');
    }
    var errs = formEl.querySelectorAll('.mn-field-error');
    for (var j = 0; j < errs.length; j++) {
      if (errs[j].parentNode) errs[j].parentNode.removeChild(errs[j]);
    }
  }

  function setFieldError(inputEl, message) {
    if (!inputEl) return;
    clearFieldError(inputEl);
    // Paksa restart animasi shake
    void inputEl.offsetWidth;
    inputEl.classList.add('is-invalid');
    inputEl.setAttribute('aria-invalid', 'true');

    var errEl = document.createElement('div');
    errEl.className = 'mn-field-error';
    errEl.setAttribute('role', 'alert');

    var iconWrap = document.createElement('span');
    iconWrap.innerHTML = ALERT_ICON_SVG;
    var textSpan = document.createElement('span');
    textSpan.textContent = String(message || 'Isian tidak valid.');

    errEl.appendChild(iconWrap);
    errEl.appendChild(textSpan);

    var anchor = getFieldAnchor(inputEl);
    if (anchor && anchor.parentNode) {
      anchor.parentNode.insertBefore(errEl, anchor.nextSibling);
    }
  }

  function attachLiveErrorClear(formEl) {
    if (!formEl || formEl.dataset.mnLiveClear === '1') return;
    formEl.dataset.mnLiveClear = '1';
    formEl.addEventListener('input', function (e) {
      if (e.target && e.target.classList && e.target.classList.contains('is-invalid')) {
        clearFieldError(e.target);
      }
    });
    formEl.addEventListener('change', function (e) {
      if (e.target && e.target.classList && e.target.classList.contains('is-invalid')) {
        clearFieldError(e.target);
      }
    });
  }

  function validateRequiredAndRules(formEl, rules) {
    clearFormErrors(formEl);
    var firstBad = null;
    for (var i = 0; i < (rules || []).length; i++) {
      var rule = rules[i];
      if (!rule || !rule.el) continue;
      if (!rule.check()) {
        setFieldError(rule.el, rule.message);
        if (!firstBad) firstBad = rule.el;
      }
    }
    if (firstBad) {
      try {
        firstBad.scrollIntoView({ behavior: 'smooth', block: 'center' });
        firstBad.focus({ preventScroll: true });
      } catch (e) {}
      showToast('Periksa kembali isian yang ditandai merah.', 'warning', 'Data Belum Sesuai');
      return false;
    }
    return true;
  }

  global.MN_UTILS = {
    MONTH_NAMES_ID: MONTH_NAMES_ID,
    MONTH_SHORT_ID: MONTH_SHORT_ID,
    DAY_NAMES_ID: DAY_NAMES_ID,
    escapeHtml: escapeHtml,
    sanitizeHexColor: sanitizeHexColor,
    getNowMs: getNowMs,
    getWibParts: getWibParts,
    getCurrentMonthWib: getCurrentMonthWib,
    getTodayDateWib: getTodayDateWib,
    formatLiveClockWib: formatLiveClockWib,
    parseWibEpoch: parseWibEpoch,
    addDaysIso: addDaysIso,
    computeEventEpochs: computeEventEpochs,
    getEventLiveStatus: getEventLiveStatus,
    formatTanggalId: formatTanggalId,
    formatRentangTanggal: formatRentangTanggal,
    formatJamAcara: formatJamAcara,
    formatMonthLabel: formatMonthLabel,
    shiftMonth: shiftMonth,
    formatDateTimeShort: formatDateTimeShort,
    checkClientConflict: checkClientConflict,
    showToast: showToast,
    clearFieldError: clearFieldError,
    clearFormErrors: clearFormErrors,
    setFieldError: setFieldError,
    attachLiveErrorClear: attachLiveErrorClear,
    validateRequiredAndRules: validateRequiredAndRules
  };
})(window);
