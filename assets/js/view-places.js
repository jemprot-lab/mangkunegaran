/**
 * view-places.js — Renderer Kartu View Per Tempat (Live WIB)
 * Point 1:
 *   - "Sedang Berlangsung" (start <= now < end)
 *   - "Segera Dimulai" (0 < start - now <= 60 menit)
 *   - Acara terjadwal lainnya tampil bersih TANPA label "Mendatang"
 *   - Acara selesai otomatis hilang dari View Per Tempat
 */
(function (global) {
  'use strict';

  var U = global.MN_UTILS;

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
        '<div class="mn-card p-8 text-center">' +
        '<p class="font-serif-mn text-xl font-bold text-[#0F4C3A]">Belum Ada Tempat Acara Aktif</p>' +
        '<p class="mt-1 text-sm text-[#5C6B63]">Tempat acara yang berstatus aktif akan tampil di sini beserta jadwalnya.</p>' +
        '</div>';
      return;
    }

    // Kelompokkan acara yang belum selesai per tempat
    var byPlace = {};
    for (var i = 0; i < places.length; i++) {
      byPlace[places[i].id_tempat] = [];
    }

    for (var j = 0; j < events.length; j++) {
      var ev = events[j];
      var status = U.getEventLiveStatus(ev, nowMs);
      if (status.state === 'selesai') continue; // Acara selesai hilang dari View Per Tempat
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

    var html = '<div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 sm:gap-5">';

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
      }

      html +=
        '<article class="mn-card mn-anim-card overflow-hidden flex flex-col" style="border-top: 4px solid ' + color + ';">' +
        '<div class="px-4 py-3.5 border-b border-[#EFECE2] flex items-center justify-between gap-2 bg-[#FCFBF7]">' +
          '<div class="flex items-center gap-2.5 min-w-0">' +
            '<span class="w-3 h-3 rounded-full flex-shrink-0" style="background-color:' + color + ';"></span>' +
            '<h3 class="font-serif-mn text-xl font-bold text-[#1E2924] truncate">' + U.escapeHtml(place.nama_tempat) + '</h3>' +
          '</div>' +
          headerBadge +
        '</div>' +
        '<div class="p-3.5 flex-1 flex flex-col gap-2.5">';

      if (list.length === 0) {
        html +=
          '<div class="flex-1 flex flex-col items-center justify-center text-center py-6 px-3 rounded-xl bg-[#FAF7F0] border border-dashed border-[#DDD6C5]">' +
            '<p class="text-sm font-medium text-[#5C6B63]">Tidak ada acara berlangsung atau terjadwal berikutnya.</p>' +
          '</div>';
      } else {
        for (var k = 0; k < list.length; k++) {
          var item = list[k];
          var evItem = item.event;
          var st = item.status;

          var rowClass = 'w-full text-left rounded-xl border border-[#E8E3D5] p-3 bg-white hover:bg-[#FAF8F2] transition cursor-pointer';
          if (st.state === 'sedang_berlangsung') rowClass += ' mn-event-live';
          else if (st.state === 'segera_dimulai') rowClass += ' mn-event-soon';

          var statusChip = '';
          if (st.state === 'sedang_berlangsung') {
            statusChip =
              '<div class="flex items-center flex-wrap gap-2 mb-1.5">' +
                '<span class="mn-badge-live"><span class="mn-live-dot"></span>Sedang Berlangsung</span>' +
                '<span class="text-xs font-semibold text-[#15803D] tabular-nums">' + U.escapeHtml(st.countdownText) + '</span>' +
              '</div>';
          } else if (st.state === 'segera_dimulai') {
            statusChip =
              '<div class="flex items-center flex-wrap gap-2 mb-1.5">' +
                '<span class="mn-badge-soon">Segera Dimulai</span>' +
                '<span class="text-xs font-semibold text-[#9E822B] tabular-nums">' + U.escapeHtml(st.countdownText) + '</span>' +
              '</div>';
          }

          var pesertaBadge = evItem.jenis_peserta === 'Undangan'
            ? '<span class="mn-badge-undangan">Undangan</span>'
            : '<span class="mn-badge-umum">Umum</span>';

          html +=
            '<button type="button" class="' + rowClass + '" data-event-id="' + U.escapeHtml(evItem.id_acara) + '">' +
              statusChip +
              '<div class="flex items-start justify-between gap-2">' +
                '<div class="font-semibold text-[0.94rem] text-[#1E2924] leading-snug">' + U.escapeHtml(evItem.nama_acara) + '</div>' +
                pesertaBadge +
              '</div>' +
              '<div class="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#5C6B63] tabular-nums">' +
                '<span>' + U.escapeHtml(U.formatRentangTanggal(evItem.tanggal_mulai, evItem.tanggal_selesai, true)) + '</span>' +
                '<span class="font-semibold text-[#0F4C3A]">' + U.escapeHtml(U.formatJamAcara(evItem)) + '</span>' +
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
