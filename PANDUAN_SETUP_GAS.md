# Panduan Setup Google Spreadsheet & Apps Script (GAS)

Panduan singkat ini membantu Mas Bos memasang backend **Sistem Penjadwalan & Informasi Acara Pura Mangkunegaran** secara aman di akun Google pribadi.

---

## 1. Buat Google Spreadsheet Privat
1. Buka Google Drive / Google Sheets → buat Spreadsheet baru (beri nama mis. **`Database Jadwal Pura Mangkunegaran`**).
2. Pastikan pengaturan **Share / Bagikan** tetap **Restricted (Privat)** — **jangan** dibuka ke *"Anyone with the link"*.

## 2. Pasang 4 File Google Apps Script
1. Di Spreadsheet tersebut, klik menu **Extensions → Apps Script**.
2. Hapus isi file default `Code.gs`, lalu salin isi dari file lokal berikut:
   - [Code.gs](file:///home/jemprot/ProductJP/Mangkunegaran/gas/Code.gs) → tempel ke `Code.gs`.
   - Buat file baru bernama **`Auth`** (`+ → Script`) → tempel isi [Auth.gs](file:///home/jemprot/ProductJP/Mangkunegaran/gas/Auth.gs).
   - Buat file baru bernama **`Schedule`** → tempel isi [Schedule.gs](file:///home/jemprot/ProductJP/Mangkunegaran/gas/Schedule.gs).
   - Buat file baru bernama **`AdminMenu`** → tempel isi [AdminMenu.gs](file:///home/jemprot/ProductJP/Mangkunegaran/gas/AdminMenu.gs).
3. Klik ikon **Save (Ctrl+S)**.
4. Pastikan **Project Settings → Time zone** diatur ke **`(GMT+07:00) Western Indonesia Time — Jakarta`**.

## 3. Jalankan Setup Awal lewat Menu Spreadsheet
1. Muat ulang (*refresh*) tab **Google Spreadsheet**.
2. Tunggu beberapa detik hingga muncul menu baru di toolbar atas: **`🔐 Mangkunegaran Security`**.
3. Klik **`🔐 Mangkunegaran Security → ⚙️ Setup Awal Database & Secret Key`**.
4. Bila muncul permintaan otorisasi Google pertama kali → klik **Continue → pilih akun Google → Advanced → Go to ... (unsafe) → Allow** (aman karena skrip milik Mas Bos sendiri).
5. Klik kembali **`⚙️ Setup Awal Database & Secret Key`**. Skrip akan otomatis:
   - Membuat 5 sheet (`Places`, `Events`, `Users`, `Sessions`, `AuditLog`) dengan header berformat teks aman.
   - Membuat `PEPPER` rahasia terpisah di `ScriptProperties`.
   - Menambahkan 4 tempat awal (*Pendopo Ageng*, *Pamedan*, *Pracima Tuin*, *Pringgitan*).
   - Menawarkan pembuatan akun **`Super Admin`** pertama langsung lewat dialog popup.

> **Cara Reset / Set Password Kapan Saja (Tanpa Edit Kode):**  
> Cukup buka Spreadsheet → klik **`🔐 Mangkunegaran Security`** → pilih:
> - `🔑 Reset / Set Password Super Admin`
> - `🔑 Reset / Set Password Admin`
> - `🔑 Reset / Set Password View Only`  
> Masukkan **username** dan **password baru** (minimal 8 karakter). Password otomatis di-hash 1-arah, kunci lockout dibuka, dan sesi login lama langsung dicabut.

## 4. Deploy Web App GAS
1. Kembali ke tab **Apps Script Editor**.
2. Klik **Deploy → New deployment**.
3. Pilih tipe: **Web app**.
4. Isi konfigurasi **persis seperti ini**:
   - **Execute as:** `Me` *(akun Google Mas Bos)*
   - **Who has access:** `Anyone` *(aman — endpoint tidak mengembalikan data apa pun tanpa token login valid)*
5. Klik **Deploy** → salin **Web App URL** yang berakhiran `/exec`.

## 5. Hubungkan ke Frontend Lokal
1. Buka file [config.js](file:///home/jemprot/ProductJP/Mangkunegaran/assets/js/config.js).
2. Ganti `'PASTE_URL_WEB_APP_GAS_DISINI'` dengan URL Web App GAS milik Mas Bos:
   ```js
   GAS_WEB_APP_URL: 'https://script.google.com/macros/s/AKfycb.../exec',
   ```
3. Jalankan pratinjau lokal (atau deploy ke GitHub Pages `jemprot-lab` setelah Mas Bos siap).

## 6. Pembaruan Kode GAS (Jika Suatu Saat Ada Edit)
Setiap kali mengubah file `.gs`, klik **Deploy → Manage deployments → Edit (ikon pensil) → Version: New version → Deploy** agar URL `/exec` tetap sama dan memakai versi terbaru.
