/**
 * pdf-export.js — Generator Laporan PDF Bulanan A4 Landscape (Khusus abdidalem.html)
 * Menggunakan jsPDF + jsPDF-AutoTable dan logo SVG lokal resmi Mangkunegaran (#D3BC5F).
 */
(function (global) {
  'use strict';

  var U = global.MN_UTILS;

  function loadLogoAsPngDataUrl(svgPath) {
    return new Promise(function (resolve) {
      var img = new Image();
      img.onload = function () {
        try {
          var scale = 6;
          var w = (img.naturalWidth || 83) * scale;
          var h = (img.naturalHeight || 56) * scale;
          var canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          var ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);
          resolve({
            dataUrl: canvas.toDataURL('image/png'),
            ratio: w / h
          });
        } catch (err) {
          resolve(null);
        }
      };
      img.onerror = function () {
        resolve(null);
      };
      img.src = svgPath;
    });
  }

  async function generateMonthlyPdf(options) {
    if (!global.jspdf || !global.jspdf.jsPDF) {
      throw new Error('Pustaka jsPDF belum siap. Periksa koneksi internet.');
    }

    var events = options.events || [];
    var monthStr = options.month || U.getCurrentMonthWib();
    var placeLabel = options.placeLabel || 'Semua Tempat';
    var printedBy = options.printedBy || '-';
    var monthLabel = U.formatMonthLabel(monthStr);

    var jsPDF = global.jspdf.jsPDF;
    var doc = new jsPDF({
      orientation: 'landscape',
      unit: 'mm',
      format: 'a4'
    });

    var pageWidth = doc.internal.pageSize.getWidth();   // 297 mm
    var pageHeight = doc.internal.pageSize.getHeight(); // 210 mm
    var marginX = 14;

    // Header banner hijau Pareanom
    doc.setFillColor(15, 76, 58); // #0F4C3A
    doc.rect(0, 0, pageWidth, 30, 'F');
    // Garis aksen emas resmi
    doc.setFillColor(211, 188, 95); // #D3BC5F
    doc.rect(0, 30, pageWidth, 1.4, 'F');

    var logo = await loadLogoAsPngDataUrl('./assets/img/logo-mangkunegaran.svg');
    var textStartX = marginX;
    if (logo && logo.dataUrl) {
      var logoH = 19;
      var logoW = logoH * logo.ratio;
      doc.addImage(logo.dataUrl, 'PNG', marginX, 5.5, logoW, logoH);
      textStartX = marginX + logoW + 6;
    }

    doc.setTextColor(211, 188, 95);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.text('PURA MANGKUNEGARAN · SURAKARTA', textStartX, 12);

    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    doc.text('LAPORAN JADWAL ACARA BULANAN', textStartX, 20.5);

    doc.setTextColor(230, 211, 154);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.text('Periode: ' + monthLabel + '   |   Filter Tempat: ' + placeLabel, textStartX, 26.2);

    // Waktu cetak di kanan atas
    var printedAt = U.formatLiveClockWib(U.getNowMs());
    doc.setTextColor(230, 238, 234);
    doc.setFontSize(8.2);
    doc.text('Dicetak: ' + printedAt, pageWidth - marginX, 12, { align: 'right' });
    doc.text('Total Acara: ' + events.length, pageWidth - marginX, 18, { align: 'right' });

    // Siapkan baris tabel kronologis
    var rows = events.map(function (ev, idx) {
      var tglText = U.formatRentangTanggal(ev.tanggal_mulai, ev.tanggal_selesai, false);
      var jamText = ev.is_full_day ? 'Sehari Penuh' : (ev.jam_mulai + '–' + ev.jam_selesai);
      var jmlText = ev.jenis_peserta === 'Undangan' && ev.jumlah_peserta ? String(ev.jumlah_peserta) : '-';
      return [
        String(idx + 1),
        tglText,
        jamText,
        ev.nama_tempat || '-',
        ev.nama_acara || '-',
        ev.jenis_peserta || '-',
        jmlText,
        ev.penanggung_jawab || '-',
        ev.cp || '-'
      ];
    });

    if (rows.length === 0) {
      doc.setTextColor(92, 107, 99);
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(11);
      doc.text('Tidak ada jadwal acara pada periode dan filter tempat yang dipilih.', pageWidth / 2, 62, { align: 'center' });
    } else {
      doc.autoTable({
        startY: 38,
        margin: { left: marginX, right: marginX, bottom: 18 },
        head: [[
          'No',
          'Tanggal',
          'Jam (WIB)',
          'Tempat',
          'Nama Acara',
          'Peserta',
          'Jml',
          'Penanggung Jawab',
          'CP'
        ]],
        body: rows,
        theme: 'grid',
        styles: {
          font: 'helvetica',
          fontSize: 8.3,
          cellPadding: 2.6,
          textColor: [30, 41, 36],
          lineColor: [222, 216, 200],
          lineWidth: 0.2,
          valign: 'middle'
        },
        headStyles: {
          fillColor: [15, 76, 58],
          textColor: [255, 255, 255],
          fontStyle: 'bold',
          fontSize: 8.3,
          halign: 'left'
        },
        alternateRowStyles: {
          fillColor: [250, 247, 240]
        },
        columnStyles: {
          0: { cellWidth: 10, halign: 'center' },
          1: { cellWidth: 32 },
          2: { cellWidth: 25, halign: 'center' },
          3: { cellWidth: 32 },
          4: { cellWidth: 66 },
          5: { cellWidth: 22, halign: 'center' },
          6: { cellWidth: 14, halign: 'center' },
          7: { cellWidth: 38 },
          8: { cellWidth: 30 }
        }
      });
    }

    // Footer nomor halaman & nama pencetak
    var totalPages = doc.internal.getNumberOfPages();
    for (var pg = 1; pg <= totalPages; pg++) {
      doc.setPage(pg);
      doc.setDrawColor(211, 188, 95);
      doc.setLineWidth(0.3);
      doc.line(marginX, pageHeight - 12, pageWidth - marginX, pageHeight - 12);

      doc.setTextColor(92, 107, 99);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.text(
        'Dokumen internal Pura Mangkunegaran · Dicetak oleh: ' + printedBy,
        marginX,
        pageHeight - 7.5
      );
      doc.text(
        'Halaman ' + pg + ' dari ' + totalPages,
        pageWidth - marginX,
        pageHeight - 7.5,
        { align: 'right' }
      );
    }

    var safePlace = placeLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'semua-tempat';
    var filename = 'Jadwal-Mangkunegaran-' + monthStr + '-' + safePlace + '.pdf';
    doc.save(filename);
    return filename;
  }

  global.MN_PDF = {
    generateMonthlyPdf: generateMonthlyPdf
  };
})(window);
