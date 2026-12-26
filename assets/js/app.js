/**
 * app.js — Controller Tunggal Sistem Penjadwalan & Informasi Acara Pura Mangkunegaran
 * Satu pintu masuk (index.html) untuk 3 role dengan otorisasi & filtering server-side GAS:
 *   - view_only   : View Per Tempat & View Kalender (tanpa PJ/CP/Jumlah Peserta, tanpa CRUD/PDF)
 *   - admin       : Dashboard penuh (+ ganti password sendiri)
 *   - super_admin : Dashboard penuh + Kelola Akun & Audit Log/Sesi (password super_admin via GAS)
 *
 * Pustaka jsPDF / AutoTable / pdf-export.js di-lazy-load hanya saat admin/super_admin mengunduh PDF.
 */
(function () {
  'use strict';

  var CFG = window.MN_CONFIG;
  var API = window.MN_API;
  var U = window.MN_UTILS;
  var ANIM = window.MN_ANIM;

  var state = {
    user: null,
    viewerTab: 'places',
    adminSection: 'places-view',
    month: U.getCurrentMonthWib(),
    agendaMonth: U.getCurrentMonthWib(),
    agendaPlaceFilter: '',
    agendaSearch: '',
    calPlaceFilter: '',
    pdfMonth: U.getCurrentMonthWib(),
    pdfPlaceFilter: '',
    places: [],
    calendarEvents: [],
    agendaEvents: [],
    activeUpcomingEvents: [],
    users: [],
    auditLogs: [],
    sessions: [],
    lastSyncIso: '',
    dataVersion: '',
    modalLocked: false
  };

  var clockTimer = null;
  var liveTickTimer = null;
  var refreshTimer = null;
  var versionPollTimer = null;
  var versionPollInFlight = false;
  var versionEndpointSupported = true;
  var pdfLibsPromise = null;
  var el = {};

  function bindElements() {
    el.loginView = document.getElementById('login-view');
    el.configWarning = document.getElementById('config-warning');
    el.loginAlert = document.getElementById('login-alert');
    el.loginForm = document.getElementById('login-form');
    el.loginUsername = document.getElementById('login-username');
    el.loginPassword = document.getElementById('login-password');
    el.loginTogglePwd = document.getElementById('login-toggle-pwd');
    el.loginBtn = document.getElementById('login-btn');

    // Viewer shell
    el.viewerApp = document.getElementById('viewer-app-view');
    el.viewerMain = document.getElementById('viewer-main');
    el.viewerLiveClock = document.getElementById('viewer-live-clock');
    el.viewerLiveClockMobile = document.getElementById('viewer-live-clock-mobile');
    el.viewerUserName = document.getElementById('viewer-user-name');
    el.viewerLastSync = document.getElementById('viewer-last-sync');
    el.viewerLastSyncMobile = document.getElementById('viewer-last-sync-mobile');
    el.viewerRefreshBtn = document.getElementById('viewer-refresh-btn');
    el.viewerLogoutBtn = document.getElementById('viewer-logout-btn');
    el.viewerLoading = document.getElementById('viewer-loading');
    el.viewerTabPlaces = document.getElementById('viewer-tab-places');
    el.viewerTabCalendar = document.getElementById('viewer-tab-calendar');
    el.viewerTabButtons = document.querySelectorAll('[data-viewer-tab]');

    // Admin shell
    el.adminApp = document.getElementById('admin-app-view');
    el.adminMain = document.getElementById('admin-main');
    el.adminLiveClock = document.getElementById('admin-live-clock');
    el.adminUserName = document.getElementById('admin-user-name');
    el.adminUserRole = document.getElementById('admin-user-role');
    el.adminLastSync = document.getElementById('admin-last-sync');
    el.adminRefreshBtn = document.getElementById('admin-refresh-btn');
    el.adminLogoutBtn = document.getElementById('admin-logout-btn');
    el.adminSidebar = document.getElementById('admin-sidebar');
    el.adminSidebarBackdrop = document.getElementById('admin-sidebar-backdrop');
    el.adminMobileMenuBtn = document.getElementById('admin-mobile-menu-btn');
    el.adminSidebarCloseBtn = document.getElementById('admin-sidebar-close');
    el.adminNavButtons = document.querySelectorAll('[data-admin-section]');
    el.superOnlyNodes = document.querySelectorAll('[data-super-only]');
    el.adminLoading = document.getElementById('admin-loading');
    el.sections = {
      'places-view': document.getElementById('sec-places-view'),
      'calendar-view': document.getElementById('sec-calendar-view'),
      'agenda': document.getElementById('sec-agenda'),
      'places-manage': document.getElementById('sec-places-manage'),
      'pdf': document.getElementById('sec-pdf'),
      'account': document.getElementById('sec-account'),
      'users': document.getElementById('sec-users'),
      'audit': document.getElementById('sec-audit')
    };

    // Shared Modal
    el.modal = document.getElementById('app-modal');
    el.modalPanel = document.getElementById('app-modal-panel');
    el.modalKicker = document.getElementById('app-modal-kicker');
    el.modalTitle = document.getElementById('app-modal-title');
    el.modalBody = document.getElementById('app-modal-body');
    el.modalClose = document.getElementById('app-modal-close');
  }

  function isAdminRole() {
    return state.user && (state.user.role === 'admin' || state.user.role === 'super_admin');
  }

  function isSuperAdmin() {
    return state.user && state.user.role === 'super_admin';
  }

  function showLoginAlert(msg) {
    if (!msg) {
      el.loginAlert.classList.add('hidden');
      el.loginAlert.textContent = '';
      return;
    }
    el.loginAlert.textContent = msg;
    el.loginAlert.classList.remove('hidden');
  }

  function toggleMobileSidebar(open) {
    if (open) {
      el.adminSidebar.classList.remove('-translate-x-full');
      el.adminSidebarBackdrop.classList.remove('hidden');
    } else {
      el.adminSidebar.classList.add('-translate-x-full');
      el.adminSidebarBackdrop.classList.add('hidden');
    }
  }

  function stopTimers() {
    if (clockTimer) clearInterval(clockTimer);
    if (liveTickTimer) clearInterval(liveTickTimer);
    if (refreshTimer) clearInterval(refreshTimer);
    if (versionPollTimer) clearInterval(versionPollTimer);
    clockTimer = liveTickTimer = refreshTimer = versionPollTimer = null;
  }

  function updateClock() {
    var txt = U.formatLiveClockWib(U.getNowMs());
    if (isAdminRole()) {
      if (el.adminLiveClock) el.adminLiveClock.textContent = txt;
    } else {
      if (el.viewerLiveClock) el.viewerLiveClock.textContent = txt;
      if (el.viewerLiveClockMobile) el.viewerLiveClockMobile.textContent = txt;
    }
  }

  function updateLastSyncLabel() {
    if (!state.lastSyncIso) return;
    var p = U.getWibParts(Date.parse(state.lastSyncIso));
    var viewerText = 'Diperbarui ' + p.timeStr + ' WIB';
    var adminText = 'Sinkronisasi ' + p.timeStr + ' WIB';
    if (el.viewerLastSync) el.viewerLastSync.textContent = viewerText;
    if (el.viewerLastSyncMobile) el.viewerLastSyncMobile.textContent = viewerText;
    if (el.adminLastSync) el.adminLastSync.textContent = adminText;
  }

  function startTimers() {
    stopTimers();
    updateClock();
    clockTimer = setInterval(updateClock, 1000);

    liveTickTimer = setInterval(function () {
      if (!state.user) return;
      if (isAdminRole()) {
        if (state.adminSection === 'places-view') renderAdminPlacesView(false);
        else if (state.adminSection === 'calendar-view') renderAdminCalendarView();
      } else {
        if (state.viewerTab === 'places') renderViewerPlaces(false);
        else renderViewerCalendar();
      }
    }, CFG.LIVE_TICK_MS);

    // Silent full refresh tiap 3 menit
    refreshTimer = setInterval(function () {
      if (document.visibilityState === 'visible' && API.getSession() && !state.modalLocked) {
        loadBootstrapData(true);
      }
    }, CFG.AUTO_REFRESH_MS);

    // Cek ringan versi data tiap 10 detik: jika admin lain melakukan CRUD, semua user ikut auto-refresh
    versionPollTimer = setInterval(function () {
      if (
        document.visibilityState === 'visible' &&
        API.getSession() &&
        !state.modalLocked &&
        el.modal.classList.contains('hidden')
      ) {
        checkScheduleVersion();
      }
    }, CFG.VERSION_POLL_MS || 10000);
  }

  async function checkScheduleVersion() {
    if (!versionEndpointSupported || versionPollInFlight || !API.getSession()) return;
    versionPollInFlight = true;
    try {
      var res = await API.apiCall('schedule.version', {}, { suppressAuthLogout: false });
      var serverVer = res && res.data_version ? String(res.data_version) : '';
      if (serverVer && state.dataVersion && serverVer !== state.dataVersion) {
        state.dataVersion = serverVer;
        await loadBootstrapData(true);
        if (isAdminRole() && state.adminSection === 'agenda' && state.agendaMonth !== state.month) {
          await loadAgendaMonth(state.agendaMonth);
        }
      } else if (serverVer && !state.dataVersion) {
        state.dataVersion = serverVer;
      }
    } catch (err) {
      // Jika GAS belum di-deploy versi baru (NOT_FOUND), hentikan polling versi tanpa spam error
      if (err && err.code === 'NOT_FOUND') {
        versionEndpointSupported = false;
      }
    } finally {
      versionPollInFlight = false;
    }
  }

  function openModal(kicker, title, bodyHtml, options) {
    var opts = options || {};
    state.modalLocked = Boolean(opts.locked);
    el.modalPanel.style.maxWidth = opts.maxWidth || (isAdminRole() ? '42rem' : '32rem');
    el.modalKicker.textContent = kicker || '';
    el.modalTitle.textContent = title || '';
    el.modalBody.innerHTML = bodyHtml;
    el.modalClose.classList.toggle('hidden', state.modalLocked);
    el.modal.classList.remove('hidden');
    ANIM.animateModalIn(el.modalPanel);
  }

  function closeModal(force) {
    if (state.modalLocked && !force) return;
    state.modalLocked = false;
    el.modal.classList.add('hidden');
    el.modalClose.classList.remove('hidden');
  }

  function syncAgendaBackdrop() {
    if (el.viewerMain) {
      el.viewerMain.classList.toggle(
        'mn-agenda-backdrop',
        Boolean(state.user && !isAdminRole() && state.viewerTab === 'places')
      );
    }
    if (el.adminMain) {
      el.adminMain.classList.toggle(
        'mn-agenda-backdrop',
        Boolean(state.user && isAdminRole() && state.adminSection === 'places-view')
      );
    }
  }

  function showLoginScreen(message) {
    stopTimers();
    closeModal(true);
    state.user = null;
    syncAgendaBackdrop();
    el.viewerApp.classList.add('hidden');
    el.adminApp.classList.add('hidden');
    el.loginView.classList.remove('hidden');
    el.configWarning.classList.toggle('hidden', API.isConfigured());
    showLoginAlert(message || '');
  }

  function showAuthenticatedShell(user) {
    state.user = user;
    el.loginView.classList.add('hidden');

    if (user.role === 'admin' || user.role === 'super_admin') {
      el.viewerApp.classList.add('hidden');
      el.adminApp.classList.remove('hidden');
      el.adminUserName.textContent = user.nama_lengkap || user.username;
      el.adminUserRole.textContent = user.role === 'super_admin' ? 'Super Admin' : 'Admin';
      for (var i = 0; i < el.superOnlyNodes.length; i++) {
        el.superOnlyNodes[i].classList.toggle('hidden', user.role !== 'super_admin');
      }
      if (user.role !== 'super_admin' && (state.adminSection === 'users' || state.adminSection === 'audit')) {
        state.adminSection = 'places-view';
      }
      Object.keys(el.sections).forEach(function (k) {
        el.sections[k].classList.toggle('hidden', k !== state.adminSection);
      });
      for (var nb = 0; nb < el.adminNavButtons.length; nb++) {
        var nBtn = el.adminNavButtons[nb];
        nBtn.classList.toggle('is-active', nBtn.getAttribute('data-admin-section') === state.adminSection);
      }
      syncAgendaBackdrop();
      startTimers();
      loadBootstrapData(false).then(function () {
        if (state.user && state.user.role === 'admin' && state.user.must_change_password) {
          openForceChangePasswordModal();
        }
      });
    } else {
      el.adminApp.classList.add('hidden');
      el.viewerApp.classList.remove('hidden');
      el.viewerUserName.textContent = user.nama_lengkap || user.username;
      syncAgendaBackdrop();
      startTimers();
      loadBootstrapData(false);
    }
  }

  function setLoading(isLoading) {
    if (isAdminRole()) {
      el.adminLoading.classList.toggle('hidden', !isLoading);
      Object.keys(el.sections).forEach(function (k) {
        el.sections[k].classList.toggle('hidden', isLoading || k !== state.adminSection);
      });
    } else {
      el.viewerLoading.classList.toggle('hidden', !isLoading);
      el.viewerTabPlaces.classList.toggle('hidden', isLoading || state.viewerTab !== 'places');
      el.viewerTabCalendar.classList.toggle('hidden', isLoading || state.viewerTab !== 'calendar');
    }
  }

  async function loadBootstrapData(silent) {
    if (!silent) setLoading(true);
    try {
      var data = await API.apiCall('schedule.bootstrap', { month: state.month });
      if (data.data_version) {
        state.dataVersion = String(data.data_version);
      }
      state.places = data.places || [];
      state.calendarEvents = data.calendar_events || [];
      state.activeUpcomingEvents = data.active_upcoming_events || [];
      if (state.agendaMonth === state.month) {
        state.agendaEvents = state.calendarEvents.slice();
      }
      state.lastSyncIso = new Date(U.getNowMs()).toISOString();
      updateLastSyncLabel();

      if (!silent) setLoading(false);
      if (isAdminRole()) {
        renderAdminCurrentSection(!silent);
      } else {
        renderViewerPlaces(!silent && state.viewerTab === 'places');
        renderViewerCalendar();
      }
    } catch (err) {
      if (!silent) setLoading(false);
      if (err.code !== 'UNAUTHORIZED' && err.code !== 'SESSION_EXPIRED') {
        U.showToast(err.message || 'Gagal memuat jadwal.', 'error');
      }
    }
  }

  async function loadCalendarMonth(newMonth) {
    state.month = newMonth;
    try {
      var data = await API.apiCall('events.list', { month: newMonth });
      state.calendarEvents = data.events || [];
      if (state.agendaMonth === newMonth) state.agendaEvents = state.calendarEvents.slice();
      if (isAdminRole()) renderAdminCalendarView();
      else renderViewerCalendar();
    } catch (err) {
      if (err.code !== 'UNAUTHORIZED' && err.code !== 'SESSION_EXPIRED') {
        U.showToast(err.message || 'Gagal memuat kalender bulan tersebut.', 'error');
      }
    }
  }

  async function loadAgendaMonth(newMonth) {
    state.agendaMonth = newMonth;
    try {
      var data = await API.apiCall('events.list', { month: newMonth });
      state.agendaEvents = data.events || [];
      if (state.adminSection === 'agenda') renderAgendaSection();
    } catch (err) {
      if (err.code !== 'UNAUTHORIZED' && err.code !== 'SESSION_EXPIRED') {
        U.showToast(err.message || 'Gagal memuat daftar agenda.', 'error');
      }
    }
  }

  /* ===================== LAZY LOAD PDF LIBRARIES ======================= */
  function loadScriptOnce(src) {
    return new Promise(function (resolve, reject) {
      var existing = document.querySelector('script[src="' + src + '"]');
      if (existing) {
        if (existing.dataset.loaded === '1') {
          resolve();
          return;
        }
        existing.addEventListener('load', resolve);
        existing.addEventListener('error', function () { reject(new Error('Gagal memuat skrip: ' + src)); });
        return;
      }
      var s = document.createElement('script');
      s.src = src;
      s.async = false;
      s.addEventListener('load', function () {
        s.dataset.loaded = '1';
        resolve();
      });
      s.addEventListener('error', function () {
        reject(new Error('Gagal memuat pustaka PDF. Periksa koneksi internet.'));
      });
      document.head.appendChild(s);
    });
  }

  function ensurePdfLibrariesLoaded() {
    if (window.MN_PDF && window.jspdf && window.jspdf.jsPDF) {
      return Promise.resolve();
    }
    if (!pdfLibsPromise) {
      pdfLibsPromise = loadScriptOnce('https://cdn.jsdelivr.net/npm/jspdf@2.5.2/dist/jspdf.umd.min.js')
        .then(function () {
          return loadScriptOnce('https://cdn.jsdelivr.net/npm/jspdf-autotable@3.8.4/dist/jspdf.plugin.autotable.min.js');
        })
        .then(function () {
          return loadScriptOnce('./assets/js/pdf-export.js');
        })
        .catch(function (err) {
          pdfLibsPromise = null;
          throw err;
        });
    }
    return pdfLibsPromise;
  }

  /* ======================== SHARED HELPERS ============================= */
  function buildStatusBadge(status) {
    if (status.state === 'sedang_berlangsung') {
      return '<span class="mn-badge-live"><span class="mn-live-dot"></span>Sedang Berlangsung · ' + U.escapeHtml(status.countdownText) + '</span>';
    }
    if (status.state === 'segera_dimulai') {
      return '<span class="mn-badge-soon">Segera Dimulai · ' + U.escapeHtml(status.countdownText) + '</span>';
    }
    if (status.state === 'selesai') {
      return '<span class="mn-badge-done">Selesai</span>';
    }
    return '';
  }

  function detailRow(label, valueHtml) {
    return (
      '<div class="flex items-start justify-between gap-3 border-t first:border-t-0 border-[#EAE5D8] pt-2.5 first:pt-0">' +
        '<span class="text-[#5C6B63] flex-shrink-0">' + U.escapeHtml(label) + '</span>' +
        '<span class="font-semibold text-[#1E2924] text-right">' + valueHtml + '</span>' +
      '</div>'
    );
  }

  /* ========================= VIEW ONLY SHELL =========================== */
  function renderViewerPlaces(animate) {
    var sec = el.viewerTabPlaces;
    sec.innerHTML =
      '<div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6">' +
        '<div>' +
          '<p class="text-[0.68rem] uppercase tracking-[0.22em] font-semibold text-[#E6D39A]">Pura Mangkunegaran</p>' +
          '<h2 class="font-serif-mn text-3xl sm:text-4xl font-bold text-white leading-tight mt-0.5 drop-shadow-md">Agenda Mangkunegaran</h2>' +
        '</div>' +
      '</div>' +
      '<div id="vp-grid-container"></div>';

    window.MN_VIEW_PLACES.render(sec.querySelector('#vp-grid-container'), {
      places: state.places,
      events: state.activeUpcomingEvents,
      nowMs: U.getNowMs(),
      animate: animate,
      onEventClick: openViewerEventDetailModal
    });
  }

  function renderViewerCalendar() {
    window.MN_VIEW_CALENDAR.render(el.viewerTabCalendar, {
      month: state.month,
      places: state.places,
      events: state.calendarEvents,
      selectedPlaceId: state.calPlaceFilter,
      nowMs: U.getNowMs(),
      onMonthChange: loadCalendarMonth,
      onPlaceFilterChange: function (placeId) {
        state.calPlaceFilter = placeId;
        renderViewerCalendar();
      },
      onDateClick: openViewerDateEventsModal,
      onEventClick: openViewerEventDetailModal
    });
  }

  function switchViewerTab(tabName) {
    state.viewerTab = tabName;
    syncAgendaBackdrop();
    for (var i = 0; i < el.viewerTabButtons.length; i++) {
      var btn = el.viewerTabButtons[i];
      btn.classList.toggle('is-active', btn.getAttribute('data-viewer-tab') === tabName);
    }
    if (tabName === 'places') {
      el.viewerTabCalendar.classList.add('hidden');
      el.viewerTabPlaces.classList.remove('hidden');
      renderViewerPlaces(false);
      ANIM.animateTabPanel(el.viewerTabPlaces);
    } else {
      el.viewerTabPlaces.classList.add('hidden');
      el.viewerTabCalendar.classList.remove('hidden');
      renderViewerCalendar();
      ANIM.animateTabPanel(el.viewerTabCalendar);
    }
  }

  function openViewerEventDetailModal(ev) {
    var status = U.getEventLiveStatus(ev, U.getNowMs());
    var color = U.sanitizeHexColor(ev.warna, '#0F4C3A');
    var pesertaBadge = ev.jenis_peserta === 'Undangan'
      ? '<span class="mn-badge-undangan">Undangan</span>'
      : '<span class="mn-badge-umum">Umum</span>';

    var body =
      '<div class="space-y-4">' +
        (status.state !== 'terjadwal' ? '<div>' + buildStatusBadge(status) + '</div>' : '') +
        '<div class="rounded-xl bg-[#FAF7F0] border border-[#E5E0D3] p-4 space-y-2.5 text-sm">' +
          detailRow('Tempat Acara', '<span class="inline-flex items-center gap-2"><span class="w-2.5 h-2.5 rounded-full" style="background-color:' + color + ';"></span>' + U.escapeHtml(ev.nama_tempat) + '</span>') +
          detailRow('Tanggal', U.escapeHtml(U.formatRentangTanggal(ev.tanggal_mulai, ev.tanggal_selesai, true))) +
          detailRow('Waktu', '<span class="text-[#0F4C3A] tabular-nums">' + U.escapeHtml(U.formatJamAcara(ev)) + '</span>') +
          detailRow('Peserta Acara', pesertaBadge) +
        '</div>' +
        '<div class="flex justify-end">' +
          '<button type="button" class="mn-btn-secondary" data-modal-done>Tutup</button>' +
        '</div>' +
      '</div>';

    openModal('Detail Jadwal Acara', ev.nama_acara, body, { maxWidth: '32rem' });
    el.modalBody.querySelector('[data-modal-done]').addEventListener('click', function () { closeModal(); });
  }

  function openViewerDateEventsModal(dateStr, events) {
    var title = U.formatTanggalId(dateStr, true);
    if (!events || events.length === 0) {
      openModal(
        'Jadwal Tanggal',
        title,
        '<div class="py-6 text-center text-sm text-[#5C6B63]">Tidak ada acara terjadwal pada tanggal ini.</div>' +
        '<div class="flex justify-end"><button type="button" class="mn-btn-secondary" data-modal-done>Tutup</button></div>',
        { maxWidth: '32rem' }
      );
      el.modalBody.querySelector('[data-modal-done]').addEventListener('click', function () { closeModal(); });
      return;
    }

    var nowMs = U.getNowMs();
    var html = '<div class="space-y-2.5">';
    for (var i = 0; i < events.length; i++) {
      var ev = events[i];
      var st = U.getEventLiveStatus(ev, nowMs);
      var color = U.sanitizeHexColor(ev.warna, '#0F4C3A');
      var pesertaBadge = ev.jenis_peserta === 'Undangan'
        ? '<span class="mn-badge-undangan">Undangan</span>'
        : '<span class="mn-badge-umum">Umum</span>';
      html +=
        '<button type="button" class="w-full text-left rounded-xl border border-[#E5E0D3] p-3 hover:bg-[#FAF7F0] transition" style="border-left: 4px solid ' + color + ';" data-date-ev-idx="' + i + '">' +
          '<div class="flex items-start justify-between gap-2">' +
            '<div class="font-semibold text-sm text-[#1E2924]">' + U.escapeHtml(ev.nama_acara) + '</div>' +
            pesertaBadge +
          '</div>' +
          '<div class="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#5C6B63]">' +
            '<span>' + U.escapeHtml(ev.nama_tempat) + '</span>' +
            '<span>·</span>' +
            '<span class="font-semibold text-[#0F4C3A] tabular-nums">' + U.escapeHtml(U.formatJamAcara(ev)) + '</span>' +
            (st.state !== 'terjadwal' ? buildStatusBadge(st) : '') +
          '</div>' +
        '</button>';
    }
    html += '</div><div class="flex justify-end mt-4"><button type="button" class="mn-btn-secondary" data-modal-done>Tutup</button></div>';

    openModal('Jadwal Tanggal (' + events.length + ' Acara)', title, html, { maxWidth: '32rem' });
    var evBtns = el.modalBody.querySelectorAll('[data-date-ev-idx]');
    for (var b = 0; b < evBtns.length; b++) {
      evBtns[b].addEventListener('click', function () {
        var idx = Number(this.getAttribute('data-date-ev-idx'));
        if (events[idx]) openViewerEventDetailModal(events[idx]);
      });
    }
    el.modalBody.querySelector('[data-modal-done]').addEventListener('click', function () { closeModal(); });
  }

  /* ========================= ADMIN DASHBOARD =========================== */
  function switchAdminSection(section) {
    if (!isAdminRole()) return;
    if ((section === 'users' || section === 'audit') && !isSuperAdmin()) return;
    state.adminSection = section;
    syncAgendaBackdrop();
    toggleMobileSidebar(false);

    for (var i = 0; i < el.adminNavButtons.length; i++) {
      var btn = el.adminNavButtons[i];
      btn.classList.toggle('is-active', btn.getAttribute('data-admin-section') === section);
    }

    Object.keys(el.sections).forEach(function (k) {
      el.sections[k].classList.toggle('hidden', k !== section);
    });

    renderAdminCurrentSection(true);
    ANIM.animateTabPanel(el.sections[section]);

    if (section === 'agenda' && state.agendaMonth !== state.month) {
      loadAgendaMonth(state.agendaMonth);
    } else if (section === 'users' && isSuperAdmin()) {
      loadUsers();
    } else if (section === 'audit' && isSuperAdmin()) {
      loadAuditAndSessions();
    }
  }

  function renderAdminCurrentSection(animate) {
    switch (state.adminSection) {
      case 'places-view':
        renderAdminPlacesView(animate);
        break;
      case 'calendar-view':
        renderAdminCalendarView();
        break;
      case 'agenda':
        renderAgendaSection();
        break;
      case 'places-manage':
        renderPlacesManageSection();
        break;
      case 'pdf':
        renderPdfSection();
        break;
      case 'account':
        renderAccountSection();
        break;
      case 'users':
        renderUsersSection();
        break;
      case 'audit':
        renderAuditSection();
        break;
    }
  }

  function renderAdminPlacesView(animate) {
    var sec = el.sections['places-view'];
    sec.innerHTML =
      '<div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6">' +
        '<div>' +
          '<p class="text-[0.68rem] uppercase tracking-[0.22em] font-semibold text-[#E6D39A]">Pura Mangkunegaran</p>' +
          '<h2 class="font-serif-mn text-3xl sm:text-4xl font-bold text-white leading-tight mt-0.5 drop-shadow-md">Agenda Mangkunegaran</h2>' +
        '</div>' +
        '<button type="button" class="mn-btn-gold self-start sm:self-auto shadow-md" id="pv-add-event-btn">+ Tambah Acara</button>' +
      '</div>' +
      '<div id="pv-grid-container"></div>';

    sec.querySelector('#pv-add-event-btn').addEventListener('click', function () {
      openEventFormModal(null);
    });

    window.MN_VIEW_PLACES.render(sec.querySelector('#pv-grid-container'), {
      places: state.places,
      events: state.activeUpcomingEvents,
      nowMs: U.getNowMs(),
      animate: animate,
      onEventClick: openAdminEventDetailModal
    });
  }

  function renderAdminCalendarView() {
    var sec = el.sections['calendar-view'];
    sec.innerHTML =
      '<div class="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-5">' +
        '<div>' +
          '<h2 class="font-serif-mn text-3xl font-bold text-[#0F4C3A]">Kalender Bulanan</h2>' +
          '<p class="text-sm text-[#5C6B63] mt-0.5">Seluruh arsip acara bulanan tetap tersimpan di kalender.</p>' +
        '</div>' +
        '<button type="button" class="mn-btn-primary" id="cv-add-event-btn">+ Tambah Acara</button>' +
      '</div>' +
      '<div id="cv-cal-container"></div>';

    sec.querySelector('#cv-add-event-btn').addEventListener('click', function () {
      openEventFormModal(null);
    });

    window.MN_VIEW_CALENDAR.render(sec.querySelector('#cv-cal-container'), {
      month: state.month,
      places: state.places,
      events: state.calendarEvents,
      selectedPlaceId: state.calPlaceFilter,
      nowMs: U.getNowMs(),
      onMonthChange: loadCalendarMonth,
      onPlaceFilterChange: function (placeId) {
        state.calPlaceFilter = placeId;
        renderAdminCalendarView();
      },
      onDateClick: openAdminDateEventsModal,
      onEventClick: openAdminEventDetailModal
    });
  }

  function openAdminEventDetailModal(ev) {
    var status = U.getEventLiveStatus(ev, U.getNowMs());
    var color = U.sanitizeHexColor(ev.warna, '#0F4C3A');
    var pesertaText = ev.jenis_peserta === 'Undangan'
      ? '<span class="mn-badge-undangan">Undangan · ' + U.escapeHtml(ev.jumlah_peserta || '-') + ' orang</span>'
      : '<span class="mn-badge-umum">Umum</span>';

    var body =
      '<div class="space-y-4">' +
        (status.state !== 'terjadwal' ? '<div>' + buildStatusBadge(status) + '</div>' : '') +
        '<div class="rounded-xl bg-[#FAF7F0] border border-[#E5E0D3] p-4 space-y-2.5 text-sm">' +
          detailRow('Tempat Acara', '<span class="inline-flex items-center gap-2"><span class="w-2.5 h-2.5 rounded-full" style="background-color:' + color + ';"></span>' + U.escapeHtml(ev.nama_tempat) + '</span>') +
          detailRow('Tanggal', U.escapeHtml(U.formatRentangTanggal(ev.tanggal_mulai, ev.tanggal_selesai, true))) +
          detailRow('Waktu', '<span class="text-[#0F4C3A] tabular-nums">' + U.escapeHtml(U.formatJamAcara(ev)) + '</span>') +
          detailRow('Peserta Acara', pesertaText) +
          detailRow('Penanggung Jawab', U.escapeHtml(ev.penanggung_jawab || '-')) +
          detailRow('Kontak / CP', '<span class="tabular-nums">' + U.escapeHtml(ev.cp || '-') + '</span>') +
          detailRow('Diinput oleh', '<span class="text-xs text-[#5C6B63]">' + U.escapeHtml(ev.created_by || '-') + '</span>') +
        '</div>' +
        '<div class="flex flex-wrap items-center justify-between gap-2 pt-1">' +
          '<button type="button" class="mn-btn-danger" id="ev-det-del">Hapus Acara</button>' +
          '<div class="flex gap-2">' +
            '<button type="button" class="mn-btn-secondary" id="ev-det-close">Tutup</button>' +
            '<button type="button" class="mn-btn-primary" id="ev-det-edit">Edit Acara</button>' +
          '</div>' +
        '</div>' +
      '</div>';

    openModal('Detail Agenda MN', ev.nama_acara, body);
    el.modalBody.querySelector('#ev-det-close').addEventListener('click', function () { closeModal(); });
    el.modalBody.querySelector('#ev-det-edit').addEventListener('click', function () { openEventFormModal(ev); });
    el.modalBody.querySelector('#ev-det-del').addEventListener('click', function () { confirmDeleteEvent(ev); });
  }

  function openAdminDateEventsModal(dateStr, events) {
    var title = U.formatTanggalId(dateStr, true);
    var html = '';
    if (!events || events.length === 0) {
      html += '<div class="py-6 text-center text-sm text-[#5C6B63]">Belum ada acara pada tanggal ini.</div>';
    } else {
      var nowMs = U.getNowMs();
      html += '<div class="space-y-2.5">';
      for (var i = 0; i < events.length; i++) {
        var ev = events[i];
        var st = U.getEventLiveStatus(ev, nowMs);
        var color = U.sanitizeHexColor(ev.warna, '#0F4C3A');
        html +=
          '<button type="button" class="w-full text-left rounded-xl border border-[#E5E0D3] p-3 hover:bg-[#FAF7F0] transition" style="border-left: 4px solid ' + color + ';" data-adm-date-idx="' + i + '">' +
            '<div class="flex items-start justify-between gap-2">' +
              '<div class="font-semibold text-sm text-[#1E2924]">' + U.escapeHtml(ev.nama_acara) + '</div>' +
              (ev.jenis_peserta === 'Undangan'
                ? '<span class="mn-badge-undangan">Undangan (' + U.escapeHtml(ev.jumlah_peserta || '-') + ')</span>'
                : '<span class="mn-badge-umum">Umum</span>') +
            '</div>' +
            '<div class="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#5C6B63]">' +
              '<span>' + U.escapeHtml(ev.nama_tempat) + '</span>' +
              '<span>·</span>' +
              '<span class="font-semibold text-[#0F4C3A] tabular-nums">' + U.escapeHtml(U.formatJamAcara(ev)) + '</span>' +
              '<span>·</span>' +
              '<span>PJ: ' + U.escapeHtml(ev.penanggung_jawab || '-') + '</span>' +
              (st.state !== 'terjadwal' ? buildStatusBadge(st) : '') +
            '</div>' +
          '</button>';
      }
      html += '</div>';
    }
    html +=
      '<div class="flex items-center justify-between gap-2 mt-5">' +
        '<button type="button" class="mn-btn-primary" id="date-add-btn">+ Tambah di Tanggal Ini</button>' +
        '<button type="button" class="mn-btn-secondary" id="date-close-btn">Tutup</button>' +
      '</div>';

    openModal('Agenda Tanggal (' + (events ? events.length : 0) + ' Acara)', title, html);
    el.modalBody.querySelector('#date-close-btn').addEventListener('click', function () { closeModal(); });
    el.modalBody.querySelector('#date-add-btn').addEventListener('click', function () {
      openEventFormModal({ tanggal_mulai: dateStr, tanggal_selesai: dateStr, is_full_day: false, jenis_peserta: 'Umum' });
    });
    var btns = el.modalBody.querySelectorAll('[data-adm-date-idx]');
    for (var b = 0; b < btns.length; b++) {
      btns[b].addEventListener('click', function () {
        var idx = Number(this.getAttribute('data-adm-date-idx'));
        if (events[idx]) openAdminEventDetailModal(events[idx]);
      });
    }
  }

  function renderAgendaSection() {
    var sec = el.sections.agenda;
    var placeOptions = '<option value="">Semua Tempat</option>';
    for (var i = 0; i < state.places.length; i++) {
      var p = state.places[i];
      placeOptions +=
        '<option value="' + U.escapeHtml(p.id_tempat) + '"' + (state.agendaPlaceFilter === p.id_tempat ? ' selected' : '') + '>' +
        U.escapeHtml(p.nama_tempat + (p.status !== 'aktif' ? ' (Nonaktif)' : '')) +
        '</option>';
    }

    var filtered = state.agendaEvents.filter(function (ev) {
      if (state.agendaPlaceFilter && ev.id_tempat !== state.agendaPlaceFilter) return false;
      if (state.agendaSearch) {
        var q = state.agendaSearch.toLowerCase();
        var hay = (ev.nama_acara + ' ' + ev.nama_tempat + ' ' + (ev.penanggung_jawab || '') + ' ' + (ev.cp || '')).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });

    var rowsHtml = '';
    if (filtered.length === 0) {
      rowsHtml = '<tr><td colspan="6" class="text-center py-8 text-[#5C6B63]">Belum ada agenda yang cocok pada bulan ' + U.escapeHtml(U.formatMonthLabel(state.agendaMonth)) + '.</td></tr>';
    } else {
      var nowMs = U.getNowMs();
      for (var r = 0; r < filtered.length; r++) {
        var ev = filtered[r];
        var st = U.getEventLiveStatus(ev, nowMs);
        var color = U.sanitizeHexColor(ev.warna, '#0F4C3A');
        var pesertaCell = ev.jenis_peserta === 'Undangan'
          ? '<span class="mn-badge-undangan">Undangan</span><div class="text-[0.72rem] text-[#5C6B63] mt-0.5 tabular-nums">' + U.escapeHtml(ev.jumlah_peserta || '-') + ' org</div>'
          : '<span class="mn-badge-umum">Umum</span>';
        rowsHtml +=
          '<tr>' +
            '<td class="whitespace-nowrap tabular-nums">' +
              '<div class="font-semibold text-[#1E2924]">' + U.escapeHtml(U.formatRentangTanggal(ev.tanggal_mulai, ev.tanggal_selesai, false)) + '</div>' +
              '<div class="text-xs text-[#0F4C3A] font-semibold mt-0.5">' + U.escapeHtml(U.formatJamAcara(ev)) + '</div>' +
            '</td>' +
            '<td>' +
              '<span class="inline-flex items-center gap-1.5 font-semibold text-[#1E2924]">' +
                '<span class="w-2.5 h-2.5 rounded-full flex-shrink-0" style="background-color:' + color + ';"></span>' +
                U.escapeHtml(ev.nama_tempat) +
              '</span>' +
            '</td>' +
            '<td>' +
              '<div class="font-semibold text-[#1E2924]">' + U.escapeHtml(ev.nama_acara) + '</div>' +
              (st.state !== 'terjadwal' ? '<div class="mt-1">' + buildStatusBadge(st) + '</div>' : '') +
            '</td>' +
            '<td>' + pesertaCell + '</td>' +
            '<td class="text-xs">' +
              '<div class="font-semibold text-[#1E2924]">' + U.escapeHtml(ev.penanggung_jawab || '-') + '</div>' +
              '<div class="text-[#5C6B63] tabular-nums mt-0.5">' + U.escapeHtml(ev.cp || '-') + '</div>' +
            '</td>' +
            '<td class="whitespace-nowrap text-right">' +
              '<div class="inline-flex gap-1.5">' +
                '<button type="button" class="mn-btn-secondary !px-2.5 !py-1 text-xs" data-ag-edit="' + U.escapeHtml(ev.id_acara) + '">Edit</button>' +
                '<button type="button" class="mn-btn-danger !px-2.5 !py-1 text-xs" data-ag-del="' + U.escapeHtml(ev.id_acara) + '">Hapus</button>' +
              '</div>' +
            '</td>' +
          '</tr>';
      }
    }

    sec.innerHTML =
      '<div class="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-5">' +
        '<div>' +
          '<h2 class="font-serif-mn text-3xl font-bold text-[#0F4C3A]">Daftar Agenda Mangkunegaran</h2>' +
          '<p class="text-sm text-[#5C6B63] mt-0.5">Kelola Jadwal Mangkunegaran</p>' +
        '</div>' +
        '<button type="button" class="mn-btn-primary" id="ag-add-btn">+ Tambah Acara</button>' +
      '</div>' +
      '<div class="mn-card p-4 mb-4">' +
        '<div class="grid grid-cols-1 sm:grid-cols-3 gap-3">' +
          '<div>' +
            '<label class="block text-xs font-semibold text-[#5C6B63] mb-1">Bulan</label>' +
            '<input type="month" class="mn-input" id="ag-month-input" value="' + U.escapeHtml(state.agendaMonth) + '">' +
          '</div>' +
          '<div>' +
            '<label class="block text-xs font-semibold text-[#5C6B63] mb-1">Filter Tempat</label>' +
            '<select class="mn-select" id="ag-place-filter">' + placeOptions + '</select>' +
          '</div>' +
          '<div>' +
            '<label class="block text-xs font-semibold text-[#5C6B63] mb-1">Cari Acara / PJ</label>' +
            '<input type="search" class="mn-input" id="ag-search-input" placeholder="Ketik kata kunci..." value="' + U.escapeHtml(state.agendaSearch) + '">' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="mn-card overflow-hidden">' +
        '<div class="mn-table-wrap">' +
          '<table class="mn-table">' +
            '<thead><tr>' +
              '<th>Tanggal &amp; Jam</th>' +
              '<th>Tempat</th>' +
              '<th>Nama Acara</th>' +
              '<th>Peserta</th>' +
              '<th>PJ &amp; CP</th>' +
              '<th class="text-right">Aksi</th>' +
            '</tr></thead>' +
            '<tbody>' + rowsHtml + '</tbody>' +
          '</table>' +
        '</div>' +
      '</div>';

    sec.querySelector('#ag-add-btn').addEventListener('click', function () { openEventFormModal(null); });
    sec.querySelector('#ag-month-input').addEventListener('change', function () {
      if (this.value) loadAgendaMonth(this.value);
    });
    sec.querySelector('#ag-place-filter').addEventListener('change', function () {
      state.agendaPlaceFilter = this.value;
      renderAgendaSection();
    });
    var searchTimer = null;
    sec.querySelector('#ag-search-input').addEventListener('input', function () {
      var val = this.value;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(function () {
        state.agendaSearch = val;
        renderAgendaSection();
      }, 220);
    });

    var evMap = {};
    for (var m = 0; m < filtered.length; m++) evMap[filtered[m].id_acara] = filtered[m];

    var editBtns = sec.querySelectorAll('[data-ag-edit]');
    for (var eb = 0; eb < editBtns.length; eb++) {
      editBtns[eb].addEventListener('click', function () {
        var evObj = evMap[this.getAttribute('data-ag-edit')];
        if (evObj) openEventFormModal(evObj);
      });
    }
    var delBtns = sec.querySelectorAll('[data-ag-del]');
    for (var db = 0; db < delBtns.length; db++) {
      delBtns[db].addEventListener('click', function () {
        var evObj = evMap[this.getAttribute('data-ag-del')];
        if (evObj) confirmDeleteEvent(evObj);
      });
    }
  }

  function openEventFormModal(evOrPrefill) {
    var isEdit = Boolean(evOrPrefill && evOrPrefill.id_acara);
    var ev = evOrPrefill || {};

    var placeOptions = '<option value="">— Pilih Tempat Acara —</option>';
    for (var i = 0; i < state.places.length; i++) {
      var p = state.places[i];
      var isCurrent = ev.id_tempat && ev.id_tempat === p.id_tempat;
      if (p.status !== 'aktif' && !isCurrent) continue;
      placeOptions +=
        '<option value="' + U.escapeHtml(p.id_tempat) + '"' + (isCurrent ? ' selected' : '') + '>' +
        U.escapeHtml(p.nama_tempat + (p.status !== 'aktif' ? ' (Nonaktif)' : '')) +
        '</option>';
    }

    var tglMulai = ev.tanggal_mulai || U.getTodayDateWib();
    var tglSelesai = ev.tanggal_selesai && ev.tanggal_selesai !== tglMulai ? ev.tanggal_selesai : '';
    var jenis = ev.jenis_peserta === 'Undangan' ? 'Undangan' : 'Umum';

    var body =
      '<form id="ev-form" class="space-y-4">' +
        '<div id="ev-conflict-banner" class="hidden rounded-xl border border-red-300 bg-[#FEF3F2] px-3.5 py-2.5 text-xs font-semibold text-[#B42318]"></div>' +
        '<div>' +
          '<label class="block text-xs font-semibold text-[#36453E] mb-1">Tempat Acara *</label>' +
          '<select id="ev-f-place" class="mn-select" required>' + placeOptions + '</select>' +
          '<p class="text-[0.72rem] text-[#5C6B63] mt-1">Daftar diambil dari menu Pengaturan Tempat (status aktif).</p>' +
        '</div>' +
        '<div>' +
          '<label class="block text-xs font-semibold text-[#36453E] mb-1">Nama Acara *</label>' +
          '<input id="ev-f-name" type="text" class="mn-input" maxlength="160" required placeholder="Contoh: Kirab Budaya / Rapat Koordinasi" value="' + U.escapeHtml(ev.nama_acara || '') + '">' +
        '</div>' +
        '<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">' +
          '<div>' +
            '<label class="block text-xs font-semibold text-[#36453E] mb-1">Tanggal Mulai *</label>' +
            '<input id="ev-f-start-date" type="date" class="mn-input tabular-nums" required value="' + U.escapeHtml(tglMulai) + '">' +
          '</div>' +
          '<div>' +
            '<label class="block text-xs font-semibold text-[#36453E] mb-1">Tanggal Selesai <span class="font-normal text-[#5C6B63]">(opsional, multi-hari)</span></label>' +
            '<input id="ev-f-end-date" type="date" class="mn-input tabular-nums" value="' + U.escapeHtml(tglSelesai) + '">' +
          '</div>' +
        '</div>' +
        '<div class="rounded-xl bg-[#FAF7F0] border border-[#E5E0D3] p-3.5 space-y-2.5">' +
          '<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">' +
            '<div>' +
              '<label class="block text-xs font-semibold text-[#36453E] mb-1">Jam Mulai (WIB)</label>' +
              '<input id="ev-f-start-time" type="time" class="mn-input tabular-nums" value="' + U.escapeHtml(ev.is_full_day ? '' : (ev.jam_mulai || '')) + '">' +
            '</div>' +
            '<div>' +
              '<label class="block text-xs font-semibold text-[#36453E] mb-1">Jam Selesai (WIB)</label>' +
              '<input id="ev-f-end-time" type="time" class="mn-input tabular-nums" value="' + U.escapeHtml(ev.is_full_day ? '' : (ev.jam_selesai || '')) + '">' +
            '</div>' +
          '</div>' +
          '<p class="text-[0.72rem] text-[#5C6B63]">Kosongkan kedua kolom jam jika acara berlangsung <strong>Sehari Penuh</strong>.</p>' +
        '</div>' +
        '<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">' +
          '<div>' +
            '<label class="block text-xs font-semibold text-[#36453E] mb-1">Penanggung Jawab (PJ) *</label>' +
            '<input id="ev-f-pj" type="text" class="mn-input" maxlength="120" required placeholder="Nama penanggung jawab" value="' + U.escapeHtml(ev.penanggung_jawab || '') + '">' +
          '</div>' +
          '<div>' +
            '<label class="block text-xs font-semibold text-[#36453E] mb-1">Kontak / CP *</label>' +
            '<input id="ev-f-cp" type="tel" inputmode="numeric" class="mn-input tabular-nums" maxlength="14" pattern="^0[0-9]{5,13}$" title="Harus berupa angka diawali 0 (6–14 digit)" required placeholder="08xxxxxxxxxx" value="' + U.escapeHtml(ev.cp || '') + '">' +
          '</div>' +
        '</div>' +
        '<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">' +
          '<div>' +
            '<label class="block text-xs font-semibold text-[#36453E] mb-1">Peserta Acara *</label>' +
            '<select id="ev-f-peserta" class="mn-select">' +
              '<option value="Umum"' + (jenis === 'Umum' ? ' selected' : '') + '>Umum</option>' +
              '<option value="Undangan"' + (jenis === 'Undangan' ? ' selected' : '') + '>Undangan</option>' +
            '</select>' +
          '</div>' +
          '<div id="ev-f-jumlah-wrap" class="' + (jenis === 'Undangan' ? '' : 'hidden') + '">' +
            '<label class="block text-xs font-semibold text-[#36453E] mb-1">Jumlah Peserta Undangan *</label>' +
            '<input id="ev-f-jumlah" type="number" min="1" max="100000" step="1" class="mn-input tabular-nums" placeholder="Contoh: 150" value="' + U.escapeHtml(ev.jumlah_peserta || '') + '">' +
          '</div>' +
        '</div>' +
        '<div class="flex justify-end gap-2 pt-3 border-t border-[#EFECE2]">' +
          '<button type="button" class="mn-btn-secondary" id="ev-f-cancel">Batal</button>' +
          '<button type="submit" class="mn-btn-primary" id="ev-f-submit">' + (isEdit ? 'Simpan Perubahan' : 'Simpan Acara') + '</button>' +
        '</div>' +
      '</form>';

    openModal(isEdit ? 'Edit Agenda MN' : 'Input Agenda MN Baru', isEdit ? ev.nama_acara : 'Tambah Acara', body);

    var form = el.modalBody.querySelector('#ev-form');
    var placeInput = form.querySelector('#ev-f-place');
    var sDateInput = form.querySelector('#ev-f-start-date');
    var eDateInput = form.querySelector('#ev-f-end-date');
    var sTimeInput = form.querySelector('#ev-f-start-time');
    var eTimeInput = form.querySelector('#ev-f-end-time');
    var pesertaSelect = form.querySelector('#ev-f-peserta');
    var jumlahWrap = form.querySelector('#ev-f-jumlah-wrap');
    var jumlahInput = form.querySelector('#ev-f-jumlah');
    var conflictBanner = form.querySelector('#ev-conflict-banner');
    var submitBtn = form.querySelector('#ev-f-submit');

    function syncPesertaVisibility() {
      var isUndangan = pesertaSelect.value === 'Undangan';
      jumlahWrap.classList.toggle('hidden', !isUndangan);
      jumlahInput.required = isUndangan;
      if (!isUndangan) jumlahInput.value = '';
    }
    syncPesertaVisibility();
    pesertaSelect.addEventListener('change', syncPesertaVisibility);

    function updateClientConflictHint() {
      var poolMap = {};
      var combined = state.calendarEvents.concat(state.agendaEvents, state.activeUpcomingEvents);
      var pool = [];
      for (var ci = 0; ci < combined.length; ci++) {
        var item = combined[ci];
        if (!poolMap[item.id_acara]) {
          poolMap[item.id_acara] = true;
          pool.push(item);
        }
      }
      var conflict = U.checkClientConflict(pool, {
        id_tempat: placeInput.value,
        tanggal_mulai: sDateInput.value,
        tanggal_selesai: eDateInput.value || sDateInput.value,
        jam_mulai: sTimeInput.value,
        jam_selesai: eTimeInput.value
      }, isEdit ? ev.id_acara : null);

      if (conflict) {
        conflictBanner.textContent =
          'Peringatan bentrok dengan "' + conflict.nama_acara + '" (' +
          U.formatRentangTanggal(conflict.tanggal_mulai, conflict.tanggal_selesai, false) + ', ' +
          U.formatJamAcara(conflict) + ').';
        conflictBanner.classList.remove('hidden');
      } else {
        conflictBanner.classList.add('hidden');
        conflictBanner.textContent = '';
      }
    }

    [placeInput, sDateInput, eDateInput, sTimeInput, eTimeInput].forEach(function (inp) {
      inp.addEventListener('change', updateClientConflictHint);
    });
    updateClientConflictHint();

    var cpInput = form.querySelector('#ev-f-cp');
    cpInput.addEventListener('input', function () {
      this.value = this.value.replace(/\D/g, '').slice(0, 14);
    });

    form.querySelector('#ev-f-cancel').addEventListener('click', function () { closeModal(); });
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      var sTime = sTimeInput.value;
      var eTime = eTimeInput.value;
      if ((sTime && !eTime) || (!sTime && eTime)) {
        U.showToast('Isi jam mulai dan jam selesai keduanya, atau kosongkan keduanya untuk Sehari Penuh.', 'error');
        return;
      }

      var cpVal = cpInput.value.trim();
      if (!/^0\d{5,13}$/.test(cpVal)) {
        U.showToast('Kontak / CP harus berupa angka dengan awalan 0 dan maksimal 14 digit.', 'error');
        cpInput.focus();
        return;
      }

      var payload = {
        id_tempat: placeInput.value,
        nama_acara: form.querySelector('#ev-f-name').value.trim(),
        tanggal_mulai: sDateInput.value,
        tanggal_selesai: eDateInput.value || sDateInput.value,
        jam_mulai: sTime,
        jam_selesai: eTime,
        penanggung_jawab: form.querySelector('#ev-f-pj').value.trim(),
        cp: cpVal,
        jenis_peserta: pesertaSelect.value,
        jumlah_peserta: pesertaSelect.value === 'Undangan' ? jumlahInput.value : ''
      };
      if (isEdit) payload.id_acara = ev.id_acara;

      submitBtn.disabled = true;
      var oldLabel = submitBtn.textContent;
      submitBtn.textContent = 'Menyimpan...';

      try {
        await API.apiCall(isEdit ? 'events.update' : 'events.create', payload);
        closeModal(true);
        U.showToast(isEdit ? 'Agenda berhasil diperbarui.' : 'Agenda baru berhasil ditambahkan.', 'success');
        await loadBootstrapData(false);
        if (state.agendaMonth !== state.month) await loadAgendaMonth(state.agendaMonth);
      } catch (err) {
        if (err.code === 'CONFLICT') {
          conflictBanner.textContent = err.message;
          conflictBanner.classList.remove('hidden');
        }
        U.showToast(err.message || 'Gagal menyimpan acara.', 'error');
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = oldLabel;
      }
    });
  }

  function confirmDeleteEvent(ev) {
    openModal(
      'Konfirmasi Hapus Acara',
      ev.nama_acara,
      '<p class="text-sm text-[#36453E] leading-relaxed">Hapus acara ini di <strong>' + U.escapeHtml(ev.nama_tempat) + '</strong> (' + U.escapeHtml(U.formatRentangTanggal(ev.tanggal_mulai, ev.tanggal_selesai, true)) + ')? Tindakan ini tidak dapat dibatalkan.</p>' +
      '<div class="flex justify-end gap-2 mt-5">' +
        '<button type="button" class="mn-btn-secondary" id="del-ev-cancel">Batal</button>' +
        '<button type="button" class="mn-btn-danger" id="del-ev-confirm">Ya, Hapus</button>' +
      '</div>',
      { maxWidth: '28rem' }
    );
    el.modalBody.querySelector('#del-ev-cancel').addEventListener('click', function () { closeModal(); });
    el.modalBody.querySelector('#del-ev-confirm').addEventListener('click', async function () {
      this.disabled = true;
      this.textContent = 'Menghapus...';
      try {
        await API.apiCall('events.delete', { id_acara: ev.id_acara });
        closeModal(true);
        U.showToast('Acara berhasil dihapus.', 'success');
        await loadBootstrapData(false);
        if (state.agendaMonth !== state.month) await loadAgendaMonth(state.agendaMonth);
      } catch (err) {
        U.showToast(err.message || 'Gagal menghapus acara.', 'error');
        this.disabled = false;
        this.textContent = 'Ya, Hapus';
      }
    });
  }

  function renderPlacesManageSection() {
    var sec = el.sections['places-manage'];
    var cardsHtml = '';

    if (state.places.length === 0) {
      cardsHtml = '<div class="mn-card p-8 text-center text-sm text-[#5C6B63]">Belum ada tempat acara terdaftar. Klik tombol Tambah Tempat untuk mulai.</div>';
    } else {
      cardsHtml = '<div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">';
      for (var i = 0; i < state.places.length; i++) {
        var p = state.places[i];
        var color = U.sanitizeHexColor(p.warna, '#0F4C3A');
        var statusBadge = p.status === 'aktif'
          ? '<span class="mn-badge-umum">Aktif</span>'
          : '<span class="mn-badge-done">Nonaktif</span>';
        cardsHtml +=
          '<div class="mn-card p-4 flex flex-col gap-3" style="border-left: 5px solid ' + color + ';">' +
            '<div class="flex items-start justify-between gap-2">' +
              '<div class="min-w-0">' +
                '<h3 class="font-serif-mn text-xl font-bold text-[#1E2924] truncate">' + U.escapeHtml(p.nama_tempat) + '</h3>' +
                '<div class="flex items-center gap-2 mt-1 text-xs text-[#5C6B63]">' +
                  '<span class="w-3.5 h-3.5 rounded-full border border-black/10" style="background-color:' + color + ';"></span>' +
                  '<span class="font-mono uppercase">' + U.escapeHtml(color) + '</span>' +
                '</div>' +
              '</div>' +
              statusBadge +
            '</div>' +
            '<div class="flex items-center justify-end gap-2 pt-2 border-t border-[#EFECE2]">' +
              '<button type="button" class="mn-btn-secondary !px-3 !py-1.5 text-xs" data-pl-edit="' + U.escapeHtml(p.id_tempat) + '">Edit</button>' +
              '<button type="button" class="mn-btn-danger !px-3 !py-1.5 text-xs" data-pl-del="' + U.escapeHtml(p.id_tempat) + '">Hapus</button>' +
            '</div>' +
          '</div>';
      }
      cardsHtml += '</div>';
    }

    sec.innerHTML =
      '<div class="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-5">' +
        '<div>' +
          '<h2 class="font-serif-mn text-3xl font-bold text-[#0F4C3A]">Pengaturan Tempat</h2>' +
          '<p class="text-sm text-[#5C6B63] mt-0.5">Terpisah dari Agenda MN. Tempat berstatus aktif otomatis tampil di dropdown input acara.</p>' +
        '</div>' +
        '<button type="button" class="mn-btn-primary" id="pl-add-btn">+ Tambah Tempat</button>' +
      '</div>' +
      cardsHtml;

    sec.querySelector('#pl-add-btn').addEventListener('click', function () { openPlaceFormModal(null); });

    var pMap = {};
    for (var m = 0; m < state.places.length; m++) pMap[state.places[m].id_tempat] = state.places[m];

    var editBtns = sec.querySelectorAll('[data-pl-edit]');
    for (var eb = 0; eb < editBtns.length; eb++) {
      editBtns[eb].addEventListener('click', function () {
        var pl = pMap[this.getAttribute('data-pl-edit')];
        if (pl) openPlaceFormModal(pl);
      });
    }
    var delBtns = sec.querySelectorAll('[data-pl-del]');
    for (var db = 0; db < delBtns.length; db++) {
      delBtns[db].addEventListener('click', function () {
        var pl = pMap[this.getAttribute('data-pl-del')];
        if (pl) confirmDeletePlace(pl);
      });
    }
  }

  function openPlaceFormModal(place) {
    var isEdit = Boolean(place);
    var pl = place || { nama_tempat: '', warna: '#0F4C3A', status: 'aktif' };
    var presetsHtml = '';
    var presets = CFG.PLACE_COLOR_PRESETS || ['#0F4C3A', '#1E6B52', '#B5942B', '#7C5C2B'];
    for (var i = 0; i < presets.length; i++) {
      presetsHtml +=
        '<button type="button" class="w-7 h-7 rounded-full border-2 border-white shadow ring-1 ring-black/15 hover:scale-105 transition" ' +
        'style="background-color:' + presets[i] + ';" data-color-preset="' + presets[i] + '" title="' + presets[i] + '"></button>';
    }

    var body =
      '<form id="pl-form" class="space-y-4">' +
        '<div>' +
          '<label class="block text-xs font-semibold text-[#36453E] mb-1">Nama Tempat *</label>' +
          '<input id="pl-f-name" type="text" class="mn-input" maxlength="80" required placeholder="Contoh: Pendopo Ageng" value="' + U.escapeHtml(pl.nama_tempat) + '">' +
        '</div>' +
        '<div>' +
          '<label class="block text-xs font-semibold text-[#36453E] mb-1">Warna Penanda Kalender *</label>' +
          '<div class="flex items-center gap-3">' +
            '<input id="pl-f-color-picker" type="color" class="w-12 h-10 rounded-lg border border-[#D5CFC0] p-0.5 cursor-pointer bg-white" value="' + U.escapeHtml(U.sanitizeHexColor(pl.warna, '#0F4C3A')) + '">' +
            '<input id="pl-f-color-hex" type="text" class="mn-input font-mono uppercase !w-36" pattern="^#[0-9A-Fa-f]{6}$" required value="' + U.escapeHtml(U.sanitizeHexColor(pl.warna, '#0F4C3A')) + '">' +
          '</div>' +
          '<div class="flex flex-wrap gap-2 mt-2.5">' + presetsHtml + '</div>' +
        '</div>' +
        '<div>' +
          '<label class="block text-xs font-semibold text-[#36453E] mb-1">Status *</label>' +
          '<select id="pl-f-status" class="mn-select">' +
            '<option value="aktif"' + (pl.status === 'aktif' ? ' selected' : '') + '>Aktif (muncul di input Agenda MN)</option>' +
            '<option value="nonaktif"' + (pl.status === 'nonaktif' ? ' selected' : '') + '>Nonaktif (riwayat kalender tetap aman)</option>' +
          '</select>' +
        '</div>' +
        '<div class="flex justify-end gap-2 pt-3 border-t border-[#EFECE2]">' +
          '<button type="button" class="mn-btn-secondary" id="pl-f-cancel">Batal</button>' +
          '<button type="submit" class="mn-btn-primary" id="pl-f-submit">' + (isEdit ? 'Simpan Perubahan' : 'Tambah Tempat') + '</button>' +
        '</div>' +
      '</form>';

    openModal(isEdit ? 'Edit Master Tempat' : 'Master Tempat Baru', isEdit ? pl.nama_tempat : 'Tambah Tempat Acara', body, { maxWidth: '30rem' });

    var form = el.modalBody.querySelector('#pl-form');
    var picker = form.querySelector('#pl-f-color-picker');
    var hex = form.querySelector('#pl-f-color-hex');
    var submitBtn = form.querySelector('#pl-f-submit');

    picker.addEventListener('input', function () { hex.value = this.value.toUpperCase(); });
    hex.addEventListener('input', function () {
      if (/^#[0-9A-Fa-f]{6}$/.test(this.value.trim())) picker.value = this.value.trim();
    });
    var presetBtns = form.querySelectorAll('[data-color-preset]');
    for (var b = 0; b < presetBtns.length; b++) {
      presetBtns[b].addEventListener('click', function () {
        var c = this.getAttribute('data-color-preset');
        picker.value = c;
        hex.value = c.toUpperCase();
      });
    }

    form.querySelector('#pl-f-cancel').addEventListener('click', function () { closeModal(); });
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      var payload = {
        nama_tempat: form.querySelector('#pl-f-name').value.trim(),
        warna: hex.value.trim().toUpperCase(),
        status: form.querySelector('#pl-f-status').value
      };
      if (isEdit) payload.id_tempat = pl.id_tempat;

      submitBtn.disabled = true;
      var oldTxt = submitBtn.textContent;
      submitBtn.textContent = 'Menyimpan...';
      try {
        await API.apiCall(isEdit ? 'places.update' : 'places.create', payload);
        closeModal(true);
        U.showToast(isEdit ? 'Tempat berhasil diperbarui.' : 'Tempat baru ditambahkan.', 'success');
        await loadBootstrapData(false);
      } catch (err) {
        U.showToast(err.message || 'Gagal menyimpan tempat.', 'error');
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = oldTxt;
      }
    });
  }

  function confirmDeletePlace(place) {
    openModal(
      'Konfirmasi Hapus Tempat',
      place.nama_tempat,
      '<p class="text-sm text-[#36453E] leading-relaxed">Hapus tempat <strong>' + U.escapeHtml(place.nama_tempat) + '</strong>? Penghapusan otomatis ditolak jika masih ada acara aktif/terjadwal di tempat ini (gunakan status Nonaktif agar histori tetap aman).</p>' +
      '<div class="flex justify-end gap-2 mt-5">' +
        '<button type="button" class="mn-btn-secondary" id="del-pl-cancel">Batal</button>' +
        '<button type="button" class="mn-btn-danger" id="del-pl-confirm">Ya, Hapus</button>' +
      '</div>',
      { maxWidth: '28rem' }
    );
    el.modalBody.querySelector('#del-pl-cancel').addEventListener('click', function () { closeModal(); });
    el.modalBody.querySelector('#del-pl-confirm').addEventListener('click', async function () {
      this.disabled = true;
      this.textContent = 'Menghapus...';
      try {
        await API.apiCall('places.delete', { id_tempat: place.id_tempat });
        closeModal(true);
        U.showToast('Tempat berhasil dihapus.', 'success');
        await loadBootstrapData(false);
      } catch (err) {
        U.showToast(err.message || 'Gagal menghapus tempat.', 'error');
        this.disabled = false;
        this.textContent = 'Ya, Hapus';
      }
    });
  }

  function renderPdfSection() {
    var sec = el.sections.pdf;
    var placeOptions = '<option value="">Semua Tempat</option>';
    for (var i = 0; i < state.places.length; i++) {
      var p = state.places[i];
      placeOptions +=
        '<option value="' + U.escapeHtml(p.id_tempat) + '"' + (state.pdfPlaceFilter === p.id_tempat ? ' selected' : '') + '>' +
        U.escapeHtml(p.nama_tempat + (p.status !== 'aktif' ? ' (Nonaktif)' : '')) +
        '</option>';
    }

    sec.innerHTML =
      '<div class="mb-5">' +
        '<h2 class="font-serif-mn text-3xl font-bold text-[#0F4C3A]">Laporan PDF Bulanan</h2>' +
        '<p class="text-sm text-[#5C6B63] mt-0.5">Format tabel A4 Landscape dengan kop Mangkunegaran berisi data lengkap (PJ, CP, &amp; Jumlah Peserta Undangan).</p>' +
      '</div>' +
      '<div class="mn-card p-5 sm:p-6 max-w-2xl space-y-4">' +
        '<div class="grid grid-cols-1 sm:grid-cols-2 gap-4">' +
          '<div>' +
            '<label class="block text-xs font-semibold text-[#36453E] mb-1">Periode Bulan</label>' +
            '<input type="month" id="pdf-month" class="mn-input" value="' + U.escapeHtml(state.pdfMonth) + '">' +
          '</div>' +
          '<div>' +
            '<label class="block text-xs font-semibold text-[#36453E] mb-1">Filter Tempat</label>' +
            '<select id="pdf-place" class="mn-select">' + placeOptions + '</select>' +
          '</div>' +
        '</div>' +
        '<div class="rounded-xl bg-[#FAF7F0] border border-[#E5E0D3] p-4 text-xs text-[#5C6B63] leading-relaxed">' +
          'Kolom laporan: <strong>No | Tanggal | Jam (WIB) | Tempat | Nama Acara | Peserta | Jml | Penanggung Jawab | CP</strong>.' +
        '</div>' +
        '<div class="flex items-center justify-between gap-3 pt-1">' +
          '<span id="pdf-status-text" class="text-xs text-[#5C6B63]"></span>' +
          '<button type="button" class="mn-btn-primary" id="pdf-download-btn">Download PDF Bulanan</button>' +
        '</div>' +
      '</div>';

    var monthInput = sec.querySelector('#pdf-month');
    var placeSelect = sec.querySelector('#pdf-place');
    var dlBtn = sec.querySelector('#pdf-download-btn');
    var statusText = sec.querySelector('#pdf-status-text');

    monthInput.addEventListener('change', function () { state.pdfMonth = this.value || U.getCurrentMonthWib(); });
    placeSelect.addEventListener('change', function () { state.pdfPlaceFilter = this.value; });

    dlBtn.addEventListener('click', async function () {
      var month = monthInput.value || U.getCurrentMonthWib();
      var placeId = placeSelect.value;
      var placeLabel = 'Semua Tempat';
      if (placeId) {
        var found = state.places.find(function (x) { return x.id_tempat === placeId; });
        if (found) placeLabel = found.nama_tempat;
      }

      dlBtn.disabled = true;
      var oldTxt = dlBtn.textContent;
      dlBtn.textContent = 'Menyiapkan PDF...';
      statusText.textContent = 'Memuat modul PDF & data ' + U.formatMonthLabel(month) + '...';

      try {
        await ensurePdfLibrariesLoaded();
        var data = await API.apiCall('events.list', {
          month: month,
          id_tempat: placeId || undefined
        });
        var filename = await window.MN_PDF.generateMonthlyPdf({
          events: data.events || [],
          month: month,
          placeLabel: placeLabel,
          printedBy: state.user.username
        });
        statusText.textContent = 'Berhasil diunduh: ' + filename;
        U.showToast('Laporan PDF berhasil diunduh.', 'success');
      } catch (err) {
        statusText.textContent = '';
        U.showToast(err.message || 'Gagal membuat laporan PDF.', 'error');
      } finally {
        dlBtn.disabled = false;
        dlBtn.textContent = oldTxt;
      }
    });
  }

  function renderAccountSection() {
    var sec = el.sections.account;
    if (isSuperAdmin()) {
      sec.innerHTML =
        '<div class="mb-5">' +
          '<h2 class="font-serif-mn text-3xl font-bold text-[#0F4C3A]">Pengaturan Akun</h2>' +
          '<p class="text-sm text-[#5C6B63] mt-0.5">Informasi keamanan akun Super Admin.</p>' +
        '</div>' +
        '<div class="mn-card p-6 max-w-xl space-y-3 border-l-4 border-l-[#D3BC5F]">' +
          '<div class="font-bold text-[#0F4C3A]">Password Super Admin Dilindungi dari Web</div>' +
          '<p class="text-sm text-[#36453E] leading-relaxed">' +
            'Demi keamanan tingkat tinggi, username &amp; password <strong>Super Admin</strong> tidak dapat diubah maupun direset melalui halaman web. ' +
            'Untuk mengganti atau mereset password Super Admin, buka Google Spreadsheet database lalu pilih menu:' +
          '</p>' +
          '<div class="rounded-xl bg-[#FAF7F0] border border-[#E5E0D3] px-4 py-3 text-sm font-semibold text-[#0F4C3A]">' +
            '🔐 Mangkunegaran Security → 🔑 Reset / Set Password Super Admin' +
          '</div>' +
        '</div>';
      return;
    }

    sec.innerHTML =
      '<div class="mb-5">' +
        '<h2 class="font-serif-mn text-3xl font-bold text-[#0F4C3A]">Pengaturan Akun</h2>' +
        '<p class="text-sm text-[#5C6B63] mt-0.5">Ubah password akun Admin Anda secara berkala. Perubahan otomatis mencabut sesi pada perangkat lain.</p>' +
      '</div>' +
      '<form id="own-pwd-form" class="mn-card p-5 sm:p-6 max-w-md space-y-4">' +
        '<div>' +
          '<label class="block text-xs font-semibold text-[#36453E] mb-1">Password Saat Ini *</label>' +
          '<input id="own-pwd-old" type="password" class="mn-input" required autocomplete="current-password">' +
        '</div>' +
        '<div>' +
          '<label class="block text-xs font-semibold text-[#36453E] mb-1">Password Baru * <span class="font-normal text-[#5C6B63]">(min. 8 karakter)</span></label>' +
          '<input id="own-pwd-new" type="password" class="mn-input" required minlength="8" autocomplete="new-password">' +
        '</div>' +
        '<div>' +
          '<label class="block text-xs font-semibold text-[#36453E] mb-1">Konfirmasi Password Baru *</label>' +
          '<input id="own-pwd-confirm" type="password" class="mn-input" required minlength="8" autocomplete="new-password">' +
        '</div>' +
        '<button type="submit" class="mn-btn-primary w-full" id="own-pwd-submit">Simpan Password Baru</button>' +
      '</form>';

    var form = sec.querySelector('#own-pwd-form');
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      var oldPwd = form.querySelector('#own-pwd-old').value;
      var newPwd = form.querySelector('#own-pwd-new').value;
      var confPwd = form.querySelector('#own-pwd-confirm').value;
      if (newPwd !== confPwd) {
        U.showToast('Konfirmasi password baru tidak cocok.', 'error');
        return;
      }
      var btn = form.querySelector('#own-pwd-submit');
      btn.disabled = true;
      btn.textContent = 'Menyimpan...';
      try {
        await API.apiCall('auth.change_own_password', {
          current_password: oldPwd,
          new_password: newPwd
        });
        API.updateSessionUser({ must_change_password: false });
        state.user.must_change_password = false;
        form.reset();
        U.showToast('Password Anda berhasil diperbarui.', 'success');
      } catch (err) {
        U.showToast(err.message || 'Gagal mengganti password.', 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Simpan Password Baru';
      }
    });
  }

  function openForceChangePasswordModal() {
    var body =
      '<div class="mb-4 rounded-xl bg-[#FBF4DC] border border-[#D3BC5F] px-3.5 py-2.5 text-xs text-[#7D6217] leading-relaxed">' +
        'Password akun Admin Anda baru saja direset oleh Super Admin. Silakan buat password baru Anda sendiri untuk melanjutkan.' +
      '</div>' +
      '<form id="force-pwd-form" class="space-y-3.5">' +
        '<div>' +
          '<label class="block text-xs font-semibold text-[#36453E] mb-1">Password Sementara Saat Ini *</label>' +
          '<input id="fp-old" type="password" class="mn-input" required>' +
        '</div>' +
        '<div>' +
          '<label class="block text-xs font-semibold text-[#36453E] mb-1">Password Baru * (min. 8 karakter)</label>' +
          '<input id="fp-new" type="password" class="mn-input" required minlength="8">' +
        '</div>' +
        '<div>' +
          '<label class="block text-xs font-semibold text-[#36453E] mb-1">Konfirmasi Password Baru *</label>' +
          '<input id="fp-conf" type="password" class="mn-input" required minlength="8">' +
        '</div>' +
        '<div class="flex justify-between items-center pt-2">' +
          '<button type="button" class="mn-btn-secondary text-xs" id="fp-logout">Keluar</button>' +
          '<button type="submit" class="mn-btn-primary" id="fp-save">Simpan &amp; Lanjutkan</button>' +
        '</div>' +
      '</form>';

    openModal('Wajib Ganti Password', 'Keamanan Akun Admin', body, { locked: true, maxWidth: '28rem' });
    el.modalBody.querySelector('#fp-logout').addEventListener('click', handleLogout);
    el.modalBody.querySelector('#force-pwd-form').addEventListener('submit', async function (e) {
      e.preventDefault();
      var oldPwd = this.querySelector('#fp-old').value;
      var newPwd = this.querySelector('#fp-new').value;
      var confPwd = this.querySelector('#fp-conf').value;
      if (newPwd !== confPwd) {
        U.showToast('Konfirmasi password tidak cocok.', 'error');
        return;
      }
      var btn = this.querySelector('#fp-save');
      btn.disabled = true;
      btn.textContent = 'Menyimpan...';
      try {
        await API.apiCall('auth.change_own_password', {
          current_password: oldPwd,
          new_password: newPwd
        });
        API.updateSessionUser({ must_change_password: false });
        state.user.must_change_password = false;
        closeModal(true);
        U.showToast('Password baru berhasil disimpan.', 'success');
      } catch (err) {
        U.showToast(err.message || 'Gagal mengganti password.', 'error');
        btn.disabled = false;
        btn.textContent = 'Simpan & Lanjutkan';
      }
    });
  }

  async function loadUsers() {
    try {
      var data = await API.apiCall('users.list', {});
      state.users = data.users || [];
      if (state.adminSection === 'users') renderUsersSection();
    } catch (err) {
      if (err.code !== 'UNAUTHORIZED' && err.code !== 'SESSION_EXPIRED') {
        U.showToast(err.message || 'Gagal memuat daftar akun.', 'error');
      }
    }
  }

  function renderUsersSection() {
    if (!isSuperAdmin()) return;
    var sec = el.sections.users;
    var rows = '';
    if (state.users.length === 0) {
      rows = '<tr><td colspan="5" class="text-center py-8 text-[#5C6B63]">Belum ada akun Admin atau View Only terdaftar.</td></tr>';
    } else {
      for (var i = 0; i < state.users.length; i++) {
        var u = state.users[i];
        var roleBadge = u.role === 'admin'
          ? '<span class="mn-badge-undangan">Admin</span>'
          : '<span class="mn-badge-umum">View Only</span>';
        var stBadge = u.status === 'aktif'
          ? '<span class="mn-badge-live">Aktif</span>'
          : '<span class="mn-badge-done">Nonaktif</span>';
        var nextStatus = u.status === 'aktif' ? 'nonaktif' : 'aktif';
        rows +=
          '<tr>' +
            '<td><div class="font-semibold text-[#1E2924]">' + U.escapeHtml(u.username) + '</div><div class="text-xs text-[#5C6B63]">' + U.escapeHtml(u.nama_lengkap) + '</div></td>' +
            '<td>' + roleBadge + '</td>' +
            '<td>' + stBadge + (u.locked_until ? '<div class="text-[0.68rem] text-[#B42318] mt-1">Terkunci sementara</div>' : '') + '</td>' +
            '<td class="text-xs text-[#5C6B63]">' + (u.must_change_password ? 'Wajib ganti saat login' : 'Normal') + '</td>' +
            '<td class="whitespace-nowrap text-right">' +
              '<div class="inline-flex flex-wrap justify-end gap-1.5">' +
                '<button type="button" class="mn-btn-secondary !px-2.5 !py-1 text-xs" data-u-reset="' + U.escapeHtml(u.id_user) + '">Reset Password</button>' +
                '<button type="button" class="mn-btn-secondary !px-2.5 !py-1 text-xs" data-u-toggle="' + U.escapeHtml(u.id_user) + '" data-u-next="' + nextStatus + '">' + (u.status === 'aktif' ? 'Nonaktifkan' : 'Aktifkan') + '</button>' +
                '<button type="button" class="mn-btn-danger !px-2.5 !py-1 text-xs" data-u-del="' + U.escapeHtml(u.id_user) + '">Hapus</button>' +
              '</div>' +
            '</td>' +
          '</tr>';
      }
    }

    sec.innerHTML =
      '<div class="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-5">' +
        '<div>' +
          '<h2 class="font-serif-mn text-3xl font-bold text-[#0F4C3A]">Kelola Akun</h2>' +
          '<p class="text-sm text-[#5C6B63] mt-0.5">Kelola akun Admin &amp; View Only dengan hash 1-arah. Password lama tidak dapat diintip; gunakan Reset Password untuk mengganti ke password baru.</p>' +
        '</div>' +
        '<button type="button" class="mn-btn-primary" id="u-add-btn">+ Tambah Akun</button>' +
      '</div>' +
      '<div class="mn-card overflow-hidden">' +
        '<div class="mn-table-wrap">' +
          '<table class="mn-table">' +
            '<thead><tr>' +
              '<th>Username / Nama</th>' +
              '<th>Role</th>' +
              '<th>Status</th>' +
              '<th>Password</th>' +
              '<th class="text-right">Aksi</th>' +
            '</tr></thead>' +
            '<tbody>' + rows + '</tbody>' +
          '</table>' +
        '</div>' +
      '</div>';

    sec.querySelector('#u-add-btn').addEventListener('click', openCreateUserModal);

    var uMap = {};
    for (var m = 0; m < state.users.length; m++) uMap[state.users[m].id_user] = state.users[m];

    var resetBtns = sec.querySelectorAll('[data-u-reset]');
    for (var rb = 0; rb < resetBtns.length; rb++) {
      resetBtns[rb].addEventListener('click', function () {
        var u = uMap[this.getAttribute('data-u-reset')];
        if (u) openResetUserPasswordModal(u);
      });
    }
    var toggleBtns = sec.querySelectorAll('[data-u-toggle]');
    for (var tb = 0; tb < toggleBtns.length; tb++) {
      toggleBtns[tb].addEventListener('click', async function () {
        var id = this.getAttribute('data-u-toggle');
        var next = this.getAttribute('data-u-next');
        try {
          await API.apiCall('users.update_status', { id_user: id, status: next });
          U.showToast('Status akun berhasil diubah menjadi ' + next + '.', 'success');
          await loadUsers();
        } catch (err) {
          U.showToast(err.message || 'Gagal mengubah status akun.', 'error');
        }
      });
    }
    var delBtns = sec.querySelectorAll('[data-u-del]');
    for (var db = 0; db < delBtns.length; db++) {
      delBtns[db].addEventListener('click', function () {
        var u = uMap[this.getAttribute('data-u-del')];
        if (u) confirmDeleteUser(u);
      });
    }
  }

  function openCreateUserModal() {
    var body =
      '<form id="u-create-form" class="space-y-3.5">' +
        '<div>' +
          '<label class="block text-xs font-semibold text-[#36453E] mb-1">Username * (3–32 karakter, huruf kecil/angka/._-)</label>' +
          '<input id="uc-username" type="text" class="mn-input" required pattern="[a-z0-9._-]{3,32}" placeholder="mis. abdidalem1">' +
        '</div>' +
        '<div>' +
          '<label class="block text-xs font-semibold text-[#36453E] mb-1">Nama Lengkap *</label>' +
          '<input id="uc-name" type="text" class="mn-input" required maxlength="100" placeholder="Nama tampilan">' +
        '</div>' +
        '<div>' +
          '<label class="block text-xs font-semibold text-[#36453E] mb-1">Role *</label>' +
          '<select id="uc-role" class="mn-select">' +
            '<option value="admin">Admin (Abdi Dalem)</option>' +
            '<option value="view_only">View Only</option>' +
          '</select>' +
        '</div>' +
        '<div>' +
          '<label class="block text-xs font-semibold text-[#36453E] mb-1">Password Awal * (min. 8 karakter)</label>' +
          '<input id="uc-pwd" type="text" class="mn-input font-mono" required minlength="8" placeholder="Minimal 8 karakter">' +
        '</div>' +
        '<div class="flex justify-end gap-2 pt-2">' +
          '<button type="button" class="mn-btn-secondary" id="uc-cancel">Batal</button>' +
          '<button type="submit" class="mn-btn-primary" id="uc-submit">Buat Akun</button>' +
        '</div>' +
      '</form>';

    openModal('Super Admin', 'Tambah Akun Baru', body, { maxWidth: '28rem' });
    el.modalBody.querySelector('#uc-cancel').addEventListener('click', function () { closeModal(); });
    el.modalBody.querySelector('#u-create-form').addEventListener('submit', async function (e) {
      e.preventDefault();
      var payload = {
        username: this.querySelector('#uc-username').value.trim().toLowerCase(),
        nama_lengkap: this.querySelector('#uc-name').value.trim(),
        role: this.querySelector('#uc-role').value,
        password: this.querySelector('#uc-pwd').value
      };
      var btn = this.querySelector('#uc-submit');
      btn.disabled = true;
      btn.textContent = 'Menyimpan...';
      try {
        await API.apiCall('users.create', payload);
        closeModal(true);
        U.showToast('Akun "' + payload.username + '" berhasil dibuat.', 'success');
        await loadUsers();
      } catch (err) {
        U.showToast(err.message || 'Gagal membuat akun.', 'error');
        btn.disabled = false;
        btn.textContent = 'Buat Akun';
      }
    });
  }

  function openResetUserPasswordModal(user) {
    var body =
      '<form id="u-reset-form" class="space-y-3.5">' +
        '<p class="text-sm text-[#36453E]">Tetapkan password baru untuk <strong>' + U.escapeHtml(user.username) + '</strong> (' + U.escapeHtml(user.role) + '). Semua sesi login lama milik akun ini akan otomatis dicabut.</p>' +
        '<div>' +
          '<label class="block text-xs font-semibold text-[#36453E] mb-1">Password Baru * (min. 8 karakter)</label>' +
          '<input id="ur-pwd" type="text" class="mn-input font-mono" required minlength="8" placeholder="Ketik password baru">' +
        '</div>' +
        '<div class="flex justify-end gap-2 pt-2">' +
          '<button type="button" class="mn-btn-secondary" id="ur-cancel">Batal</button>' +
          '<button type="submit" class="mn-btn-primary" id="ur-submit">Reset Password</button>' +
        '</div>' +
      '</form>';

    openModal('Reset Password (Hash 1-Arah)', user.username, body, { maxWidth: '28rem' });
    el.modalBody.querySelector('#ur-cancel').addEventListener('click', function () { closeModal(); });
    el.modalBody.querySelector('#u-reset-form').addEventListener('submit', async function (e) {
      e.preventDefault();
      var newPwd = this.querySelector('#ur-pwd').value;
      var btn = this.querySelector('#ur-submit');
      btn.disabled = true;
      btn.textContent = 'Memproses...';
      try {
        await API.apiCall('users.reset_password', { id_user: user.id_user, new_password: newPwd });
        openModal(
          'Password Berhasil Direset',
          user.username,
          '<p class="text-sm text-[#36453E] mb-3">Password baru hanya ditampilkan sekali ini. Catat atau salin untuk diberikan kepada pengguna:</p>' +
          '<div class="rounded-xl bg-[#FAF7F0] border border-[#D3BC5F] p-3 flex items-center justify-between gap-2">' +
            '<code class="font-mono text-sm font-bold text-[#0F4C3A] break-all">' + U.escapeHtml(newPwd) + '</code>' +
            '<button type="button" class="mn-btn-secondary !px-3 !py-1 text-xs flex-shrink-0" id="ur-copy">Salin</button>' +
          '</div>' +
          '<div class="flex justify-end mt-5"><button type="button" class="mn-btn-primary" id="ur-done">Selesai</button></div>',
          { maxWidth: '28rem' }
        );
        el.modalBody.querySelector('#ur-copy').addEventListener('click', function () {
          if (navigator.clipboard) {
            navigator.clipboard.writeText(newPwd).then(function () {
              U.showToast('Password baru disalin.', 'info');
            }).catch(function () {});
          }
        });
        el.modalBody.querySelector('#ur-done').addEventListener('click', function () {
          closeModal(true);
          loadUsers();
        });
      } catch (err) {
        U.showToast(err.message || 'Gagal mereset password.', 'error');
        btn.disabled = false;
        btn.textContent = 'Reset Password';
      }
    });
  }

  function confirmDeleteUser(user) {
    openModal(
      'Konfirmasi Hapus Akun',
      user.username,
      '<p class="text-sm text-[#36453E]">Hapus permanen akun <strong>' + U.escapeHtml(user.username) + '</strong> (' + U.escapeHtml(user.role) + ') beserta seluruh sesi aktifnya?</p>' +
      '<div class="flex justify-end gap-2 mt-5">' +
        '<button type="button" class="mn-btn-secondary" id="du-cancel">Batal</button>' +
        '<button type="button" class="mn-btn-danger" id="du-confirm">Ya, Hapus</button>' +
      '</div>',
      { maxWidth: '28rem' }
    );
    el.modalBody.querySelector('#du-cancel').addEventListener('click', function () { closeModal(); });
    el.modalBody.querySelector('#du-confirm').addEventListener('click', async function () {
      try {
        await API.apiCall('users.delete', { id_user: user.id_user });
        closeModal(true);
        U.showToast('Akun "' + user.username + '" dihapus.', 'success');
        await loadUsers();
      } catch (err) {
        U.showToast(err.message || 'Gagal menghapus akun.', 'error');
      }
    });
  }

  async function loadAuditAndSessions() {
    try {
      var res = await Promise.all([
        API.apiCall('sessions.list', {}),
        API.apiCall('audit.list', { limit: 100 })
      ]);
      state.sessions = res[0].sessions || [];
      state.auditLogs = res[1].logs || [];
      if (state.adminSection === 'audit') renderAuditSection();
    } catch (err) {
      if (err.code !== 'UNAUTHORIZED' && err.code !== 'SESSION_EXPIRED') {
        U.showToast(err.message || 'Gagal memuat audit log.', 'error');
      }
    }
  }

  function renderAuditSection() {
    if (!isSuperAdmin()) return;
    var sec = el.sections.audit;

    var sessRows = '';
    if (state.sessions.length === 0) {
      sessRows = '<tr><td colspan="5" class="text-center py-6 text-[#5C6B63]">Tidak ada sesi aktif.</td></tr>';
    } else {
      for (var i = 0; i < state.sessions.length; i++) {
        var s = state.sessions[i];
        sessRows +=
          '<tr>' +
            '<td><span class="font-semibold">' + U.escapeHtml(s.username) + '</span>' + (s.is_current ? ' <span class="mn-badge-umum ml-1">Sesi Ini</span>' : '') + '</td>' +
            '<td class="text-xs uppercase font-semibold text-[#5C6B63]">' + U.escapeHtml(s.role) + '</td>' +
            '<td class="text-xs font-mono text-[#5C6B63]">' + U.escapeHtml(s.session_ref) + '</td>' +
            '<td class="text-xs tabular-nums text-[#5C6B63]">' + U.escapeHtml(U.formatDateTimeShort(s.last_active_at)) + '</td>' +
            '<td class="text-right">' +
              (s.is_current
                ? '<span class="text-xs text-[#5C6B63]">Aktif</span>'
                : '<button type="button" class="mn-btn-danger !px-2.5 !py-1 text-xs" data-rev-ref="' + U.escapeHtml(s.session_ref) + '">Cabut</button>') +
            '</td>' +
          '</tr>';
      }
    }

    var logRows = '';
    if (state.auditLogs.length === 0) {
      logRows = '<tr><td colspan="4" class="text-center py-6 text-[#5C6B63]">Belum ada catatan aktivitas.</td></tr>';
    } else {
      for (var j = 0; j < state.auditLogs.length; j++) {
        var l = state.auditLogs[j];
        logRows +=
          '<tr>' +
            '<td class="whitespace-nowrap text-xs tabular-nums text-[#5C6B63]">' + U.escapeHtml(U.formatDateTimeShort(l.timestamp)) + '</td>' +
            '<td class="text-xs"><div class="font-semibold text-[#1E2924]">' + U.escapeHtml(l.username) + '</div><div class="text-[#5C6B63]">' + U.escapeHtml(l.role) + '</div></td>' +
            '<td class="text-xs font-mono text-[#0F4C3A]">' + U.escapeHtml(l.action) + '</td>' +
            '<td class="text-xs text-[#36453E]">' + U.escapeHtml(l.detail) + '</td>' +
          '</tr>';
      }
    }

    sec.innerHTML =
      '<div class="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-5">' +
        '<div>' +
          '<h2 class="font-serif-mn text-3xl font-bold text-[#0F4C3A]">Audit Log &amp; Sesi Aktif</h2>' +
          '<p class="text-sm text-[#5C6B63] mt-0.5">Pantau aktivitas sistem dan cabut sesi login yang mencurigakan.</p>' +
        '</div>' +
        '<button type="button" class="mn-btn-secondary" id="audit-reload-btn">Muat Ulang</button>' +
      '</div>' +
      '<div class="space-y-5">' +
        '<div class="mn-card overflow-hidden">' +
          '<div class="px-4 py-3 border-b border-[#EFECE2] bg-[#FCFBF7] font-bold text-sm text-[#0F4C3A]">Sesi Login Aktif (' + state.sessions.length + ')</div>' +
          '<div class="mn-table-wrap"><table class="mn-table"><thead><tr><th>Username</th><th>Role</th><th>Ref Token</th><th>Aktivitas Terakhir</th><th class="text-right">Aksi</th></tr></thead><tbody>' + sessRows + '</tbody></table></div>' +
        '</div>' +
        '<div class="mn-card overflow-hidden">' +
          '<div class="px-4 py-3 border-b border-[#EFECE2] bg-[#FCFBF7] font-bold text-sm text-[#0F4C3A]">Riwayat Aktivitas Terbaru</div>' +
          '<div class="mn-table-wrap"><table class="mn-table"><thead><tr><th>Waktu</th><th>Pelaku</th><th>Aksi</th><th>Detail</th></tr></thead><tbody>' + logRows + '</tbody></table></div>' +
        '</div>' +
      '</div>';

    sec.querySelector('#audit-reload-btn').addEventListener('click', loadAuditAndSessions);
    var revBtns = sec.querySelectorAll('[data-rev-ref]');
    for (var r = 0; r < revBtns.length; r++) {
      revBtns[r].addEventListener('click', async function () {
        var ref = this.getAttribute('data-rev-ref');
        try {
          await API.apiCall('sessions.revoke', { session_ref: ref });
          U.showToast('Sesi ' + ref + ' berhasil dicabut.', 'success');
          await loadAuditAndSessions();
        } catch (err) {
          U.showToast(err.message || 'Gagal mencabut sesi.', 'error');
        }
      });
    }
  }

  /* ============================ AUTH EVENTS ============================ */
  async function handleLoginSubmit(e) {
    e.preventDefault();
    showLoginAlert('');
    if (!API.isConfigured()) {
      showLoginAlert('URL Web App GAS belum diatur pada assets/js/config.js.');
      return;
    }

    var username = el.loginUsername.value.trim();
    var password = el.loginPassword.value;
    if (!username || !password) {
      showLoginAlert('Username dan password wajib diisi.');
      return;
    }

    el.loginBtn.disabled = true;
    var oldTxt = el.loginBtn.textContent;
    el.loginBtn.textContent = 'Memverifikasi...';

    try {
      var data = await API.apiCall('auth.login', { username: username, password: password }, { skipAuth: true });
      API.setSession(data);
      el.loginPassword.value = '';
      showAuthenticatedShell(data.user);
      U.showToast('Selamat datang, ' + (data.user.nama_lengkap || data.user.username) + '.', 'success');
    } catch (err) {
      showLoginAlert(err.message || 'Username atau password salah.');
    } finally {
      el.loginBtn.disabled = false;
      el.loginBtn.textContent = oldTxt;
    }
  }

  async function handleLogout() {
    try {
      if (API.getSession()) {
        await API.apiCall('auth.logout', {}, { suppressAuthLogout: true });
      }
    } catch (ignore) {}
    API.clearSession();
    showLoginScreen('');
    U.showToast('Anda telah keluar.', 'info');
  }

  function bindEvents() {
    el.loginTogglePwd.addEventListener('click', function () {
      var isPwd = el.loginPassword.type === 'password';
      el.loginPassword.type = isPwd ? 'text' : 'password';
      el.loginTogglePwd.textContent = isPwd ? 'Tutup' : 'Lihat';
    });

    el.loginForm.addEventListener('submit', handleLoginSubmit);

    // Viewer bindings
    el.viewerRefreshBtn.addEventListener('click', function () {
      loadBootstrapData(false);
      U.showToast('Jadwal diperbarui.', 'info');
    });
    el.viewerLogoutBtn.addEventListener('click', handleLogout);
    for (var i = 0; i < el.viewerTabButtons.length; i++) {
      el.viewerTabButtons[i].addEventListener('click', function () {
        switchViewerTab(this.getAttribute('data-viewer-tab'));
      });
    }

    // Admin bindings
    el.adminRefreshBtn.addEventListener('click', function () {
      loadBootstrapData(false);
      if (state.adminSection === 'users' && isSuperAdmin()) loadUsers();
      else if (state.adminSection === 'audit' && isSuperAdmin()) loadAuditAndSessions();
      U.showToast('Data diperbarui.', 'info');
    });
    el.adminLogoutBtn.addEventListener('click', handleLogout);
    el.adminMobileMenuBtn.addEventListener('click', function () { toggleMobileSidebar(true); });
    el.adminSidebarCloseBtn.addEventListener('click', function () { toggleMobileSidebar(false); });
    el.adminSidebarBackdrop.addEventListener('click', function () { toggleMobileSidebar(false); });
    for (var j = 0; j < el.adminNavButtons.length; j++) {
      el.adminNavButtons[j].addEventListener('click', function () {
        switchAdminSection(this.getAttribute('data-admin-section'));
      });
    }

    // Modal bindings
    el.modalClose.addEventListener('click', function () { closeModal(); });
    el.modal.addEventListener('click', function (e) {
      if (e.target === el.modal) closeModal();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !el.modal.classList.contains('hidden')) closeModal();
    });

    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible' && API.getSession() && !state.modalLocked) {
        if (versionEndpointSupported) {
          checkScheduleVersion();
        } else {
          loadBootstrapData(true);
        }
      }
    });
  }

  async function init() {
    bindElements();
    bindEvents();
    API.initIdleWatcher(function (reason) {
      showLoginScreen(reason);
    });

    if (!API.isConfigured()) {
      showLoginScreen('');
      return;
    }

    var existing = API.getSession();
    if (!existing) {
      showLoginScreen('');
      return;
    }

    try {
      var me = await API.apiCall('auth.me', {});
      API.updateSessionUser(me.user);
      showAuthenticatedShell(me.user);
    } catch (err) {
      API.clearSession();
      showLoginScreen('');
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
