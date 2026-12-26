# Blueprint Arsitektur: Sistem Penjadwalan & Informasi Acara Pura Mangkunegaran (MN)

> **Status Dokumen:** Draf Final Hasil `/grill-me` — Menunggu Persetujuan Mas Bos sebelum Implementasi  
> **Tanggal:** 25 Desember 2026  
> **Zona Waktu Acuan:** WIB (`Asia/Jakarta`, UTC+7)  
> **Rencana Repositori / Hosting:** GitHub Pages (rencana akun GitHub: `jemprot-lab` — wajib konfirmasi ulang sebelum *push*)

---

## 1. Konsep & Ruang Lingkup

Aplikasi web untuk mengelola, memantau, dan menjadwalkan berbagai acara pada tiap ruang/tempat di **Pura Mangkunegaran (MN)** (contoh: *Pendopo Ageng*, *Pamedan*, *Pracima Tuin*, *Pringgitan*, dll.) agar **tidak terjadi benturan jadwal pada satu tempat yang sama**, sekaligus menyajikan informasi status acara secara informatif dan *real-time*.

### Tujuan Utama
1. **Anti-Bentrok Terjamin:** Validasi server-side dengan `LockService` memastikan dua acara tidak dapat saling tumpang tindih pada satu tempat yang sama (termasuk saat dua admin menyimpan secara bersamaan).
2. **Pemisahan Pengaturan Tempat & Agenda:** Menu **Pengaturan Tempat** (CRUD tempat acara) berdiri sendiri terpisah dari menu **Agenda MN**; daftar tempat berstatus `aktif` otomatis menjadi opsi *dropdown* saat input agenda.
3. **Status Live & Dua Sudut Pandang:**
   - **View Per Tempat:** Menampilkan kartu per tempat dengan indikator live **"Sedang Berlangsung"** (beserta jam selesai/sisa waktu) dan acara mendatang. Acara yang sudah selesai **otomatis hilang** dari View Per Tempat.
   - **View Kalender (Per Tanggal):** Menampilkan seluruh jadwal dalam format kalender bulanan dengan warna penanda per tempat. Acara yang sudah selesai **tetap tampil** sebagai arsip/histori di View Kalender.
4. **Zero Public Access & Keamanan Tinggi:** Seluruh data hanya dapat diakses setelah login. Tidak ada data yang dikembalikan oleh server tanpa token sesi valid dan verifikasi *role* di sisi server.
5. **Laporan PDF Bulanan Khusus Admin:** Unduhan laporan tabel kronologis A4 ber-kop Pura Mangkunegaran dengan filter Semua Tempat / Per Tempat khusus pada halaman `abdidalem.html`.

---

## 2. Arsitektur & Technology Stack

### 2.1 Arsitektur Sistem

```mermaid
flowchart LR
    subgraph Client["Frontend (GitHub Pages - jemprot-lab)"]
        IDX["index.html (Login + Role: view_only)"]
        ADM["abdidalem.html (Login + Role: admin / super_admin)"]
    end

    subgraph Backend["Google Apps Script (Container-Bound Web App)"]
        API["doPost HTTPS API (JSON via text/plain)"]
        AUTH["Auth, Hash, RBAC & Session Validator"]
        LOCK["LockService & Anti-Bentrok Engine"]
        MENU["Custom Menu Spreadsheet (onOpen)"]
    end

    subgraph DB["Google Spreadsheet (Privat / Restricted)"]
        P["Sheet: Places"]
        E["Sheet: Events"]
        U["Sheet: Users"]
        S["Sheet: Sessions"]
        A["Sheet: AuditLog"]
        PROPS["ScriptProperties (Secret Pepper)"]
    end

    IDX -->|"POST + Session Token"| API
    ADM -->|"POST + Session Token"| API
    API --> AUTH
    AUTH --> PROPS
    AUTH --> U
    AUTH --> S
    AUTH --> LOCK
    LOCK --> P
    LOCK --> E
    AUTH --> A
    MENU -->|"Owner Google Only"| U
    MENU --> PROPS
    MENU --> S
```

### 2.2 Pilihan Teknologi

| Komponen | Teknologi | Alasan Pemilihan |
|---|---|---|
| **Frontend Structure** | Static HTML5 + Vanilla JavaScript (ES6 Modular) | Tanpa *build step* (`npm build`), ringan, mudah dirawat, langsung jalan di GitHub Pages. |
| **Styling** | Tailwind CSS (CDN) + Custom CSS Tema Pareanom | Cepat, konsisten, responsif (HP, tablet, desktop, layar monitor). |
| **Animasi & Loading UX** | **Motion** (CDN) | Animasi transisi tab, modal, dan kartu yang halus & ringan *(tanpa Skeleton Loading, tanpa GSAP+ScrollTrigger, dan tanpa Lenis)*. |
| **PDF Generator** | `jsPDF` + `jsPDF-AutoTable` (CDN) | Generate laporan tabel kronologis A4 langsung di browser `abdidalem.html` dengan cepat dan rapi. |
| **Backend API** | Google Apps Script (Container-Bound Web App) | Terhubung langsung ke Spreadsheet, mendukung *custom menu* toolbar untuk reset password darurat, `Execute as: Me`. |
| **Database** | Google Spreadsheet (Akses: **Privat / Restricted**) | Tidak dapat dibaca publik secara langsung; seluruh akses baca/tulis wajib melewati API GAS. |
| **Secret Storage** | `PropertiesService.getScriptProperties()` | Menyimpan `PEPPER` rahasia terpisah dari file Spreadsheet. |
| **Session Cache** | `CacheService.getScriptCache()` + fallback Sheet `Sessions` | Validasi token cepat sekaligus tetap konsisten saat cache kadaluarsa/reset. |

### 2.3 Pemisahan Dua Halaman Utama
1. **`index.html` — Portal Informasi (`view_only`)**
   - Wajib login sebelum menampilkan data apa pun.
   - Jika pengguna `admin` atau `super_admin` login di `index.html`, sistem otomatis mengarahkan ke `abdidalem.html` (atau menyediakan tombol langsung menuju dashboard admin).
   - Hanya menampilkan **View Per Tempat** & **View Kalender** dengan informasi terbatas (**Nama Acara, Tempat, Tanggal, Jam/Full Day, Jenis Peserta: `Umum`/`Undangan`**).
   - Tidak menampilkan Nama PJ, Nomor HP/CP, Jumlah Peserta Undangan, tidak ada tombol edit, dan tidak ada Download PDF.
2. **`abdidalem.html` — Dashboard Operasional (`admin` & `super_admin`)**
   - Wajib login; akun `view_only` yang mencoba masuk otomatis ditolak dan diarahkan kembali ke `index.html`.
   - Menampilkan menu terpisah:
     - **Beranda / View Per Tempat** (dengan status live & info lengkap).
     - **Kalender Bulanan** (acara selesai tetap tampil, klik acara untuk detail lengkap / edit).
     - **Agenda MN** (CRUD acara, filter pencarian, & deteksi anti-bentrok).
     - **Pengaturan Tempat** (CRUD master tempat acara — dipisah dari Agenda MN).
     - **Laporan PDF** (Download PDF bulanan format tabel kronologis A4 + filter Semua Tempat / Per Tempat).
     - **Pengaturan Akun Saya** (Ganti password sendiri — khusus `admin`; **tidak tersedia** untuk mengubah password `super_admin` dari web).
     - **Kelola Akun** *(khusus `super_admin`)* — daftar akun `admin` & `view_only`, tambah, ubah status, hapus, reset/ganti password ke password baru.
     - **Audit Log & Sesi Aktif** *(khusus `super_admin`)* — pantau riwayat aksi dan cabut sesi aktif.

---

## 3. Zero Public Access & Matriks Hak Akses (RBAC 3 Role)

Seluruh otorisasi diverifikasi **ulang di sisi server GAS** pada setiap panggilan API (keamanan tidak pernah bergantung pada penyembunyian tombol di HTML/JS).

| Fitur / Akses | `view_only` | `admin` | `super_admin` |
|---|:---:|:---:|:---:|
| Akses tanpa login (Publik) | Ditolak | Ditolak | Ditolak |
| Halaman utama | `index.html` | `abdidalem.html` | `abdidalem.html` |
| View Per Tempat (acara selesai hilang, status live) | Ya | Ya | Ya |
| View Kalender (acara selesai tetap tampil) | Ya | Ya | Ya |
| Lihat Jenis Peserta (`Umum` / `Undangan`) | Ya | Ya | Ya |
| Lihat Nama PJ, Nomor HP/CP, Jumlah Peserta Undangan | **Tidak** *(disaring server)* | Ya | Ya |
| CRUD Agenda MN (Tambah, Edit, Hapus Acara) | Tidak | Ya | Ya |
| CRUD Pengaturan Tempat (Menu terpisah) | Tidak | Ya | Ya |
| Download PDF Bulanan (A4 Tabel Kronologis, data lengkap) | Tidak | Ya | Ya |
| Ganti password sendiri lewat web | Tidak *(reset via Super Admin/GAS)* | Ya | **Tidak** *(wajib via GAS)* |
| Lihat daftar akun `admin` & `view_only` (username, role, status) | Tidak | Tidak | Ya |
| Tambah / ubah status / hapus akun `admin` & `view_only` | Tidak | Tidak | Ya |
| Reset / ganti password akun `admin` & `view_only` | Tidak | Tidak | Ya *(hash 1-arah)* |
| Lihat Audit Log & cabut sesi aktif | Tidak | Tidak | Ya |
| Reset / ganti password `super_admin` | Tidak | Tidak | **Khusus via Spreadsheet / GAS** |

> **Catatan Pemangkasan Data (Server-Side Data Filtering):**  
> Untuk role `view_only`, fungsi API GAS secara eksplisit hanya membentuk objek `{ id_acara, id_tempat, nama_tempat, warna, nama_acara, tanggal_mulai, tanggal_selesai, is_full_day, jam_mulai, jam_selesai, jenis_peserta }`. Kolom `penanggung_jawab`, `cp`, `jumlah_peserta`, `created_by`, dan `updated_by` **tidak pernah dikirim** ke jaringan browser `index.html`.

---

## 4. Arsitektur Keamanan Anti-Retas & Pemulihan Password

### 4.1 Mekanisme Autentikasi & Token

```mermaid
sequenceDiagram
    participant U as "Browser (index / abdidalem)"
    participant G as "GAS Web App (doPost)"
    participant C as "CacheService & Sheet Sessions"
    participant DB as "Sheet Users & ScriptProperties"

    U->>G: "POST { action: 'auth.login', username, password }"
    G->>DB: "Cek locked_until & status akun"
    G->>DB: "Verifikasi Iterative HMAC-SHA256(salt + password, PEPPER)"
    alt Login Gagal
        G->>DB: "Tambah failed_attempts (5x gagal -> kunci 15 menit)"
        G-->>U: "HTTP 200 { ok: false, message: 'Username atau password salah.' }"
    else Login Sukses
        G->>G: "Buat token acak kriptografis 256-bit"
        G->>C: "Simpan SHA-256(token), idle 45m, max 8j"
        G-->>U: "HTTP 200 { ok: true, token, user: { username, nama_lengkap, role, must_change_password } }"
        U->>U: "Simpan token di sessionStorage (bukan localStorage)"
    end

    U->>G: "POST { action: 'events.list', token, ... }"
    G->>C: "Hash token & cocokkan sesi aktif (revoked=false, belum expired)"
    G->>G: "Cek RBAC role & saring field sensitif bila view_only"
    G-->>U: "Data terfilter sesuai role"
```

### 4.2 Lapisan Pertahanan Utama
1. **Hash Password 1-Arah Berlapis (Salted Iterative HMAC-SHA256 + Pepper):**
   - Setiap akun memiliki `password_salt` acak unik.
   - Hash dihitung secara iteratif (misal 1.000+ putaran `Utilities.computeHmacSha256Signature`) menggunakan `PEPPER` rahasia yang disimpan **terpisah di `ScriptProperties`** (tidak berada di dalam file Spreadsheet).
   - Password asli **tidak pernah disimpan** dan tidak bisa dibaca balik oleh siapa pun (termasuk Super Admin).
2. **Token Sesi 256-bit (Disimpan Sebagai Hash di Server):**
   - Token dibuat dari entropi acak tinggi (`Utilities.getUuid()` berlapis + salt timestamp + SHA-256).
   - Di server (`CacheService` & sheet `Sessions`), yang disimpan adalah **SHA-256 hash dari token**, bukan token mentahnya.
   - Di browser, token hanya disimpan di **`sessionStorage`** (otomatis hilang saat tab ditutup, meminimalkan risiko persistensi dibanding `localStorage`).
   - **Sliding Idle Timeout:** `45 menit` tidak ada aktivitas → otomatis logout.
   - **Max Session Lifetime:** `8 jam` sejak login → wajib login ulang.
   - Saat logout, reset password, atau dinonaktifkan, token langsung ditandai `revoked = true` dan dihapus dari cache.
3. **Semua Request via HTTPS `POST` (Anti-Bocor URL):**
   - Menggunakan `Content-Type: text/plain;charset=utf-8` agar terhindar dari hambatan *CORS preflight* di Google Apps Script.
   - Token **tidak pernah** dikirim lewat query parameter URL (`GET ?token=...`), sehingga aman dari kebocoran *browser history*, *referer*, maupun *server access log*.
4. **Anti-Brute Force (Account Lockout):**
   - Salah password **5 kali berturut-turut** otomatis mengunci akun selama **15 menit** (`locked_until`).
   - Pesan kesalahan login dibuat generik: *"Username atau password salah."* (tidak membocorkan apakah username terdaftar).
5. **Anti-Race Condition (`LockService`):**
   - Setiap aksi tambah/edit/hapus jadwal memakai `LockService.getScriptLock()` dengan timeout `15.000 ms` sebelum membaca ulang jadwal & melakukan pengecekan bentrok.
6. **Anti-XSS & Validasi Input:**
   - Semua data yang berasal dari server/user wajib dirender ke DOM menggunakan `textContent` atau fungsi `escapeHtml()` yang ketat — tidak pernah merangkai input user mentah ke `innerHTML`.
   - Validasi format tanggal, jam, `id_tempat`, panjang teks, dan nilai `enum` dilakukan di frontend dan divalidasi ulang di server GAS.
7. **Pembatasan Password `super_admin`:**
   - Endpoint API web secara eksplisit **menolak** permintaan ubah/reset password untuk akun ber-role `super_admin`. Perubahan/reset hanya bisa dilakukan oleh pemilik akun Google langsung dari Google Spreadsheet / GAS.

### 4.3 Custom Menu Google Spreadsheet (`🔐 Mangkunegaran Security`)

Melalui fungsi `onOpen()` pada Container-Bound GAS (hanya terlihat dan dapat dijalankan oleh pemilik/editor akun Google yang terlindungi 2FA), tersedia menu khusus di bilah atas Spreadsheet:

| Menu Item | Fungsi |
|---|---|
| `⚙️ Setup Awal Database & Secret Key` | Membuat 5 sheet beserta header, membuat `PEPPER` acak di `ScriptProperties` jika belum ada, dan memandu pembuatan akun `super_admin` awal. |
| `🔑 Reset / Set Password Super Admin` | Membuka dialog popup input **username** & **password baru** → validasi kekuatan → hash (salt + pepper) → perbarui/buat akun `super_admin` → buka lockout → cabut sesi lama. |
| `🔑 Reset / Set Password Admin` | Membuka dialog popup input **username** & **password baru** → hash → perbarui akun `admin` → buka lockout → cabut sesi lama. |
| `🔑 Reset / Set Password View Only` | Membuka dialog popup input **username** & **password baru** → hash → perbarui akun `view_only` → buka lockout → cabut sesi lama. |
| `🔓 Buka Kunci Akun (Unlock)` | Meminta username lalu mereset `failed_attempts = 0` dan mengosongkan `locked_until`. |
| `🚫 Cabut Semua Sesi Aktif` | Menandai seluruh baris `Sessions` menjadi `revoked = true` dan mengosongkan `CacheService` (memaksa semua perangkat login ulang). |

> **Cadangan Darurat GAS Editor:** Selain *custom menu* popup di atas, disediakan juga fungsi internal (tidak diekspos ke `doPost`/`doGet`) yang dapat dijalankan langsung dari menu **Run** di Apps Script Editor bila suatu saat seluruh akun lupa password atau mengalami kendala UI.

---

## 5. Skema Database Google Spreadsheet (5 Sheet)

File Spreadsheet wajib diatur **Restricted (Privat)**. Seluruh tanggal disimpan dalam format teks ISO `YYYY-MM-DD`, jam dalam format `HH:mm` (24 jam), dan timestamp dalam ISO-8601 WIB (`+07:00`).

### 5.1 Sheet `Places` (Master Tempat Acara)
| Kolom | Tipe / Format | Keterangan |
|---|---|---|
| `id_tempat` | String (UUID/kode) | Primary Key, contoh: `PLC-001` |
| `nama_tempat` | String | Contoh: `Pendopo Ageng`, `Pamedan`, `Pracima Tuin`, `Pringgitan` |
| `warna` | String (Hex) | Warna penanda di Kalender & badge tempat, contoh: `#0F5132` |
| `status` | Enum | `aktif` atau `nonaktif` |
| `created_at` | ISO Timestamp | Waktu pembuatan |
| `updated_at` | ISO Timestamp | Waktu pembaruan terakhir |

**Aturan Integritas Tempat:**
- Menu **Pengaturan Tempat** terpisah dari menu **Agenda MN**.
- *Dropdown* pilihan tempat pada form input **Agenda MN** hanya menampilkan tempat berstatus `aktif`.
- **Proteksi Histori:** Jika tempat dinonaktifkan, acara yang sudah tercatat **tidak hilang** dari View Kalender. Penghapusan permanen (`delete`) ditolak server apabila masih ada acara mendatang di tempat tersebut (arahkan admin untuk mengubah status menjadi `nonaktif`); untuk acara lampau, nama tempat tetap aman karena tersimpan di kolom `nama_tempat_snapshot` pada sheet `Events`.

### 5.2 Sheet `Events` (Agenda / Jadwal Acara MN)
| Kolom | Tipe / Format | Keterangan |
|---|---|---|
| `id_acara` | String (UUID/kode) | Primary Key, contoh: `EVT-20261225-XXXX` |
| `id_tempat` | String (FK) | Referensi ke `Places.id_tempat` |
| `nama_tempat_snapshot` | String | Salinan nama tempat saat disimpan (menjaga histori kalender) |
| `nama_acara` | String | Judul/nama acara |
| `tanggal_mulai` | `YYYY-MM-DD` | Wajib |
| `tanggal_selesai` | `YYYY-MM-DD` | Opsional; jika kosong otomatis sama dengan `tanggal_mulai` |
| `is_full_day` | Boolean (`TRUE`/`FALSE`) | Otomatis `TRUE` jika jam mulai & selesai tidak diisi |
| `jam_mulai` | `HH:mm` / kosong | Kosong bila `is_full_day = TRUE` |
| `jam_selesai` | `HH:mm` / kosong | Kosong bila `is_full_day = TRUE` |
| `penanggung_jawab` | String | Wajib di admin *(tidak dikirim ke `view_only`)* |
| `cp` | String | Kontak / Nomor HP PJ *(tidak dikirim ke `view_only`)* |
| `jenis_peserta` | Enum | `Umum` atau `Undangan` |
| `jumlah_peserta` | Number / kosong | Wajib muncul & diisi `> 0` jika `jenis_peserta = 'Undangan'` *(tidak dikirim ke `view_only`)* |
| `created_by` | String | Username pembuat *(tidak dikirim ke `view_only`)* |
| `updated_by` | String | Username pengubah terakhir *(tidak dikirim ke `view_only`)* |
| `created_at` | ISO Timestamp | Waktu pembuatan |
| `updated_at` | ISO Timestamp | Waktu pembaruan terakhir |

### 5.3 Sheet `Users` (Akun Pengguna)
| Kolom | Tipe / Format | Keterangan |
|---|---|---|
| `id_user` | String | Primary Key, contoh: `USR-001` |
| `username` | String (unik, lowercase) | Digunakan untuk login (case-insensitive) |
| `nama_lengkap` | String | Nama tampilan pengguna |
| `role` | Enum | `super_admin`, `admin`, atau `view_only` |
| `password_salt` | String (hex/base64) | Salt acak unik per pengguna |
| `password_hash` | String (hex) | Hasil hash 1-arah iterative HMAC-SHA256 + `PEPPER` |
| `status` | Enum | `aktif` atau `nonaktif` |
| `must_change_password` | Boolean (`TRUE`/`FALSE`) | Memaksa `admin` mengganti password saat login berikutnya setelah direset |
| `failed_attempts` | Number | Hitungan gagal login berturut-turut (reset ke `0` saat sukses) |
| `locked_until` | ISO Timestamp / kosong | Batas waktu kunci akun (15 menit setelah 5x gagal) |
| `created_at` | ISO Timestamp | Waktu pembuatan |
| `updated_at` | ISO Timestamp | Waktu pembaruan terakhir |

### 5.4 Sheet `Sessions` (Sesi Login Aktif)
| Kolom | Tipe / Format | Keterangan |
|---|---|---|
| `token_hash` | String (SHA-256 hex) | Primary Key (token mentah **tidak** disimpan) |
| `id_user` | String (FK) | Referensi ke `Users.id_user` |
| `username` | String | Username pemilik sesi |
| `role` | Enum | Role saat sesi dibuat |
| `created_at` | ISO Timestamp | Awal login |
| `last_active_at` | ISO Timestamp | Diperbarui untuk *sliding idle timeout* 45 menit |
| `expires_at` | ISO Timestamp | Batas maksimum 8 jam sejak login |
| `revoked` | Boolean (`TRUE`/`FALSE`) | `TRUE` bila logout / dicabut / password direset |

### 5.5 Sheet `AuditLog` (Jejak Aktivitas)
| Kolom | Tipe / Format | Keterangan |
|---|---|---|
| `id_log` | String | Primary Key |
| `timestamp` | ISO Timestamp | Waktu WIB kejadian |
| `username` | String | Pelaku aksi (atau `system_gas` dari menu Spreadsheet) |
| `role` | String | Role pelaku |
| `action` | String | Contoh: `auth.login`, `events.create`, `places.delete`, `users.reset_password` |
| `target_type` | String | `event`, `place`, `user`, `session`, `auth` |
| `target_id` | String | ID objek yang dikenai aksi |
| `detail` | String | Ringkasan perubahan *(tanpa pernah mencatat password/token)* |

---

## 6. Aturan Jadwal, Multi-Hari, Full Day, & Algoritma Anti-Bentrok

### 6.1 Validasi Input Acara
1. `tanggal_selesai` bersifat **opsional**; jika kosong, otomatis diisi sama dengan `tanggal_mulai` (acara 1 hari). Jika diisi, wajib `tanggal_selesai >= tanggal_mulai`.
2. **Aturan Jam / Full Day:**
   - Jika `jam_mulai` **dan** `jam_selesai` keduanya kosong → otomatis `is_full_day = TRUE`, interval efektif dianggap **`00:00` s.d. `23:59`** (memblokir penuh seluruh hari pada rentang tanggal tersebut di tempat itu).
   - Jika salah satu saja yang diisi → ditolak dengan pesan validasi yang jelas (harus diisi keduanya atau dikosongkan keduanya).
   - Jika keduanya diisi dan acara **1 hari** (`tanggal_mulai === tanggal_selesai`) → wajib `jam_selesai > jam_mulai`.
3. **Peserta Acara:**
   - Pilihan wajib: `Umum` atau `Undangan`.
   - Jika `Undangan` → kolom **Jumlah Peserta** otomatis muncul dan wajib bernilai bilangan bulat `> 0`.
   - Jika `Umum` → kolom Jumlah Peserta disembunyikan dan dikosongkan di database.

### 6.2 Algoritma Anti-Bentrok (Per Tempat)
Untuk mencegah bentrok pada **`id_tempat` yang sama**, setiap acara dinormalisasi ke rentang menit epoch WIB `[startEpoch, endEpoch]` *(ketika mode edit, abaikan baris dengan `id_acara` yang sedang diedit)*:

- **Konversi Rentang Waktu:**
  - Jika `is_full_day = TRUE`:
    - `startEpoch` = `tanggal_mulai` pukul `00:00:00` WIB
    - `endEpoch` = `tanggal_selesai` pukul `24:00:00` WIB *(tepat tengah malam akhir hari)*
  - Jika memiliki jam spesifik (`is_full_day = FALSE`):
    - **Acara 1 hari:** `[tanggal_mulai jam_mulai, tanggal_mulai jam_selesai]`.
    - **Acara multi-hari:** `[tanggal_mulai jam_mulai, tanggal_selesai jam_selesai]` (seluruh blok waktu dari mulai hari pertama hingga selesai hari terakhir di tempat tersebut dipesan penuh).
    - Jika `tanggal_selesai > tanggal_mulai` dan jam diisi, validasi juga memastikan rentang valid (`endEpoch > startEpoch`).

- **Rumus Deteksi Bentrok (Half-Open Interval):**
  ```javascript
  const isConflict = (startA < endB) && (startB < endA);
  ```
  - **Contoh Diperbolehkan:** Acara A `08:00–12:00` dan Acara B `12:00–15:00` di Pendopo Ageng → `08:00 < 15:00` (true), namun `12:00 < 12:00` (false) → **TIDAK bentrok**.
  - **Contoh Ditolak:** Acara A *Full Day* `2026-12-30` dan Acara B `10:00–12:00` di tanggal yang sama & tempat yang sama → **BENTROK**.
  - **Contoh Ditolak:** Acara A `2026-12-28` s.d. `2026-12-30` (multi-hari) dan Acara B `2026-12-29` di tempat yang sama → **BENTROK**.
  - **Tempat Berbeda:** Acara pada tanggal & jam sama di `Pendopo Ageng` dan `Pamedan` → **Diperbolehkan**.

- Ketika bentrok terdeteksi, API GAS mengembalikan pesan informatif yang menyebutkan **nama acara & jam acara yang bertabrakan** agar admin mudah menyesuaikan jadwal.

### 6.3 Logika Status Live & Aturan Tampil (WIB)
Berdasarkan waktu `now` WIB (`Asia/Jakarta`):
- **`sedang_berlangsung`**: `startEpoch <= now < endEpoch` → Tampil paling atas dengan badge **"● Sedang Berlangsung"** (indikator titik hijau/emas berdenyut halus) + estimasi sisa waktu/jam selesai.
- **`segera_dimulai`**: `0 < (startEpoch - now) <= 60 menit` → Tampil dengan badge emas hangat **"Segera Dimulai"** + hitung mundur menit (misal: *"Dalam 25 menit"*).
- **Acara terjadwal lainnya** (`startEpoch - now > 60 menit`): Tetap tampil bersih di daftar jadwal tempat dengan tanggal & jam-nya, **tanpa** badge atau label **"Mendatang"**.
- **`selesai`**: `now >= endEpoch`:
  - **View Per Tempat:** **Otomatis hilang** dari daftar acara tempat tersebut (jika tidak ada acara aktif/terjadwal, kartu tempat tetap tampil rapi dengan keterangan *"Tidak ada acara berlangsung atau terjadwal berikutnya"*).
  - **View Kalender:** **Tetap tampil** dengan gaya visual sedikit meredup / label *"Selesai"* sebagai arsip riwayat jadwal.
- **Auto-Refresh Live:**
  - Evaluasi status waktu berjalan lokal setiap **30 detik** (memakai jam WIB yang tersinkron dengan `server_time` dari response GAS).
  - Tarik ulang data terbaru dari GAS secara berkala setiap **60 detik** (saat tab aktif / `document.visibilityState === 'visible'`) + tombol **Refresh Manual**.

---

## 7. Kontrak API Google Apps Script (`doPost`)

Semua permintaan dikirim ke Web App URL GAS via **`POST`** dengan header `Content-Type: text/plain;charset=utf-8` dan body JSON `{ action, token, payload }`.

Format response standar:
```json
{
  "ok": true,
  "server_time": "2026-12-25T20:45:00+07:00",
  "data": {},
  "error": null
}
```
Kode error standar (`error.code`): `UNAUTHORIZED`, `SESSION_EXPIRED`, `FORBIDDEN`, `VALIDATION_ERROR`, `CONFLICT`, `NOT_FOUND`, `LOCKED`, `SERVER_BUSY`, `INTERNAL_ERROR`.

### Daftar Endpoint (`action`)

| Action | Role Diizinkan | Input `payload` | Output / Perilaku |
|---|---|---|---|
| `auth.login` | *(tanpa token)* | `{ username, password }` | Verifikasi hash & lockout; return `{ token, expires_at, user }`. |
| `auth.logout` | Semua role | `{}` | Revoke token di `CacheService` & sheet `Sessions`. |
| `auth.me` | Semua role | `{}` | Validasi token, perbarui `last_active_at`, return info user & `server_time`. |
| `auth.change_own_password` | **`admin` saja** | `{ current_password, new_password }` | Verifikasi password lama, update hash baru, set `must_change_password=false`, cabut sesi perangkat lain. *(Menolak `super_admin` & `view_only`.)* |
| `schedule.bootstrap` | Semua role | `{ month: "YYYY-MM" }` | Return daftar tempat + acara relevan untuk View Per Tempat & Kalender. **Tersaring otomatis** bila `view_only`. |
| `events.list` | Semua role | `{ month, id_tempat? }` | Return daftar acara (filter bulan/tempat). **Tanpa PJ/CP/Jumlah** bila `view_only`. |
| `events.create` | `admin`, `super_admin` | `{ id_tempat, nama_acara, tanggal_mulai, tanggal_selesai?, jam_mulai?, jam_selesai?, penanggung_jawab, cp, jenis_peserta, jumlah_peserta? }` | Lock → cek tempat aktif → cek anti-bentrok → simpan + AuditLog. |
| `events.update` | `admin`, `super_admin` | `{ id_acara, ...field }` | Lock → cek anti-bentrok (kecuali diri sendiri) → update + AuditLog. |
| `events.delete` | `admin`, `super_admin` | `{ id_acara }` | Lock → hapus acara → AuditLog. |
| `places.list` | Semua role | `{ include_inactive? }` | `view_only` hanya menerima tempat `aktif`; admin dapat meminta semua status. |
| `places.create` | `admin`, `super_admin` | `{ nama_tempat, warna, status }` | Validasi nama unik & hex warna → simpan + AuditLog. |
| `places.update` | `admin`, `super_admin` | `{ id_tempat, nama_tempat, warna, status }` | Update tempat + sinkron `nama_tempat_snapshot` untuk acara mendatang + AuditLog. |
| `places.delete` | `admin`, `super_admin` | `{ id_tempat }` | Tolak bila masih ada acara mendatang (sarankan nonaktifkan); hapus bila aman + AuditLog. |
| `users.list` | `super_admin` | `{}` | Return daftar akun `admin` & `view_only` (tanpa salt/hash). Akun `super_admin` tidak dapat diedit lewat sini. |
| `users.create` | `super_admin` | `{ username, nama_lengkap, role, password }` | `role` hanya boleh `admin` atau `view_only`. Hash password + AuditLog. |
| `users.update_status` | `super_admin` | `{ id_user, status }` | Aktifkan/nonaktifkan `admin` atau `view_only`. Bila dinonaktifkan, cabut semua sesinya. |
| `users.reset_password` | `super_admin` | `{ id_user, new_password }` | Khusus target `admin`/`view_only`. Hash 1-arah, buka lockout, cabut sesi lama, set `must_change_password=true` (untuk `admin`). |
| `users.delete` | `super_admin` | `{ id_user }` | Khusus target `admin`/`view_only`. Hapus akun + cabut semua sesinya + AuditLog. |
| `audit.list` | `super_admin` | `{ limit? }` | Return log aktivitas terbaru (default 100 baris terakhir). |
| `sessions.list` | `super_admin` | `{}` | Return daftar sesi aktif (tanpa `token_hash` penuh, hanya ID pendek/samaran). |
| `sessions.revoke` | `super_admin` | `{ session_ref }` | Cabut sesi aktif tertentu. |

> **Catatan:** Endpoint `doGet` hanya mengembalikan pesan JSON statis `{ ok: true, service: "Mangkunegaran Schedule API", message: "Use POST." }` tanpa data apa pun untuk kemudahan pengecekan deployment.

---

## 8. Desain Visual & UI/UX — Royal Heritage Mangkunegaran (Pareanom)

### 8.1 Palet Warna Khas Pareanom
| Peran Warna | Kode Hex | Penggunaan |
|---|---|---|
| **Hijau Pareanom Utama** | `#0F4C3A` | Header, navigasi aktif, tombol primer, aksen judul |
| **Hijau Zamrud Gelap** | `#093226` | Panel samping/login, hover tombol, border aksen dalam |
| **Emas Royal (Gold)** | `#D3BC5F` | Garis pemisah tipis, ikon kehormatan, aksen fokus, selaras dengan SVG logo resmi |
| **Emas Gelap (Aksen Teks)** | `#9E822B` | Teks/badge emas di atas latar krem gading agar kontras tetap tinggi (`Segera Dimulai`) |
| **Emas Lembut** | `#E6D39A` | Highlight halus pada header & tag aktif |
| **Krem Gading (Latar Utama)** | `#FAF7F0` | Latar belakang halaman yang hangat & nyaman dilihat lama |
| **Putih Bersih (Kartu)** | `#FFFFFF` | Permukaan kartu tempat, kalender, modal, dan form |
| **Teks Utama** | `#1E2924` | Kontras tinggi & tajam dibaca |
| **Teks Sekunder** | `#5C6B63` | Label jam, metadata, keterangan kosong |
| **Status Live (Berlangsung)** | `#15803D` / `#C8A24A` | Titik berdenyut halus & border kiri menyala |
| **Status Peringatan / Bentrok** | `#B42318` | Error validasi, peringatan tabrakan jadwal, tombol hapus |

### 8.2 Tipografi & Layout
- **Judul / Identitas:** Serif klasik elegan (Google Fonts: `Cormorant Garamond` atau `Playfair Display`) untuk tajuk *"Pura Mangkunegaran"* & nama tempat.
- **Isi / Data Jadwal:** Sans-serif modern jernih (Google Fonts: `Plus Jakarta Sans` atau `Inter`) dengan `tabular-nums` untuk tampilan jam & tanggal yang rapi sejajar.
- **Animasi (Motion):**
  - Transisi halus (*fade + subtle lift*) saat berpindah tab **View Per Tempat ↔ View Kalender**.
  - Animasi kemunculan modal detail/form dan *toast* notifikasi.
  - Tidak menggunakan Skeleton Loading, GSAP+ScrollTrigger, maupun Lenis sesuai pilihan Mas Bos (saat mengambil data dari GAS digunakan spinner minimalis bertema emas-hijau).
- **Format Laporan PDF Bulanan (`abdidalem.html`):**
  - Ukuran **A4 Landscape** (agar seluruh kolom lega & mudah dibaca).
  - Kop resmi sederhana: **Pura Mangkunegaran — Laporan Jadwal Acara Bulanan**, periode bulan/tahun, filter tempat, dan timestamp cetak WIB.
  - Kolom tabel kronologis: `No | Tanggal | Jam | Tempat | Nama Acara | Peserta | Jml | Penanggung Jawab | CP`.
  - Footer: nomor halaman & nama pencetak (`username`).
- **Aset Visual Resmi (`assets/img/`, sumber: `https://mangkunegaran.id/`):**
  - Disimpan secara lokal di dalam repositori agar pemuatan cepat, stabil tanpa ketergantungan hotlink eksternal, dan bebas kendala CORS saat merender logo ke kop laporan PDF via `jsPDF`.
  - `assets/img/logo-mangkunegaran.svg` (`83×56`, warna emas `#D3BC5F`) — logo bertumpuk untuk halaman login, favicon, dan kop laporan PDF.
  - `assets/img/logo-mangkunegaran-horizontal.svg` (`241×48`, emas `#D3BC5F` + teks `white`) — logo horizontal wajib di atas navbar hijau Pareanom `#0F4C3A`.
  - `assets/img/pendopo-ageng.jpg` (`2880×1476`, ~221 KB) — foto Pendhapa Ageng Pura Mangkunegaran untuk latar panel login & hero banner/header.
  - **Installable Web App Manifest (Point 7):** `manifest.json` (`index.html`) dan `manifest-admin.json` (`abdidalem.html`) dilengkapi ikon PNG resmi di atas latar `#0F4C3A` (`icon-192.png`, `icon-512.png`, `apple-touch-icon.png`) serta `viewport-fit=cover` & safe-area padding agar aplikasi dapat dipasang ke layar utama HP Android/iPhone.

---

## 9. Struktur Direktori Proyek

```text
/home/jemprot/ProductJP/Mangkunegaran/
├── BLUEPRINT.md                     # Dokumen arsitektur ini
├── PANDUAN_SETUP_GAS.md             # Panduan setup Spreadsheet privat, Custom Menu & deploy GAS
├── index.html                       # Portal Login & Tampilan view_only
├── abdidalem.html                   # Portal Login & Dashboard admin / super_admin
├── manifest.json                    # Web App Manifest untuk index.html (install ke layar utama HP)
├── manifest-admin.json              # Web App Manifest untuk abdidalem.html (install ke layar utama HP)
├── assets/
│   ├── img/
│   │   ├── logo-mangkunegaran.svg             # Logo resmi bertumpuk (login, favicon, kop PDF)
│   │   ├── logo-mangkunegaran-horizontal.svg  # Logo resmi horizontal (header / navbar)
│   │   ├── pendopo-ageng.jpg                  # Foto Pendhapa Ageng (panel login & hero banner)
│   │   ├── icon-192.png                       # Ikon Web App 192x192 (latar Pareanom #0F4C3A)
│   │   ├── icon-512.png                       # Ikon Web App 512x512 (latar Pareanom #0F4C3A)
│   │   └── apple-touch-icon.png               # Ikon iOS Home Screen 180x180
│   ├── css/
│   │   └── theme.css                # Variabel warna Pareanom, tipografi, styling kalender & print
│   └── js/
│       ├── config.js                # URL Web App GAS & konstanta aplikasi (tanpa secret/token)
│       ├── api.js                   # Wrapper fetch POST HTTPS, sessionStorage token, auto-logout
│       ├── utils.js                 # Formatter WIB, escapeHtml(), anti-bentrok client hint, status live
│       ├── animations.js            # Helper animasi ringan berbasis Motion
│       ├── view-places.js           # Renderer kartu View Per Tempat + auto-refresh status live
│       ├── view-calendar.js         # Renderer View Kalender bulanan + modal detail acara
│       ├── pdf-export.js            # Generator PDF A4 bulanan (jsPDF + AutoTable) khusus abdidalem
│       ├── app-viewer.js            # Controller utama index.html (view_only)
│       └── app-admin.js             # Controller utama abdidalem.html (admin & super_admin)
└── gas/
    ├── Code.gs                      # doGet/doPost router, API endpoints, validation, LockService
    ├── Auth.gs                      # HMAC-SHA256+salt+pepper, token hash, RBAC, lockout, AuditLog
    ├── Schedule.gs                  # Logika CRUD Places/Events, anti-bentrok, data filtering
    └── AdminMenu.gs                 # Custom Menu Spreadsheet (onOpen) & fungsi reset password darurat
```

*(Catatan: File `gas/*.gs` disalin ke Google Apps Script Editor pada Spreadsheet privat dan **tidak** dipublikasikan bersama kredensial apa pun. Di `assets/js/config.js` hanya terdapat URL Web App publik GAS yang aman karena seluruh endpoint dijaga token server-side.)*

---

## 10. Tahapan Implementasi

1. **Fase 1 — Backend GAS & Database Setup**
   - Tulis `gas/Auth.gs`, `gas/Schedule.gs`, `gas/AdminMenu.gs`, dan `gas/Code.gs`.
   - Berikan panduan langkah setup Spreadsheet privat, menempel skrip ke GAS Editor, menjalankan menu `⚙️ Setup Awal Database & Secret Key`, membuat akun `super_admin` pertama, dan deploy sebagai Web App (`Execute as: Me`, `Who has access: Anyone`).
2. **Fase 2 — Fondasi Frontend & Desain Pareanom**
   - Bangun `assets/css/theme.css`, `assets/js/config.js`, `assets/js/api.js`, `assets/js/utils.js`, dan `assets/js/animations.js`.
3. **Fase 3 — Halaman `index.html` (`view_only`)**
   - Form login elegan, pengalihan otomatis bila admin login di sini, View Per Tempat (live status + auto-hide acara selesai), View Kalender (acara selesai tetap tampil), dan auto-refresh.
4. **Fase 4 — Halaman `abdidalem.html` (`admin` & `super_admin`)**
   - Form login + paksa ganti password (`must_change_password` untuk `admin`).
   - Tab terpisah: Beranda (View Per Tempat), Kalender, **Agenda MN** (CRUD + multi-hari + full day + jenis peserta kondisional), **Pengaturan Tempat** (CRUD tempat terpisah), **Laporan PDF Bulanan**, **Pengaturan Password Saya** (khusus `admin`), serta **Kelola Akun** & **Audit Log / Sesi** (khusus `super_admin`).
5. **Fase 5 — Pengujian End-to-End & Deploy GitHub Pages**
   - Jalankan checklist verifikasi keamanan, anti-bentrok, dan PDF di bawah ini.
   - Konfirmasi ulang akun GitHub (`jemprot-lab`) sebelum inisialisasi/push repositori dan aktivasi GitHub Pages.

---

## 11. Checklist Pengujian & Verifikasi

- [ ] **Zero Public Access:** Memanggil endpoint `schedule.bootstrap`, `events.list`, `places.list` tanpa token atau dengan token palsu → selalu ditolak (`UNAUTHORIZED`).
- [ ] **Data Filtering `view_only`:** Cek respons jaringan `index.html` di DevTools → pastikan tidak ada properti `penanggung_jawab`, `cp`, maupun `jumlah_peserta`.
- [ ] **Proteksi Password & Token:** Cek sheet `Users` & `Sessions` → tidak ada password asli dan tidak ada token mentah.
- [ ] **Anti-Brute Force:** Gagal login 5 kali berturut-turut → akun terkunci 15 menit; menu Spreadsheet `Unlock` langsung membuka kunci.
- [ ] **Proteksi `super_admin`:** Mencoba memanggil `auth.change_own_password` atau `users.reset_password` ke akun `super_admin` lewat API → ditolak server (`FORBIDDEN`).
- [ ] **Menu Reset Password Spreadsheet:** Uji reset password `super_admin`, `admin`, dan `view_only` via dialog popup `🔐 Mangkunegaran Security` → password baru langsung berlaku dan sesi lama otomatis tercabut.
- [ ] **Anti-Bentrok Acara:**
  - Tempat sama, jam tumpang tindih → ditolak (`CONFLICT`).
  - Tempat sama, selesai `12:00` & mulai `12:00` → **berhasil** disimpan.
  - Tempat sama, acara *Full Day* vs acara berjam di hari sama → ditolak (`CONFLICT`).
  - Acara multi-hari vs acara di tengah rentang pada tempat sama → ditolak (`CONFLICT`).
  - Tempat berbeda, tanggal & jam sama → **berhasil** disimpan.
- [ ] **Perilaku Live vs Kalender:** Acara yang jam selesainya sudah lewat WIB otomatis hilang dari **View Per Tempat**, tetapi **tetap tampil** di **View Kalender**.
- [ ] **Peserta Kondisional:** Memilih `Undangan` memunculkan input wajib `Jumlah Peserta (> 0)`; memilih `Umum` menyembunyikan dan mengosongkannya.
- [ ] **CRUD Tempat Terpisah:** Tambah/edit/nonaktifkan tempat di menu **Pengaturan Tempat** → dropdown di **Agenda MN** langsung terbarui; histori kalender tetap utuh.
- [ ] **Download PDF Bulanan:** Hanya tersedia di `abdidalem.html`, menghasilkan PDF A4 rapi ber-kop Pura Mangkunegaran dengan data lengkap sesuai filter bulan & tempat.
- [ ] **Tampilan & Motion:** Transisi tab/modal halus dengan Motion, responsif di HP & desktop, kontras warna Pareanom jelas.

---

> **Langkah Selanjutnya:** Silakan Mas Bos tinjau blueprint ini. Jika sudah sesuai, beri tahu saya untuk lanjut ke **Tahap 1 (pembuatan kode Backend GAS + Frontend)** atau sampaikan bagian mana yang ingin disesuaikan terlebih dahulu.
