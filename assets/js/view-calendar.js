/**
 * view-calendar.js — Renderer Kalender Bulanan Interaktif
 * Acara yang sudah selesai TETAP tampil di View Kalender sebagai arsip riwayat.
 */
(function (global) {
  'use strict';

  var U = global.MN_UTILS;
  var DAY_SHORT = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

  function getEventsForDate(events, dateStr) {
    var out = [];
    for (var i = 0; i < events.length; i++) {
      var ev = events[i];
      var s = ev.tanggal_mulai;
      var e = ev.tanggal_selesai || s;
      if (dateStr >= s && dateStr <= e) {
        out.push(ev);
      }
    }
    return out;
  }

  function renderCalendarView(container, options) {
    if (!container) return;

    var monthStr = options.month || U.getCurrentMonthWib();
    var places = options.places || [];
    var events = options.events || [];
    var selectedPlaceId = options.selectedPlaceId || '';
    var nowMs = options.nowMs !== undefined ? options.nowMs : U.getNowMs();
    var todayStr = U.getWibParts(nowMs).dateStr;
    var onMonthChange = options.onMonthChange;
    var onPlaceFilterChange = options.onPlaceFilterChange;
    var onDateClick = options.onDateClick;
    var onEventClick = options.onEventClick;

    var filteredEvents = selectedPlaceId
      ? events.filter(function (ev) { return ev.id_tempat === selectedPlaceId; })
      : events;

    var mp = monthStr.split('-');
    var year = Number(mp[0]);
    var month = Number(mp[1]);
    var firstDay = new Date(Date.UTC(year, month - 1, 1));
    var startWeekday = firstDay.getUTCDay(); // 0 = Minggu
    var daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    var prevMonthDays = new Date(Date.UTC(year, month - 1, 0)).getUTCDate();

    var totalCells = Math.ceil((startWeekday + daysInMonth) / 7) * 7;

    var placeOptions = '<option value="">Semua Tempat</option>';
    for (var i = 0; i < places.length; i++) {
      var p = places[i];
      var selectedAttr = p.id_tempat === selectedPlaceId ? ' selected' : '';
      var inactiveSuffix = p.status !== 'aktif' ? ' (Nonaktif)' : '';
      placeOptions +=
        '<option value="' + U.escapeHtml(p.id_tempat) + '"' + selectedAttr + '>' +
        U.escapeHtml(p.nama_tempat + inactiveSuffix) +
        '</option>';
    }

    var legendHtml = '';
    for (var lg = 0; lg < places.length; lg++) {
      var lp = places[lg];
      if (lp.status !== 'aktif' && lp.id_tempat !== selectedPlaceId) continue;
      legendHtml +=
        '<span class="inline-flex items-center gap-1.5 text-xs text-[#5C6B63]">' +
        '<span class="w-2.5 h-2.5 rounded-full" style="background-color:' + U.sanitizeHexColor(lp.warna, '#0F4C3A') + ';"></span>' +
        U.escapeHtml(lp.nama_tempat) +
        '</span>';
    }

    var html =
      '<div class="mn-card p-3.5 sm:p-5">' +
        '<div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">' +
          '<div class="flex items-center gap-2">' +
            '<button type="button" class="mn-btn-secondary !px-3" data-cal-nav="prev" aria-label="Bulan sebelumnya">‹</button>' +
            '<h3 class="font-serif-mn text-2xl font-bold text-[#0F4C3A] min-w-[170px] text-center">' +
              U.escapeHtml(U.formatMonthLabel(monthStr)) +
            '</h3>' +
            '<button type="button" class="mn-btn-secondary !px-3" data-cal-nav="next" aria-label="Bulan berikutnya">›</button>' +
            '<button type="button" class="mn-btn-secondary text-xs !px-2.5" data-cal-nav="today">Hari Ini</button>' +
          '</div>' +
          '<div class="w-full sm:w-56">' +
            '<select class="mn-select !py-2 text-sm" data-cal-place-filter aria-label="Filter tempat acara">' +
              placeOptions +
            '</select>' +
          '</div>' +
        '</div>';

    if (legendHtml) {
      html += '<div class="flex flex-wrap items-center gap-x-4 gap-y-1.5 mb-3 pb-3 border-b border-[#EFECE2]">' + legendHtml + '</div>';
    }

    html += '<div class="mn-cal-grid">';
    for (var dHead = 0; dHead < 7; dHead++) {
      html += '<div class="mn-cal-head">' + DAY_SHORT[dHead] + '</div>';
    }

    var eventsByDate = {};
    for (var c = 0; c < totalCells; c++) {
      var cellDate;
      var inCurrentMonth = true;
      var dayNum;

      if (c < startWeekday) {
        inCurrentMonth = false;
        dayNum = prevMonthDays - startWeekday + c + 1;
        var prevDt = new Date(Date.UTC(year, month - 2, dayNum));
        cellDate =
          prevDt.getUTCFullYear() + '-' +
          String(prevDt.getUTCMonth() + 1).padStart(2, '0') + '-' +
          String(prevDt.getUTCDate()).padStart(2, '0');
      } else if (c >= startWeekday + daysInMonth) {
        inCurrentMonth = false;
        dayNum = c - (startWeekday + daysInMonth) + 1;
        var nextDt = new Date(Date.UTC(year, month, dayNum));
        cellDate =
          nextDt.getUTCFullYear() + '-' +
          String(nextDt.getUTCMonth() + 1).padStart(2, '0') + '-' +
          String(nextDt.getUTCDate()).padStart(2, '0');
      } else {
        dayNum = c - startWeekday + 1;
        cellDate = monthStr + '-' + String(dayNum).padStart(2, '0');
      }

      var dayEvents = getEventsForDate(filteredEvents, cellDate);
      eventsByDate[cellDate] = dayEvents;

      var cellClass = 'mn-cal-cell';
      if (!inCurrentMonth) cellClass += ' is-other-month';
      if (cellDate === todayStr) cellClass += ' is-today';

      html += '<div class="' + cellClass + '" data-cal-date="' + cellDate + '">';
      html += '<div class="flex items-center justify-between w-full">';
      html += '<span class="mn-cal-day-num tabular-nums">' + dayNum + '</span>';
      html += '</div>';

      // Desktop chips (max 3 tampil, sisanya +N lainnya)
      var maxChips = 3;
      for (var ei = 0; ei < Math.min(dayEvents.length, maxChips); ei++) {
        var ev = dayEvents[ei];
        var st = U.getEventLiveStatus(ev, nowMs);
        var color = U.sanitizeHexColor(ev.warna, '#0F4C3A');
        var chipClass = 'mn-cal-chip' + (st.state === 'selesai' ? ' is-done' : '');
        var prefix = ev.is_full_day ? '' : (ev.jam_mulai + ' ');
        html +=
          '<div class="' + chipClass + '" style="background-color:' + color + ';" ' +
          'data-cal-event-id="' + U.escapeHtml(ev.id_acara) + '" ' +
          'title="' + U.escapeHtml(ev.nama_acara + ' — ' + ev.nama_tempat) + '">' +
          U.escapeHtml(prefix + ev.nama_acara) +
          '</div>';
      }
      if (dayEvents.length > maxChips) {
        html += '<div class="mn-cal-more hidden sm:block">+' + (dayEvents.length - maxChips) + ' lainnya</div>';
      }

      // Mobile dots
      if (dayEvents.length > 0) {
        html += '<div class="mn-cal-dots">';
        for (var di = 0; di < Math.min(dayEvents.length, 4); di++) {
          var dev = dayEvents[di];
          var dst = U.getEventLiveStatus(dev, nowMs);
          var dColor = U.sanitizeHexColor(dev.warna, '#0F4C3A');
          html += '<span class="mn-cal-dot' + (dst.state === 'selesai' ? ' is-done' : '') + '" style="background-color:' + dColor + ';"></span>';
        }
        html += '</div>';
      }

      html += '</div>';
    }

    html += '</div>';
    html +=
      '<p class="mt-3 text-xs text-[#5C6B63]">Klik tanggal atau nama acara untuk melihat detail. Acara yang sudah selesai tetap tersimpan dan tampil redup di kalender sebagai arsip.</p>' +
      '</div>';

    container.innerHTML = html;

    // Event bindings
    var prevBtn = container.querySelector('[data-cal-nav="prev"]');
    var nextBtn = container.querySelector('[data-cal-nav="next"]');
    var todayBtn = container.querySelector('[data-cal-nav="today"]');
    var placeSelect = container.querySelector('[data-cal-place-filter]');

    if (prevBtn && onMonthChange) {
      prevBtn.addEventListener('click', function () { onMonthChange(U.shiftMonth(monthStr, -1)); });
    }
    if (nextBtn && onMonthChange) {
      nextBtn.addEventListener('click', function () { onMonthChange(U.shiftMonth(monthStr, 1)); });
    }
    if (todayBtn && onMonthChange) {
      todayBtn.addEventListener('click', function () { onMonthChange(U.getCurrentMonthWib()); });
    }
    if (placeSelect && onPlaceFilterChange) {
      placeSelect.addEventListener('change', function () { onPlaceFilterChange(this.value); });
    }

    var evMap = {};
    for (var em = 0; em < filteredEvents.length; em++) {
      evMap[filteredEvents[em].id_acara] = filteredEvents[em];
    }

    var chips = container.querySelectorAll('[data-cal-event-id]');
    for (var ch = 0; ch < chips.length; ch++) {
      chips[ch].addEventListener('click', function (e) {
        e.stopPropagation();
        var id = this.getAttribute('data-cal-event-id');
        if (onEventClick && evMap[id]) onEventClick(evMap[id]);
      });
    }

    var cells = container.querySelectorAll('[data-cal-date]');
    for (var cl = 0; cl < cells.length; cl++) {
      cells[cl].addEventListener('click', function () {
        var dtStr = this.getAttribute('data-cal-date');
        if (onDateClick) onDateClick(dtStr, eventsByDate[dtStr] || []);
      });
    }
  }

  global.MN_VIEW_CALENDAR = {
    render: renderCalendarView,
    getEventsForDate: getEventsForDate
  };
})(window);
