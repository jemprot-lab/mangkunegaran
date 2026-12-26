/**
 * view-places.js — Renderer Kartu Agenda Mangkunegaran (Live WIB)
 * Point 1:
 *   - "Sedang Berlangsung" (start <= now < end)
 *   - "Segera Dimulai" (0 < start - now <= 60 menit)
 *   - Acara terjadwal lainnya tampil bersih TANPA label "Mendatang"
 *   - Acara selesai otomatis hilang dari tampilan ini
 */
(function (global) {
  'use strict';

  var U = global.MN_UTILS;

  var PAVILION_ICON_SVG =
    '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M2 10l10-6 10 6"/>' +
      '<path d="M5 10v9"/>' +
      '<path d="M9.5 10v9"/>' +
      '<path d="M14.5 10v9"/>' +
      '<path d="M19 10v9"/>' +
      '<path d="M3 19h18"/>' +
    '</svg>';

  var EMPTY_CAL_SVG =
    '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
      '<rect x="3" y="4" width="18" height="18" rx="2"/>' +
      '<line x1="16" y1="2" x2="16" y2="6"/>' +
      '<line x1="8" y1="2" x2="8" y2="6"/>' +
      '<line x1="3" y1="10" x2="21" y2="10"/>' +
    '</svg>';

  var CLOCK_ICON_SVG =
    '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">' +
      '<circle cx="12" cy="12" r="9"/>' +
      '<polyline points="12 7 12 12 15.5 14"/>' +
    '</svg>';

  function buildDateTile(dateStr) {
    if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      return { day: '--', mon: '' };
    }
    var p = dateStr.split('-');
    var monthIdx = Math.max(0, Math.min(11, Number(p[1]) - 1));
    return {
      day: String(Number(p[2])),
      mon: U.MONTH_SHORT_ID[monthIdx]
    };
  }

  function renderPlacesView(container, options) {
    if (!container) return;
    var places = (options.places || []).filter(function (p) {
      return p.status === 'aktif';
    });
    var events = options.events || [];
    var nowMs = options.nowMs !== undefined ? options.nowMs : U.getNowMs();
    var onEventClick = options.onEventClick;
    var animate = Boolean(options.animate);

    if (places.length === 0) {
      container.innerHTML =
        '<div class="mn-place-card p-8 text-center">' +
          '<p class="font-serif-mn text-xl font-bold text-[#0F4C3A]">Belum Ada Tempat Acara Aktif</p>' +
          '<p class="mt-1 text-sm text-[#5C6B63]">Tempat acara yang berstatus aktif akan tampil di sini beserta jadwalnya.</p>' +
        '</div>';
      return;
    }

    var byPlace = {};
    for (var i = 0; i < places.length; i++) {
      byPlace[places[i].id_tempat] = [];
    }

    for (var j = 0; j < events.length; j++) {
      var ev = events[j];
      var status = U.getEventLiveStatus(ev, nowMs);
      if (status.state === 'selesai') continue;
      if (!byPlace[ev.id_tempat]) continue;
      byPlace[ev.id_tempat].push({
        event: ev,
        status: status,
        range: U.computeEventEpochs(ev)
      });
    }

    var stateOrder = {
      sedang_berlangsung: 0,
      segera_dimulai: 1,
      terjadwal: 2
    };

    var html = '<div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">';

    for (var pIdx = 0; pIdx < places.length; pIdx++) {
      var place = places[pIdx];
      var color = U.sanitizeHexColor(place.warna, '#0F4C3A');
      var list = byPlace[place.id_tempat] || [];

      list.sort(function (a, b) {
        var oa = stateOrder[a.status.state];
        var ob = stateOrder[b.status.state];
        if (oa !== ob) return oa - ob;
        if (a.range.start !== b.range.start) return a.range.start - b.range.start;
        return a.event.nama_acara.localeCompare(b.event.nama_acara);
      });

      var hasLive = list.some(function (x) { return x.status.state === 'sedang_berlangsung'; });
      var hasSoon = !hasLive && list.some(function (x) { return x.status.state === 'segera_dimulai'; });

      var headerBadge = '';
      if (hasLive) {
        headerBadge = '<span class="mn-badge-live"><span class="mn-live-dot"></span>Berlangsung</span>';
      } else if (hasSoon) {
        headerBadge = '<span class="mn-badge-soon">Segera Dimulai</span>';
      } else if (list.length > 0) {
        headerBadge = '<span class="mn-place-count tabular-nums">' + list.length + ' agenda</span>';
      }

      html +=
        '<article class="mn-place-card mn-anim-card" style="--place-color:' + color + ';">' +
          '<div class="mn-place-accent-bar"></div>' +
          '<div class="mn-place-header">' +
            '<div class="flex items-center gap-3 min-w-0">' +
              '<span class="mn-place-icon">' + PAVILION_ICON_SVG + '</span>' +
              '<h3 class="font-serif-mn text-[1.42rem] font-bold text-[#1E2924] leading-tight truncate">' + U.escapeHtml(place.nama_tempat) + '</h3>' +
            '</div>' +
            headerBadge +
          '</div>' +
          '<div class="p-4 flex-1 flex flex-col gap-3">';

      if (list.length === 0) {
        html +=
          '<div class="mn-empty-state">' +
            '<span class="mn-empty-icon">' + EMPTY_CAL_SVG + '</span>' +
            '<p class="text-sm font-medium text-[#66736C]">Belum ada acara terjadwal</p>' +
          '</div>';
      } else {
        for (var k = 0; k < list.length; k++) {
          var item = list[k];
          var evItem = item.event;
          var st = item.status;
          var dt = buildDateTile(evItem.tanggal_mulai);

          var rowClass = 'mn-event-plaque';
          if (st.state === 'sedang_berlangsung') rowClass += ' mn-event-live';
          else if (st.state === 'segera_dimulai') rowClass += ' mn-event-soon';

          var statusChip = '';
          if (st.state === 'sedang_berlangsung') {
            statusChip =
              '<div class="flex items-center flex-wrap gap-2 mb-1">' +
                '<span class="mn-badge-live"><span class="mn-live-dot"></span>Sedang Berlangsung</span>' +
                '<span class="text-[0.72rem] font-semibold text-[#15803D] tabular-nums">' + U.escapeHtml(st.countdownText) + '</span>' +
              '</div>';
          } else if (st.state === 'segera_dimulai') {
            statusChip =
              '<div class="flex items-center flex-wrap gap-2 mb-1">' +
                '<span class="mn-badge-soon">Segera Dimulai</span>' +
                '<span class="text-[0.72rem] font-semibold text-[#9E822B] tabular-nums">' + U.escapeHtml(st.countdownText) + '</span>' +
              '</div>';
          }

          var pesertaBadge = evItem.jenis_peserta === 'Undangan'
            ? '<span class="mn-badge-undangan flex-shrink-0">Undangan</span>'
            : '<span class="mn-badge-umum flex-shrink-0">Umum</span>';

          html +=
            '<button type="button" class="' + rowClass + '" data-event-id="' + U.escapeHtml(evItem.id_acara) + '">' +
              '<div class="mn-date-tile">' +
                '<span class="mn-date-tile-day">' + U.escapeHtml(dt.day) + '</span>' +
                '<span class="mn-date-tile-mon">' + U.escapeHtml(dt.mon) + '</span>' +
              '</div>' +
              '<div class="flex-1 min-w-0 flex flex-col justify-center">' +
                statusChip +
                '<div class="flex items-start justify-between gap-2">' +
                  '<div class="font-bold text-[0.95rem] text-[#1E2924] leading-snug">' + U.escapeHtml(evItem.nama_acara) + '</div>' +
                  pesertaBadge +
                '</div>' +
                '<div class="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#5C6B63] tabular-nums">' +
                  '<span>' + U.escapeHtml(U.formatRentangTanggal(evItem.tanggal_mulai, evItem.tanggal_selesai, true)) + '</span>' +
                  '<span class="inline-flex items-center gap-1 font-semibold text-[#0F4C3A]">' + CLOCK_ICON_SVG + U.escapeHtml(U.formatJamAcara(evItem)) + '</span>' +
                '</div>' +
              '</div>' +
            '</button>';
        }
      }

      html += '</div></article>';
    }

    html += '</div>';
    container.innerHTML = html;

    if (typeof onEventClick === 'function') {
      var evButtons = container.querySelectorAll('[data-event-id]');
      var evMap = {};
      for (var m = 0; m < events.length; m++) {
        evMap[events[m].id_acara] = events[m];
      }
      for (var b = 0; b < evButtons.length; b++) {
        evButtons[b].addEventListener('click', function () {
          var id = this.getAttribute('data-event-id');
          if (evMap[id]) onEventClick(evMap[id]);
        });
      }
    }

    if (animate && global.MN_ANIM && typeof global.MN_ANIM.animateCards === 'function') {
      global.MN_ANIM.animateCards(container, '.mn-anim-card');
    }
  }

  global.MN_VIEW_PLACES = {
    render: renderPlacesView
  };
})(window);
