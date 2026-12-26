/**
 * app-viewer.js — Controller Portal Informasi index.html (Khusus role view_only)
 * Zero data sensitif (PJ, CP, Jumlah Peserta disaring di server GAS).
 * Tidak memuat fungsi CRUD maupun PDF.
 */
(function () {
  'use strict';

  var CFG = window.MN_CONFIG;
  var API = window.MN_API;
  var U = window.MN_UTILS;
  var ANIM = window.MN_ANIM;

  var state = {
    activeTab: 'places',
    month: U.getCurrentMonthWib(),
    calPlaceFilter: '',
    places: [],
    calendarEvents: [],
    activeUpcomingEvents: [],
    lastSyncIso: ''
  };

  var clockTimer = null;
  var liveTickTimer = null;
  var refreshTimer = null;

  var el = {};

  function bindElements() {
    el.loginView = document.getElementById('login-view');
    el.appView = document.getElementById('app-view');
    el.configWarning = document.getElementById('viewer-config-warning');
    el.loginAlert = document.getElementById('viewer-login-alert');
    el.loginForm = document.getElementById('viewer-login-form');
    el.username = document.getElementById('viewer-username');
    el.password = document.getElementById('viewer-password');
    el.togglePwd = document.getElementById('viewer-toggle-pwd');
    el.loginBtn = document.getElementById('viewer-login-btn');

    el.liveClock = document.getElementById('viewer-live-clock');
    el.liveClockMobile = document.getElementById('viewer-live-clock-mobile');
    el.userName = document.getElementById('viewer-user-name');
    el.lastSync = document.getElementById('viewer-last-sync');
    el.lastSyncMobile = document.getElementById('viewer-last-sync-mobile');
    el.refreshBtn = document.getElementById('viewer-refresh-btn');
    el.logoutBtn = document.getElementById('viewer-logout-btn');

    el.loading = document.getElementById('viewer-loading');
    el.tabPlaces = document.getElementById('viewer-tab-places');
    el.tabCalendar = document.getElementById('viewer-tab-calendar');
    el.tabButtons = document.querySelectorAll('[data-viewer-tab]');

    el.modal = document.getElementById('viewer-modal');
    el.modalPanel = document.getElementById('viewer-modal-panel');
    el.modalKicker = document.getElementById('viewer-modal-kicker');
    el.modalTitle = document.getElementById('viewer-modal-title');
    el.modalBody = document.getElementById('viewer-modal-body');
    el.modalClose = document.getElementById('viewer-modal-close');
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

  function stopTimers() {
    if (clockTimer) clearInterval(clockTimer);
    if (liveTickTimer) clearInterval(liveTickTimer);
    if (refreshTimer) clearInterval(refreshTimer);
    clockTimer = liveTickTimer = refreshTimer = null;
  }

  function updateClock() {
    var txt = U.formatLiveClockWib(U.getNowMs());
    if (el.liveClock) el.liveClock.textContent = txt;
    if (el.liveClockMobile) el.liveClockMobile.textContent = txt;
  }

  function updateLastSyncLabel() {
    if (!state.lastSyncIso) return;
    var p = U.getWibParts(Date.parse(state.lastSyncIso));
    var text = 'Diperbarui ' + p.timeStr + ' WIB';
    if (el.lastSync) el.lastSync.textContent = text;
    if (el.lastSyncMobile) el.lastSyncMobile.textContent = text;
  }

  function startTimers() {
    stopTimers();
    updateClock();
    clockTimer = setInterval(updateClock, 1000);

    // Evaluasi ulang status live lokal tiap 30 detik (Sedang Berlangsung / Segera Dimulai / auto-hide selesai)
    liveTickTimer = setInterval(function () {
      if (state.activeTab === 'places') {
        renderPlaces(false);
      } else {
        renderCalendar();
      }
    }, CFG.LIVE_TICK_MS);

    // Tarik ulang data terbaru dari GAS tiap 60 detik saat tab aktif
    refreshTimer = setInterval(function () {
      if (document.visibilityState === 'visible' && API.getSession()) {
        loadSchedule(true);
      }
    }, CFG.AUTO_REFRESH_MS);
  }

  function showLoginScreen(message) {
    stopTimers();
    el.appView.classList.add('hidden');
    el.loginView.classList.remove('hidden');
    if (!API.isConfigured()) {
      el.configWarning.classList.remove('hidden');
    } else {
      el.configWarning.classList.add('hidden');
    }
    showLoginAlert(message || '');
  }

  function showAppScreen(user) {
    el.loginView.classList.add('hidden');
    el.appView.classList.remove('hidden');
    el.userName.textContent = user.nama_lengkap || user.username;
    startTimers();
    loadSchedule(false);
  }

  function setLoading(isLoading) {
    if (isLoading) {
      el.loading.classList.remove('hidden');
      el.tabPlaces.classList.add('hidden');
      el.tabCalendar.classList.add('hidden');
    } else {
      el.loading.classList.add('hidden');
      if (state.activeTab === 'places') {
        el.tabPlaces.classList.remove('hidden');
        el.tabCalendar.classList.add('hidden');
      } else {
        el.tabPlaces.classList.add('hidden');
        el.tabCalendar.classList.remove('hidden');
      }
    }
  }

  async function loadSchedule(silent) {
    if (!silent) setLoading(true);
    try {
      var data = await API.apiCall('schedule.bootstrap', { month: state.month });
      state.places = data.places || [];
      state.calendarEvents = data.calendar_events || [];
      state.activeUpcomingEvents = data.active_upcoming_events || [];
      state.lastSyncIso = new Date(U.getNowMs()).toISOString();
      updateLastSyncLabel();

      if (!silent) setLoading(false);
      renderPlaces(!silent && state.activeTab === 'places');
      renderCalendar();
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
      var data = await API.apiCall('events.list', { month: state.month });
      state.calendarEvents = data.events || [];
      renderCalendar();
    } catch (err) {
      if (err.code !== 'UNAUTHORIZED' && err.code !== 'SESSION_EXPIRED') {
        U.showToast(err.message || 'Gagal memuat kalender bulan tersebut.', 'error');
      }
    }
  }

  function renderPlaces(animate) {
    window.MN_VIEW_PLACES.render(el.tabPlaces, {
      places: state.places,
      events: state.activeUpcomingEvents,
      nowMs: U.getNowMs(),
      animate: animate,
      onEventClick: openEventDetailModal
    });
  }

  function renderCalendar() {
    window.MN_VIEW_CALENDAR.render(el.tabCalendar, {
      month: state.month,
      places: state.places,
      events: state.calendarEvents,
      selectedPlaceId: state.calPlaceFilter,
      nowMs: U.getNowMs(),
      onMonthChange: loadCalendarMonth,
      onPlaceFilterChange: function (placeId) {
        state.calPlaceFilter = placeId;
        renderCalendar();
      },
      onDateClick: openDateEventsModal,
      onEventClick: openEventDetailModal
    });
  }

  function switchTab(tabName) {
    state.activeTab = tabName;
    for (var i = 0; i < el.tabButtons.length; i++) {
      var btn = el.tabButtons[i];
      if (btn.getAttribute('data-viewer-tab') === tabName) {
        btn.classList.add('is-active');
      } else {
        btn.classList.remove('is-active');
      }
    }
    if (tabName === 'places') {
      el.tabCalendar.classList.add('hidden');
      el.tabPlaces.classList.remove('hidden');
      renderPlaces(false);
      ANIM.animateTabPanel(el.tabPlaces);
    } else {
      el.tabPlaces.classList.add('hidden');
      el.tabCalendar.classList.remove('hidden');
      renderCalendar();
      ANIM.animateTabPanel(el.tabCalendar);
    }
  }

  function openModal(kicker, title, bodyHtml) {
    el.modalKicker.textContent = kicker || '';
    el.modalTitle.textContent = title || '';
    el.modalBody.innerHTML = bodyHtml;
    el.modal.classList.remove('hidden');
    ANIM.animateModalIn(el.modalPanel);
  }

  function closeModal() {
    el.modal.classList.add('hidden');
  }

  function buildStatusBadgeHtml(status) {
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

  function openEventDetailModal(ev) {
    var status = U.getEventLiveStatus(ev, U.getNowMs());
    var color = U.sanitizeHexColor(ev.warna, '#0F4C3A');
    var pesertaBadge = ev.jenis_peserta === 'Undangan'
      ? '<span class="mn-badge-undangan">Undangan</span>'
      : '<span class="mn-badge-umum">Umum</span>';

    var body =
      '<div class="space-y-4">' +
        (status.state !== 'terjadwal' ? '<div>' + buildStatusBadgeHtml(status) + '</div>' : '') +
        '<div class="rounded-xl bg-[#FAF7F0] border border-[#E5E0D3] p-4 space-y-3 text-sm">' +
          '<div class="flex items-center justify-between gap-2">' +
            '<span class="text-[#5C6B63]">Tempat Acara</span>' +
            '<span class="font-semibold text-[#1E2924] inline-flex items-center gap-2">' +
              '<span class="w-2.5 h-2.5 rounded-full" style="background-color:' + color + ';"></span>' +
              U.escapeHtml(ev.nama_tempat) +
            '</span>' +
          '</div>' +
          '<div class="flex items-center justify-between gap-2 border-t border-[#EAE5D8] pt-2.5">' +
            '<span class="text-[#5C6B63]">Tanggal</span>' +
            '<span class="font-semibold text-[#1E2924] text-right">' + U.escapeHtml(U.formatRentangTanggal(ev.tanggal_mulai, ev.tanggal_selesai, true)) + '</span>' +
          '</div>' +
          '<div class="flex items-center justify-between gap-2 border-t border-[#EAE5D8] pt-2.5">' +
            '<span class="text-[#5C6B63]">Waktu</span>' +
            '<span class="font-semibold text-[#0F4C3A] tabular-nums">' + U.escapeHtml(U.formatJamAcara(ev)) + '</span>' +
          '</div>' +
          '<div class="flex items-center justify-between gap-2 border-t border-[#EAE5D8] pt-2.5">' +
            '<span class="text-[#5C6B63]">Peserta Acara</span>' +
            pesertaBadge +
          '</div>' +
        '</div>' +
        '<div class="flex justify-end">' +
          '<button type="button" class="mn-btn-secondary" data-modal-done>Tutup</button>' +
        '</div>' +
      '</div>';

    openModal('Detail Jadwal Acara', ev.nama_acara, body);
    var doneBtn = el.modalBody.querySelector('[data-modal-done]');
    if (doneBtn) doneBtn.addEventListener('click', closeModal);
  }

  function openDateEventsModal(dateStr, events) {
    var title = U.formatTanggalId(dateStr, true);
    if (!events || events.length === 0) {
      openModal(
        'Jadwal Tanggal',
        title,
        '<div class="py-6 text-center text-sm text-[#5C6B63]">Tidak ada acara terjadwal pada tanggal ini.</div>' +
        '<div class="flex justify-end"><button type="button" class="mn-btn-secondary" data-modal-done>Tutup</button></div>'
      );
      var emptyClose = el.modalBody.querySelector('[data-modal-done]');
      if (emptyClose) emptyClose.addEventListener('click', closeModal);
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
            (st.state !== 'terjadwal' ? buildStatusBadgeHtml(st) : '') +
          '</div>' +
        '</button>';
    }
    html += '</div><div class="flex justify-end mt-4"><button type="button" class="mn-btn-secondary" data-modal-done>Tutup</button></div>';

    openModal('Jadwal Tanggal (' + events.length + ' Acara)', title, html);
    var evBtns = el.modalBody.querySelectorAll('[data-date-ev-idx]');
    for (var b = 0; b < evBtns.length; b++) {
      evBtns[b].addEventListener('click', function () {
        var idx = Number(this.getAttribute('data-date-ev-idx'));
        if (events[idx]) openEventDetailModal(events[idx]);
      });
    }
    var closeBtn = el.modalBody.querySelector('[data-modal-done]');
    if (closeBtn) closeBtn.addEventListener('click', closeModal);
  }

  async function handleLoginSubmit(e) {
    e.preventDefault();
    showLoginAlert('');
    if (!API.isConfigured()) {
      showLoginAlert('URL Web App GAS belum diatur pada assets/js/config.js.');
      return;
    }

    var username = el.username.value.trim();
    var password = el.password.value;
    if (!username || !password) {
      showLoginAlert('Username dan password wajib diisi.');
      return;
    }

    el.loginBtn.disabled = true;
    var oldText = el.loginBtn.textContent;
    el.loginBtn.textContent = 'Memverifikasi...';

    try {
      var data = await API.apiCall('auth.login', { username: username, password: password }, { skipAuth: true });
      API.setSession(data);
      el.password.value = '';

      // Bila Admin atau Super Admin login di index.html, arahkan ke abdidalem.html
      if (data.user.role === 'admin' || data.user.role === 'super_admin') {
        window.location.replace('./abdidalem.html');
        return;
      }

      showAppScreen(data.user);
      U.showToast('Selamat datang, ' + (data.user.nama_lengkap || data.user.username) + '.', 'success');
    } catch (err) {
      showLoginAlert(err.message || 'Username atau password salah.');
    } finally {
      el.loginBtn.disabled = false;
      el.loginBtn.textContent = oldText;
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
    el.togglePwd.addEventListener('click', function () {
      var isPwd = el.password.type === 'password';
      el.password.type = isPwd ? 'text' : 'password';
      el.togglePwd.textContent = isPwd ? 'Tutup' : 'Lihat';
    });

    el.loginForm.addEventListener('submit', handleLoginSubmit);
    el.refreshBtn.addEventListener('click', function () {
      loadSchedule(false);
      U.showToast('Jadwal diperbarui.', 'info');
    });
    el.logoutBtn.addEventListener('click', handleLogout);

    for (var i = 0; i < el.tabButtons.length; i++) {
      el.tabButtons[i].addEventListener('click', function () {
        switchTab(this.getAttribute('data-viewer-tab'));
      });
    }

    el.modalClose.addEventListener('click', closeModal);
    el.modal.addEventListener('click', function (e) {
      if (e.target === el.modal) closeModal();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !el.modal.classList.contains('hidden')) closeModal();
    });

    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible' && API.getSession()) {
        loadSchedule(true);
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
      if (me.user.role === 'admin' || me.user.role === 'super_admin') {
        window.location.replace('./abdidalem.html');
        return;
      }
      showAppScreen(me.user);
    } catch (err) {
      API.clearSession();
      showLoginScreen('');
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
