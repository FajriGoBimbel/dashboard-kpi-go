# PRD: Team KPI Dashboard (GitHub Projects)

> Version: 1.2 | Date: 2026-11-20 | Status: Draft

**Perubahan dari v1.1:**
1. **Tanpa backend dan tanpa database server.** Aplikasi berupa Single Page App (SPA) yang mengambil data langsung dari GitHub API di browser dan menyimpannya di database lokal browser (IndexedDB).
2. **Vite (latest) dan Bun** sebagai build tool dan package manager.
3. Konsekuensi: tidak ada webhook, tidak ada sinkronisasi saat aplikasi tertutup, data bersifat per-browser, dan perhitungan KPI dilakukan di sisi klien.
4. Login tetap tidak ada (bypass). Koneksi GitHub tetap via ENV (`VITE_*`), dengan catatan risiko keamanan token (lihat NFR-04).
5. Story Point berbasis master kriteria tetap dipertahankan.

## 1. Overview

**Nama produk:** Team KPI Dashboard

**Deskripsi singkat:** Dashboard web (SPA) yang menghitung dan menampilkan KPI tim engineering, termasuk Story Point dan Velocity, secara otomatis dari data GitHub (GitHub Projects v2, Issues, Pull Requests, dan Reviews), tanpa backend dan tanpa input manual.

### Problem Statement
Tim sudah mengelola task dan project di GitHub Projects, tetapi tidak ada tampilan ringkas untuk mengukur performa tim. Manager atau team lead harus menghitung KPI dan Story Point secara manual (spreadsheet, ekspor data), yang memakan waktu, rawan salah, dan tidak real-time. Tim ingin solusi ringan yang bisa dijalankan tanpa menyiapkan server dan database.

### Goals
1. Menampilkan KPI tim dan individu secara otomatis dari data GitHub tanpa input manual dan tanpa backend.
2. Menghitung Story Point setiap task otomatis berdasarkan master kriteria (kategori + level) dan *ESTIMASI (Hours)*, serta menampilkan Velocity per sprint.
3. Setelah sinkronisasi awal, dashboard dapat dibuka dari data lokal (IndexedDB) dengan waktu muat <= 2,5 detik, termasuk saat offline (data terakhir).
4. Sinkronisasi inkremental otomatis saat aplikasi terbuka (default tiap 10 menit) dan manual lewat tombol "Sync sekarang".
5. Menyediakan minimal 10 KPI inti (lihat 3.4) yang definisinya transparan dan dapat ditelusuri sampai ke item GitHub asalnya.
6. Memungkinkan filter per project, iterasi/sprint, tim, anggota, kategori task, dan rentang tanggal.

### Non-Goals
- **Backend, database server, dan autentikasi/login** (bypass pada MVP; login OAuth butuh backend, lihat Fase 3).
- **Webhook** dan sinkronisasi di latar belakang saat aplikasi/tab ditutup (tidak mungkin tanpa server).
- Berbagi data antar pengguna secara otomatis (data tersimpan per browser; berbagi hanya lewat ekspor/impor pengaturan, FR-20).
- Bukan pengganti GitHub Projects (tidak ada pembuatan/edit task dari dashboard).
- Tidak mendukung sumber data selain GitHub dan tidak mendukung multi-organisasi pada MVP.
- Tidak ada penilaian performa karyawan otomatis dan tidak ada ranking "terbaik/terburuk" antar individu.
- Tidak ada klasifikasi otomatis kategori/level task (ditentukan manual oleh tim di GitHub Projects).
- Tidak ada aplikasi mobile native (web responsif saja).

### Target Users / Personas
| Persona | Deskripsi | Kebutuhan utama |
|---|---|---|
| **Rina, Engineering Manager** | Mengelola 2-4 tim, perlu laporan berkala | Ringkasan KPI dan Velocity lintas tim, tren, perbandingan terhadap target, ekspor |
| **Budi, Team Lead / Scrum Master** | Memimpin sprint harian | Progres sprint (SP), WIP, bottleneck review, item overdue, kualitas data task |
| **Sari, Developer** | Anggota tim | Melihat kontribusi (SP) dan beban kerja sendiri, transparansi perhitungan |

### Success Metrics
| Metrik | Target |
|---|---|
| Waktu setup sampai dashboard tampil (clone, `bun install`, isi ENV, sync awal untuk ~1.000 item) | TBD (usulan: <= 15 menit) |
| Waktu penyusunan laporan KPI mingguan oleh manager | TBD (usulan: turun >= 80% dari baseline manual) |
| Selisih data dashboard vs GitHub (sampling audit) | < 1% |
| Selisih Story Point dashboard vs perhitungan manual (sampling) | 0 (formula deterministik) |
| Kelengkapan data task (kategori, level, jam terisi) pada item Done | >= 95% (usulan) |

### Assumptions
1. Tim menggunakan **GitHub Projects v2** di level **organisasi** (bukan Projects classic).
2. Satu project = satu board; status dikelola lewat field `Status` (contoh: Todo, In Progress, In Review, Done). Nama status dapat dipetakan oleh pengguna.
3. Iterasi/sprint memakai field bertipe **Iteration** di GitHub Projects (opsional).
4. Setiap task di GitHub Projects memiliki field berikut (nama field dapat dikonfigurasi via ENV):
   - **Kategori task** (single select): Bug, Enhance, Slicing, Integration, Refactor, Test, List Endpoint, Security, Setup Configuration, Analisis, Wireframe (boleh memakai emoji, contoh "🐞 Bug").
   - **Level** (single select): Simple / Medium / Complex (atau S / M / C).
   - **ESTIMASI (Hours)** (number): estimasi lama pengerjaan dalam jam.
5. **Rumus Story Point (diturunkan dari contoh pada master):** `SP = SP Master (kategori, level) + ESTIMASI (Hours)`. Contoh: Bug Simple = 1 SP, estimasi 1 jam, maka 1 + 1 = 2 SP. *Perlu konfirmasi bahwa 1 jam = 1 poin tambahan (lihat Open Questions).*
6. Nilai SP Master untuk 4 kategori baru (Security, Setup Configuration, Analisis, Wireframe) adalah **usulan** dan perlu dikonfirmasi (lihat 3.3).
7. Koneksi GitHub memakai satu token (PAT) berizin baca dari ENV (`VITE_GITHUB_TOKEN`). **Aplikasi dijalankan lokal atau di jaringan internal/privat**, bukan dipublikasikan ke internet, karena token ikut tertanam di bundle (NFR-04).
8. Skala awal: 1 organisasi, sampai 10 project, sekitar 10.000 work item, dan 50 anggota (batas wajar untuk pemrosesan di browser).
9. Pengguna memakai browser modern (Chrome, Edge, Firefox, Safari versi terbaru) yang mendukung IndexedDB, Web Worker, dan Web Locks.
10. Setiap pengguna/browser memiliki salinan data lokalnya sendiri dan menjalankan sinkronisasi awal sendiri.
11. Bahasa antarmuka: Bahasa Indonesia.

---

## 2. Requirements

### Functional Requirements
| ID | Deskripsi | Prioritas |
|---|---|---|
| FR-01 | **Tanpa autentikasi dan tanpa backend:** aplikasi langsung terbuka tanpa halaman login; seluruh logika berjalan di browser | Must |
| FR-02 | **Koneksi GitHub via ENV** (`VITE_*`): token, organisasi, dan daftar project dibaca dari ENV; divalidasi saat aplikasi dimuat | Must |
| FR-03 | **Sinkronisasi awal (backfill)** dari browser ke IndexedDB: item, iterasi, assignee, PR, review, riwayat status; berhalaman (paginated), dapat dilanjutkan (resumable) bila terputus | Must |
| FR-04 | **Sinkronisasi inkremental:** polling di browser saat aplikasi terbuka (default 10 menit), sinkronisasi saat aplikasi dibuka, dan tombol "Sync sekarang" | Must |
| FR-05 | Perhitungan KPI inti di sisi klien: Total SP Done, Velocity, Throughput, Cycle Time, Lead Time, Sprint Completion Rate, WIP, Overdue Rate, PR Review Time, PR Merge Time, Reopen/Bug Rate, Data Completeness | Must |
| FR-06 | Halaman Overview tim: kartu KPI, tren per periode, dan status terhadap target | Must |
| FR-07 | Filter global: project, iterasi, tim, anggota, kategori task, rentang tanggal, label | Must |
| FR-08 | Drill-down: dari angka KPI ke daftar item penyusun (beserta rincian SP) dengan link ke GitHub | Must |
| FR-09 | Manajemen tim lokal: mengelompokkan anggota GitHub ke dalam tim (disimpan di IndexedDB) | Must |
| FR-10 | Pemetaan status: memetakan nama status project ke kategori standar (Backlog, In Progress, In Review, Done), dengan saran otomatis berdasarkan nama status | Must |
| FR-11 | **Master Story Point:** tabel master 11 kategori x 3 level (lihat 3.3), di-seed otomatis ke IndexedDB saat pertama dijalankan | Must |
| FR-12 | **Perhitungan Story Point per item:** `SP = SP Master + ESTIMASI (Hours)`, dihitung otomatis saat sinkronisasi dan saat master/field berubah | Must |
| FR-13 | **Kualitas data:** item dengan kategori/level/jam belum lengkap ditandai, SP tidak dihitung, dan tersedia daftar "Perlu dilengkapi" | Must |
| FR-14 | Penetapan target KPI per tim dan periode (disimpan lokal), dengan indikator tercapai/tidak | Should |
| FR-15 | Sprint Report: burndown/burnup berbasis SP, completion rate, carry-over | Should |
| FR-16 | Halaman Kontribusi Anggota (SP selesai, WIP, review) tanpa ranking | Should |
| FR-17 | Ekspor data KPI ke CSV dan PDF | Should |
| FR-18 | Halaman Status Sinkronisasi (waktu sync terakhir, progres, error, sisa rate limit), tombol "Sync ulang penuh" dan "Reset data lokal" | Should |
| FR-19 | Halaman pengaturan untuk mengubah Master Story Point | Should |
| FR-20 | **Ekspor/impor pengaturan** (tim, mapping status, target KPI, master SP) dalam file JSON agar dapat dibagikan antar browser/pengguna | Should |
| FR-21 | **Fase lanjutan (butuh backend):** login GitHub OAuth + RBAC, database bersama, webhook, notifikasi, laporan mingguan otomatis | Could (Fase 3) |

### Non-Functional Requirements
| ID | Kategori | Deskripsi |
|---|---|---|
| NFR-01 | Performa | Dashboard termuat (LCP) <= 2,5 detik dari data lokal untuk 10.000 work item (setelah sinkronisasi awal) |
| NFR-02 | Performa | Perhitungan KPI untuk satu tampilan <= 1 detik pada 10.000 item; perhitungan berat dijalankan di Web Worker agar UI tidak membeku |
| NFR-03 | Kesegaran data | Data diperbarui hanya saat aplikasi terbuka: polling default 10 menit (`VITE_SYNC_POLL_INTERVAL_MINUTES`), interval otomatis diperpanjang bila sisa rate limit rendah. Banner "data terakhir diperbarui" selalu tampil |
| NFR-04 | Keamanan | **Variabel `VITE_*` tertanam di bundle JavaScript dan terlihat oleh siapa pun yang dapat mengakses aplikasi.** Karena itu: token harus fine-grained/read-only dengan masa berlaku pendek; aplikasi hanya dijalankan lokal atau di jaringan privat (VPN/IP allowlist); dilarang dipublikasikan ke hosting publik; `.env.local` masuk `.gitignore` dan tidak pernah di-commit; token tidak ditulis ke log atau IndexedDB |
| NFR-05 | Keamanan | Panggilan jaringan hanya ke domain GitHub API; konten dari GitHub (judul, label) di-render sebagai teks (escaped) untuk mencegah XSS; Content-Security-Policy dibatasi ke asal sendiri dan `api.github.com` |
| NFR-06 | Privasi | Data kerja tim tersimpan di browser pengguna (IndexedDB) tanpa dikirim ke pihak ketiga. KPI individu terlihat oleh siapa pun yang membuka aplikasi di browser tersebut; tidak ada ranking publik. Disediakan tombol "Reset data lokal" |
| NFR-07 | Ketahanan | Sinkronisasi resumable (cursor disimpan per project), idempoten (upsert berdasarkan node ID), dan hanya satu sinkronisasi berjalan walau banyak tab terbuka (Web Locks API) |
| NFR-08 | Ketahanan | Penanganan rate limit GitHub: baca `rateLimit` pada setiap query GraphQL, tunggu sampai `resetAt` saat habis, retry dengan backoff untuk error jaringan/5xx |
| NFR-09 | Ketersediaan | Dashboard tetap dapat dibuka dan dibaca saat offline (data lokal terakhir); sinkronisasi dilanjutkan otomatis saat online |
| NFR-10 | Penyimpanan | Meminta `navigator.storage.persist()` agar data tidak mudah dihapus browser; memantau kuota dan menampilkan peringatan bila penyimpanan hampir penuh |
| NFR-11 | Kompatibilitas | Mendukung browser evergreen terbaru; skema IndexedDB berversi dengan migrasi otomatis (Dexie) |
| NFR-12 | Aksesibilitas | Memenuhi WCAG 2.1 AA untuk komponen utama; grafik memiliki tabel alternatif |
| NFR-13 | Observability | Tanpa server log: log sinkronisasi tersimpan di IndexedDB (`syncRuns`) dan terlihat di halaman Status Sinkronisasi; `console` terstruktur untuk debugging; error tracking browser (mis. Sentry) opsional |
| NFR-14 | Auditabilitas | Definisi KPI dan rumus SP terdokumentasi; setiap angka dapat ditelusuri ke item sumber beserta komponen SP (master + jam) |
| NFR-15 | Konfigurabilitas | Nama field GitHub, interval polling, zona waktu, dan project yang disinkronkan dapat diatur via ENV tanpa mengubah kode (perubahan ENV memerlukan restart dev server atau build ulang) |

### Konfigurasi ENV
File `.env.local` (tidak di-commit). Hanya variabel berawalan `VITE_` yang dibaca aplikasi dan semuanya **tertanam di bundle** (lihat NFR-04). Sediakan `.env.example` tanpa nilai rahasia.

| Variabel | Contoh | Keterangan |
|---|---|---|
| `VITE_GITHUB_TOKEN` | `github_pat_xxx` | Token akses baca (fine-grained PAT) ke organisasi, Projects, Issues, PR. Scope/izin tepat diverifikasi terhadap dokumentasi GitHub |
| `VITE_GITHUB_ORG` | `nama-org` | Organisasi GitHub sumber data |
| `VITE_GITHUB_PROJECT_NUMBERS` | `1,2,5` | Nomor project v2 yang disinkronkan (dipisah koma) |
| `VITE_SYNC_POLL_INTERVAL_MINUTES` | `10` | Interval polling saat aplikasi terbuka |
| `VITE_GITHUB_FIELD_STATUS` | `Status` | Nama field status di project |
| `VITE_GITHUB_FIELD_CATEGORY` | `Kategori` | Nama field kategori task |
| `VITE_GITHUB_FIELD_LEVEL` | `Level` | Nama field level (Simple/Medium/Complex) |
| `VITE_GITHUB_FIELD_ESTIMATE_HOURS` | `ESTIMASI (Hours)` | Nama field estimasi jam |
| `VITE_GITHUB_FIELD_DUE_DATE` | `Due Date` | Nama field tenggat |
| `VITE_APP_TIMEZONE` | `Asia/Jakarta` | Zona waktu perhitungan periode |

### Constraints & Assumptions
- **Teknis:** Tanpa backend, sinkronisasi hanya berjalan saat tab aplikasi terbuka. Data baru muncul setelah aplikasi dibuka dan sync selesai.
- **Teknis:** Rate limit GitHub (GraphQL berbasis poin per jam per token) berlaku; backfill besar dan polling harus dibatasi. Strategi sinkronisasi inkremental yang paling hemat poin perlu dibuktikan lewat *technical spike* (lihat Open Questions).
- **Teknis:** Pemanggilan GitHub API langsung dari browser bergantung pada dukungan CORS GitHub API; perlu diverifikasi pada tahap spike.
- **Teknis:** Riwayat perubahan status tidak selalu dapat diambil lengkap dari GitHub. Riwayat dibangun dari event timeline GitHub bila tersedia (diverifikasi saat spike), dan dari **perbandingan snapshot antar sinkronisasi** sebagai cadangan. Waktu transisi hasil pengamatan bersifat perkiraan (ditandai `source = observed`), sehingga Cycle Time bisa kurang akurat bila aplikasi jarang dibuka.
- **Teknis:** Data hidup di browser; membersihkan data situs atau berpindah browser/perangkat menghapus data lokal sehingga perlu sinkronisasi awal ulang. Pengaturan lokal dapat diselamatkan lewat ekspor/impor (FR-20).
- **Bisnis:** Metrik individu bersifat sensitif; dipakai untuk transparansi dan coaching, bukan penilaian otomatis.
- **Keamanan:** Lihat NFR-04 untuk risiko token tertanam di bundle.
- **Timeline:** TBD.

### Dependencies
- GitHub GraphQL API (dan REST bila diperlukan) yang dapat diakses dari browser.
- Bun (package manager/runtime skrip) dan Vite (dev server/build).
- Hosting statis privat (opsional) untuk berbagi di jaringan internal.

### Open Questions (TBD)
1. **Rumus SP:** apakah `SP = SP Master + jam` (1 jam = 1 poin) sudah benar, atau contoh "1 + 1 = 2" dimaksudkan lain (mis. jam dikonversi dengan bobot tertentu)?
2. **SP Master kategori baru** (Security, Setup Configuration, Analisis, Wireframe): konfirmasi nilai Simple/Medium/Complex (nilai pada 3.3 adalah usulan).
3. Kriteria "Slicing Print React To PDF" pada sumber tercantum di Medium dan Complex; di dokumen ini ditempatkan di **Medium**. Mohon konfirmasi.
4. Nama field aktual di GitHub Projects untuk Kategori dan Level (default: `Kategori`, `Level`).
5. Apakah SP dihitung untuk Pull Request yang menjadi item project, atau hanya untuk issue/draft issue?
6. Target nilai KPI per tim (belum ditentukan).
7. **Token:** apakah cukup lewat ENV (`VITE_GITHUB_TOKEN`), atau perlu opsi lebih aman berupa input token di halaman Pengaturan (disimpan di browser pengguna masing-masing, tidak tertanam di bundle)?
8. **Technical spike sinkronisasi inkremental:** cara terbaik mendeteksi item yang berubah (pagination penuh dengan field minimum vs pencarian berdasarkan `updated`), biaya poin GraphQL, ketersediaan event timeline perubahan status, dan dukungan CORS.

---

## 3. Core Features

### 3.1 Akses Tanpa Login & Koneksi GitHub via ENV (MVP)
Tanpa halaman login dan tanpa backend; aplikasi langsung terbuka. Koneksi ke GitHub dikonfigurasi lewat ENV dan divalidasi saat aplikasi dimuat. *Referensi: FR-01, FR-02, NFR-04, NFR-05, NFR-15.*

- **User story:** Sebagai Developer/Team Lead, saya ingin membuka dashboard langsung tanpa login dan menghubungkan GitHub cukup lewat ENV agar setup awal cepat tanpa menyiapkan server.
- **Acceptance criteria:**
  - Given ENV lengkap, When aplikasi dibuka, Then halaman langsung tampil tanpa login dan banner peringatan "Token tertanam di bundle, jangan dipublikasikan" terlihat di halaman Status Sinkronisasi.
  - Given `VITE_GITHUB_TOKEN`, `VITE_GITHUB_ORG`, dan `VITE_GITHUB_PROJECT_NUMBERS` terisi, When aplikasi dimuat, Then Sync Engine memvalidasi token dan akses ke setiap project, lalu menyimpan metadata project ke IndexedDB.
  - Given belum ada data lokal, When validasi berhasil, Then sinkronisasi awal (backfill) dimulai otomatis dengan indikator progres.
  - Given ENV wajib kosong atau format salah (mis. nomor project bukan angka), When aplikasi dimuat, Then tampil halaman error berisi daftar variabel yang kurang/salah (divalidasi dengan skema, tanpa menampilkan nilai token).
- **Edge cases & error handling:**
  - Token tidak valid/kedaluwarsa/izin kurang (401/403): sinkronisasi berhenti, status koneksi "Gagal" dengan penyebab; dashboard tetap menampilkan data lokal terakhir.
  - Nomor project tidak ditemukan (404/null): project dilewati, error dicatat, project lain tetap disinkronkan.
  - Gagal request karena CORS/jaringan: tampilkan pesan diagnosis (cek koneksi/CORS) dan jadwalkan retry.
- **Prioritas:** Must (MVP)

### 3.2 Sinkronisasi GitHub ke IndexedDB (MVP)
Sync Engine (Web Worker) mengambil data dari GitHub GraphQL secara berhalaman dan menyimpannya ke IndexedDB. *Referensi: FR-03, FR-04, FR-18, NFR-03, NFR-07, NFR-08, NFR-09, NFR-10.*

- **User story:** Sebagai Team Lead, saya ingin data dashboard disinkronkan dari GitHub otomatis agar angka KPI dan SP yang saya lihat akurat.
- **Acceptance criteria:**
  - Given project baru, When backfill berjalan, Then progres (jumlah item terproses dan estimasi sisa) terlihat di UI dan UI tetap responsif (sinkronisasi di Web Worker).
  - Given backfill terputus (tab ditutup/offline), When aplikasi dibuka lagi, Then backfill dilanjutkan dari cursor terakhir, bukan mengulang dari awal.
  - Given aplikasi terbuka, When interval polling tercapai, Then sinkronisasi inkremental berjalan dan perubahan (status, kategori, level, jam, assignee, iterasi) tercermin di dashboard.
  - Given pengguna menekan "Sync sekarang", When sinkronisasi berjalan, Then tombol menampilkan status berjalan dan mencegah sync ganda.
  - Given dua tab terbuka, When keduanya memicu sinkronisasi, Then hanya satu yang berjalan (Web Locks) dan tab lain mendapat pembaruan data.
  - Given item yang sama diproses dua kali, When disimpan, Then tidak terduplikasi (upsert berdasarkan node ID).
- **Edge cases & error handling:**
  - Rate limit habis: Sync Engine menunggu sampai `resetAt`, menampilkan hitung mundur, lalu melanjutkan dari cursor.
  - Item dihapus/di-transfer di GitHub: pada sinkronisasi penuh, item yang tidak ditemukan ditandai `isDeleted` (soft delete) dan tidak dihitung dalam KPI/SP.
  - Kuota penyimpanan penuh (QuotaExceededError): hentikan penulisan, tampilkan peringatan, sarankan "Reset data lokal" atau kurangi project.
  - Aplikasi tidak dibuka beberapa hari: sinkronisasi inkremental menutup selisih; transisi status yang terlewat dicatat sebagai `observed` (perkiraan) bila event timeline tidak tersedia.
  - Sync gagal berturut-turut (>= 3): status "error" di halaman Status Sinkronisasi.
- **Prioritas:** Must (MVP)

### 3.3 Master Story Point & Perhitungan Story Point (MVP)
Setiap task dihitung SP-nya dari **SP Master** (berdasarkan kategori dan level) ditambah **ESTIMASI (Hours)**. *Referensi: FR-11, FR-12, FR-13, FR-19.*

**Rumus:**

```
SP Task = SP Master (Kategori, Level) + ESTIMASI (Hours)
```

**Tabel Master Story Point** (di-seed ke store `storyPointMaster` di IndexedDB saat pertama dijalankan):

| Task | Simple | Medium | Complex | Status nilai |
|---|---|---|---|---|
| 🐞 Bug | **1 SP** | **2 SP** | **4 SP** | Sesuai master |
| ✨ Enhance | **2 SP** | **4 SP** | **8 SP** | Sesuai master |
| 🎨 Slicing | **2 SP** | **4 SP** | **8 SP** | Sesuai master |
| 🔗 Integration | **2 SP** | **4 SP** | **8 SP** | Sesuai master |
| 🔄 Refactor | **2 SP** | **4 SP** | **8 SP** | Sesuai master |
| 🧪 Test | **1 SP** | **2 SP** | **4 SP** | Sesuai master |
| 📋 List Endpoint | **0.5 SP** | **1 SP** | **2 SP** | Sesuai master |
| 🔒 Security | **2 SP** | **4 SP** | **8 SP** | **Usulan, perlu konfirmasi** |
| ⚙️ Setup Configuration | **1 SP** | **2 SP** | **4 SP** | **Usulan, perlu konfirmasi** |
| 🔍 Analisis | **1 SP** | **2 SP** | **4 SP** | **Usulan, perlu konfirmasi** |
| 🖼️ Wireframe | **1 SP** | **2 SP** | **4 SP** | **Usulan, perlu konfirmasi** |

**Contoh perhitungan:**

| Task | Kategori | Level | SP Master | ESTIMASI (Hours) | SP Akhir |
|---|---|---|---|---|---|
| TASK A | Bug | Simple | 1 | 1 | 1 + 1 = **2 SP** |
| TASK B | Enhance | Medium | 4 | 3 | 4 + 3 = **7 SP** |
| TASK C | List Endpoint | Simple | 0.5 | 2 | 0.5 + 2 = **2.5 SP** |

**Panduan penentuan Level** (dipakai tim saat mengisi field Level di GitHub Projects; dashboard tidak mengklasifikasikan otomatis):

| Kode | Level | Deskripsi |
|---|---|---|
| **S** | **Simple** | Perbaikan typo; mengubah warna, spacing, atau layout; menambahkan kolom pada tabel; menambahkan field pada form; bug UI (datepicker terpotong, modal tidak center); menambahkan loading atau skeleton sederhana; menambahkan separator angka/tanggal; menambahkan parameter API yang sudah jelas (`is_pusat`); menambah tooltip atau helper text |
| **M** | **Medium** | Menambahkan filter dan pencarian yang terhubung ke API; menambahkan parameter API dengan logika pengambilan yang kompleks; menambahkan upload file beserta preview dan validasi; mengubah struktur response API yang digunakan beberapa komponen; menambahkan role-based rendering pada beberapa halaman; menambahkan pagination, sorting, dan filtering server-side; slicing Print React To PDF |
| **C** | **Complex** | Membangun modul CRUD lengkap beserta tabel, filter, form, detail, dan riwayat; membuat form multi-step (2-3 langkah); wizard multi-step dengan autosave dan validasi dinamis; integrasi payment gateway (redirect, callback, status pembayaran); dashboard realtime dengan WebSocket/SSE; refactor state management global (Redux, Zustand, Context); permission berbasis role dan menu dinamis di seluruh aplikasi; integrasi editor kompleks (Lexical/Froala) beserta upload gambar dan autosave; drag-and-drop builder (template/form builder); migrasi UI framework atau design system yang memengaruhi banyak halaman |

- **User story:** Sebagai Team Lead, saya ingin Story Point setiap task dihitung otomatis dari kategori, level, dan estimasi jam agar velocity tim konsisten dan tidak perlu dihitung manual.
- **Acceptance criteria:**
  - Given item dengan Kategori = Bug, Level = Simple, ESTIMASI (Hours) = 1, When disinkronkan, Then `storyPoints` = 2.
  - Given item dengan kategori dan level terisi namun jam kosong, When disinkronkan, Then SP tidak dihitung, `spStatus` = `incomplete`, dan item muncul di daftar "Perlu dilengkapi" beserta field yang kurang.
  - Given nama opsi di GitHub memakai emoji atau beda kapitalisasi (mis. "🐞 Bug", "bug"), When dicocokkan dengan master, Then dinormalisasi (emoji dibuang, case-insensitive) dan cocok dengan kategori master.
  - Given Level berisi "S", "M", atau "C", When dicocokkan, Then dipetakan ke Simple, Medium, Complex.
  - Given SP Master diubah (via halaman pengaturan FR-19 atau impor), When disimpan, Then SP seluruh item dihitung ulang di Web Worker dan KPI diperbarui.
  - Given drill-down item, When dibuka, Then tampil rincian: SP Master + jam = SP akhir (dan penanda "nilai usulan" bila master belum terkonfirmasi).
  - Given item Done dengan SP, When KPI dihitung, Then masuk ke Total SP Done dan Velocity pada periode `closedAt`-nya.
- **Edge cases & error handling:**
  - Kategori/level tidak dikenal (tidak ada di master): `spStatus` = `unmapped`, tampil di daftar "Perlu dilengkapi" dengan nilai mentahnya.
  - Jam negatif atau bukan angka: dianggap tidak valid, `spStatus` = `incomplete`.
  - Jam desimal (mis. 1.5): diterima; SP dibulatkan 2 desimal.
  - Draft issue (item project tanpa issue): tetap dihitung bila field lengkap.
  - Item Done yang field-nya diubah belakangan: SP dihitung ulang dan KPI periode terkait ikut berubah.
  - Item tidak lengkap tidak dihitung SP-nya, namun tetap dihitung pada KPI berbasis jumlah (Throughput, Cycle Time).
- **Prioritas:** Must (MVP); halaman edit master SP (FR-19) Should.

### 3.4 Mesin Perhitungan KPI di Sisi Klien (MVP)
KPI Engine membaca IndexedDB dan menghitung KPI sesuai filter (tanpa snapshot tersimpan; hasil di-memoize selama data tidak berubah). *Referensi: FR-05, FR-10, NFR-02, NFR-14.*

| KPI | Definisi | Sumber data |
|---|---|---|
| Total SP Done | Jumlah `storyPoints` item yang Done pada periode | `workItems.storyPoints`, `closedAt` |
| Velocity | Total SP Done per iterasi/sprint (rata-rata beberapa sprint terakhir juga ditampilkan) | Iterasi, SP |
| Sprint Completion Rate | SP Done dibagi total SP yang direncanakan pada iterasi | Iterasi, SP, status |
| Throughput | Jumlah item yang masuk Done pada periode | Status history |
| Cycle Time | Selisih waktu dari pertama kali In Progress sampai Done | Status history |
| Lead Time | Selisih waktu dari item dibuat sampai Done | `githubCreatedAt`, status history |
| WIP | Jumlah item berstatus In Progress/In Review saat ini | Status saat ini |
| Overdue Rate | Item melewati due date dan belum Done dibagi total item ber-due date | Field due date |
| PR Review Time | Selisih waktu PR siap review sampai review pertama | Data PR, review |
| PR Merge Time | Selisih waktu PR dibuka sampai merged | Data PR |
| Reopen/Bug Rate | Item dibuka kembali, atau kategori Bug, dibagi total item selesai | Event issue, kategori |
| Data Completeness | Persentase item (Done) dengan SP lengkap | `spStatus` |

- **User story:** Sebagai Engineering Manager, saya ingin KPI dihitung dengan definisi yang konsisten agar perbandingan antar periode dan tim adil.
- **Acceptance criteria:**
  - Given data item lengkap, When KPI dihitung, Then hasil sama dengan perhitungan manual sampling (selisih < 1%).
  - Given status dipetakan, When KPI dihitung, Then memakai kategori hasil mapping, bukan nama status mentah.
  - Given item tanpa data cukup (mis. tidak pernah In Progress), When menghitung Cycle Time, Then item dikecualikan dan jumlahnya ditampilkan ("n item dikecualikan").
  - Given transisi status berasal dari pengamatan (`observed`), When Cycle Time ditampilkan, Then diberi label "perkiraan" dan jumlah item terkait ditampilkan.
  - Given mapping status, target, atau master SP berubah, When disimpan, Then KPI dihitung ulang otomatis.
  - Given KPI berbasis SP, When ada item `incomplete`/`unmapped`, Then jumlahnya ditampilkan di samping nilai KPI.
- **Edge cases & error handling:**
  - Pembagian dengan nol: tampilkan "-" bukan 0 atau error.
  - Outlier ekstrem: tampilkan median dan persentil 85 selain rata-rata.
  - Periode dihitung berdasarkan `VITE_APP_TIMEZONE`.
  - Perhitungan > 1 detik: tampilkan skeleton/loading, tanpa membekukan UI.
- **Prioritas:** Must (MVP)

### 3.5 Dashboard Overview & Filter (MVP)
Halaman utama berisi kartu KPI, grafik tren (termasuk Velocity per sprint), indikator target, daftar "Perlu dilengkapi", dan filter global. *Referensi: FR-06, FR-07, FR-08, FR-13, FR-14.*

- **User story:** Sebagai Manager, saya ingin melihat ringkasan KPI dan Velocity dalam satu halaman agar bisa cepat menilai kondisi dan bottleneck.
- **Acceptance criteria:**
  - Given pengguna membuka Overview, When data lokal tersedia, Then tampil kartu KPI (nilai, perubahan vs periode sebelumnya, status target jika ada) tanpa menunggu sinkronisasi selesai.
  - Given filter diubah (project/tim/iterasi/kategori/tanggal), When diterapkan, Then kartu dan grafik ter-update tanpa reload penuh, dan filter tersimpan di URL agar dapat dibagikan/dimuat ulang.
  - Given pengguna mengklik kartu KPI, When drill-down dibuka, Then tampil item penyusun dengan SP, kategori, level, jam, dan link ke GitHub.
  - Given ada item `incomplete`/`unmapped`, When Overview dibuka, Then tampil peringatan dengan jumlah dan tautan ke daftar "Perlu dilengkapi".
- **Edge cases & error handling:**
  - Belum ada data (sinkronisasi awal berjalan): empty state dengan progres.
  - Data lama (> 1 jam sejak sync sukses) atau offline: banner dengan waktu sync terakhir.
  - Rentang tanggal terlalu besar: batasi maksimum 12 bulan dengan pesan.
- **Prioritas:** Must (MVP)

### 3.6 Pengaturan Lokal: Tim, Pemetaan Status, Master SP, Ekspor/Impor (MVP untuk tim dan mapping)
Pengaturan disimpan di IndexedDB per browser. Pemetaan status mendapat saran otomatis (mis. nama mengandung "progress" disarankan In Progress). *Referensi: FR-09, FR-10, FR-19, FR-20.*

- **User story:** Sebagai Team Lead, saya ingin mengatur tim, pemetaan status, dan master SP lalu membagikannya ke rekan agar KPI mencerminkan struktur dan alur kerja tim.
- **Acceptance criteria:**
  - Given anggota organisasi yang sudah tersinkron, When ditambahkan ke tim, Then muncul pada filter tim.
  - Given status project baru muncul di GitHub dan belum dipetakan, When Overview dibuka, Then ditandai "belum dipetakan" dan item terkait dikecualikan dari KPI berbasis status.
  - Given pengguna menekan "Ekspor pengaturan", When selesai, Then terunduh file JSON berisi tim, mapping status, target KPI, dan master SP.
  - Given file JSON pengaturan valid, When diimpor, Then data tervalidasi skema lalu menggantikan/menggabung pengaturan lokal setelah konfirmasi.
- **Edge cases & error handling:**
  - File impor tidak valid atau versi skema berbeda: tolak dengan pesan jelas tanpa mengubah data.
  - Anggota keluar dari organisasi: ditandai nonaktif, data historis tetap ada.
  - Satu anggota di lebih dari satu tim: diperbolehkan.
- **Prioritas:** Must (tim, mapping); Should (master SP, ekspor/impor)

### 3.7 Sprint Report, Kontribusi Anggota, dan Ekspor Laporan (Fase 2)
Burndown/burnup berbasis SP, carry-over, halaman kontribusi anggota, serta ekspor CSV/PDF. *Referensi: FR-15, FR-16, FR-17.*

- **User story:** Sebagai Team Lead, saya ingin laporan sprint, distribusi SP per anggota, dan ekspor agar bisa retrospektif dan melaporkan ke stakeholder tanpa menyusun manual.
- **Acceptance criteria:**
  - Given iterasi aktif, When Sprint Report dibuka, Then burndown menampilkan sisa SP harian vs ideal.
  - Given iterasi selesai, When laporan dibuka, Then carry-over item/SP dan completion rate tampil.
  - Given halaman kontribusi, When dibuka, Then tampil SP selesai, WIP, dan jumlah review per anggota tanpa ranking.
  - Given filter aktif, When klik Ekspor CSV, Then file berisi data sesuai filter (termasuk kolom kategori, level, jam, SP).
- **Edge cases & error handling:** Item ditambah di tengah sprint ditandai sebagai scope creep; item tanpa SP lengkap ditampilkan terpisah; ekspor besar dibuat di Web Worker agar UI tidak membeku. Burndown harian akurat hanya bila riwayat status tersedia (bukan hanya `observed`).
- **Prioritas:** Should (Fase 2)

### 3.8 Fase Lanjutan: Backend, Login, dan Database Bersama (Fase 3)
Bila kebutuhan berbagi data, login, atau sinkronisasi latar belakang muncul, tambahkan backend tipis dan database server. *Referensi: FR-21.*

- **User story:** Sebagai Manager, saya ingin seluruh tim melihat data yang sama dengan akses terkontrol dan data selalu segar walau tidak ada yang membuka aplikasi.
- **Acceptance criteria:**
  - Given backend tersedia, When diaktifkan, Then Sync Engine pindah ke server dan UI mengambil data lewat API tanpa mengubah komponen UI (lapisan data dibungkus antarmuka repository).
  - Given login GitHub OAuth aktif, When pengguna belum login, Then diarahkan login dan token GitHub tidak lagi tertanam di bundle.
- **Catatan desain MVP agar migrasi mudah:** akses data lewat lapisan repository (`WorkItemRepository`, dst.) dan logika KPI sebagai fungsi murni terpisah dari UI.
- **Prioritas:** Could (Fase 3)

---

## 4. Architecture

### Deskripsi Sistem
Sistem berupa **Single Page App (SPA) tanpa backend**. Seluruh logika berjalan di browser: UI, sinkronisasi, perhitungan Story Point, dan perhitungan KPI. Keputusan utama:

- **Client-only dan data lokal:** data GitHub disimpan di **IndexedDB** (via Dexie). Dashboard dibaca dari data lokal sehingga cepat dan tetap bisa dibuka offline.
- **Sync Engine di Web Worker:** pengambilan data berhalaman dari GitHub GraphQL, penghitungan SP, dan penulisan ke IndexedDB dilakukan di worker agar UI tetap responsif. Hanya satu sinkronisasi berjalan di seluruh tab (Web Locks API).
- **Polling saja:** tanpa server, webhook tidak tersedia. Sinkronisasi terjadi saat aplikasi dibuka, tiap interval polling selama tab terbuka, dan manual.
- **Perhitungan KPI sesuai permintaan (on-demand):** KPI Engine menghitung dari IndexedDB sesuai filter, dengan memoization. Tidak ada tabel snapshot.
- **Konfigurasi via ENV Vite (`VITE_*`):** dibaca saat build/dev; divalidasi dengan skema saat startup (fail-fast).
- **Siap migrasi:** akses data lewat lapisan repository sehingga IndexedDB dapat diganti API server pada Fase 3.

### Diagram Arsitektur

```mermaid
flowchart LR
    User["Pengguna"]
    Host["Vite Dev Server atau Static Host Privat"]
    Env["Environment Variables (VITE_*)"]
    GHAPI["GitHub API (GraphQL)"]

    subgraph Browser["Browser (Single Page App)"]
        Web["Web App (React + Vite)"]
        KPI["KPI Engine"]
        Sync["Sync Engine (Web Worker)"]
        IDB[("IndexedDB (Dexie)")]
    end

    User --> Web
    Host --> Web
    Env -->|"build-time"| Web
    Web --> KPI
    Web --> Sync
    Web --> IDB
    KPI --> IDB
    Sync --> IDB
    Sync --> GHAPI
```

### Komponen
| Komponen | Tanggung jawab |
|---|---|
| **Web App (React + Vite)** | UI dashboard, filter, grafik, daftar "Perlu dilengkapi", halaman pengaturan, status sinkronisasi, validasi ENV |
| **KPI Engine** | Perhitungan KPI dan agregasi dari IndexedDB (modul fungsi murni; berat dijalankan di Web Worker), evaluasi target |
| **Sync Engine (Web Worker)** | Backfill dan sinkronisasi inkremental dari GitHub, penanganan rate limit/retry, perhitungan SP, penulisan IndexedDB, pencatatan `syncRuns` |
| **IndexedDB (Dexie)** | Penyimpanan data GitHub ternormalisasi, master SP, tim, mapping status, target, state sinkronisasi |
| **Environment Variables (VITE_*)** | Sumber konfigurasi: token, organisasi, project, nama field, interval polling, zona waktu |
| **GitHub API (GraphQL)** | Sumber data: Projects v2, Issues, PR, Reviews, rate limit |
| **Vite Dev Server / Static Host Privat** | Menyajikan berkas statis aplikasi (lokal atau jaringan internal) |

### Catatan Autentikasi, Deployment, Observability
- **Auth:** tidak ada. Kontrol akses hanya lewat lingkungan (komputer lokal, VPN/IP allowlist, atau basic auth di reverse proxy statis).
- **Token:** tertanam di bundle (NFR-04). Gunakan token read-only berumur pendek; rotasi dengan mengganti `.env.local` lalu restart/build ulang.
- **Deployment:** MVP dijalankan lokal (`bun run dev`) atau build statis (`bun run build` lalu `bun run preview` atau hosting statis privat). Jangan memakai hosting publik (mis. GitHub Pages publik).
- **Observability:** log sinkronisasi di IndexedDB dan halaman Status Sinkronisasi; `console` terstruktur; error tracking browser opsional.

---

## 5. Sequence Diagram

### 5.1 Startup, Koneksi GitHub via ENV, dan Pemuatan Data

```mermaid
sequenceDiagram
    actor User as Pengguna
    participant Web as Web App
    participant Env as Environment Variables
    participant Sync as Sync Engine
    participant IDB as IndexedDB
    participant GH as GitHub API

    User->>Web: Buka aplikasi
    Web->>Env: Baca konfigurasi VITE_* dan validasi skema
    alt Konfigurasi lengkap dan valid
        Web->>IDB: Baca state sinkronisasi dan seed Master SP bila kosong
        Web-->>User: Tampilkan data lokal (jika ada)
        Web->>Sync: Mulai sinkronisasi
        Sync->>GH: Validasi token dan akses organisasi serta project
        alt Token valid dan project dapat diakses
            GH-->>Sync: Info organisasi dan project
            Sync->>IDB: Simpan metadata project
            alt Belum ada data lokal
                Sync->>Sync: Jalankan backfill awal
            else Data lokal sudah ada
                Sync->>Sync: Jalankan sinkronisasi inkremental
            end
            Sync-->>Web: Progres dan status sinkronisasi
        else Token tidak valid atau project tidak ditemukan
            GH-->>Sync: 401, 403, atau 404
            Sync-->>Web: Status koneksi gagal
            Web-->>User: Tampilkan error, data lokal tetap dapat dilihat
        end
    else Konfigurasi kurang atau salah
        Web-->>User: Tampilkan halaman error berisi variabel yang kurang
    end
```

### 5.2 Sinkronisasi GitHub ke IndexedDB dan Perhitungan Story Point

```mermaid
sequenceDiagram
    participant Web as Web App
    participant Sync as Sync Engine
    participant GH as GitHub API
    participant IDB as IndexedDB

    Web->>Sync: Mulai sinkronisasi (otomatis, polling, atau manual)
    Sync->>Sync: Minta kunci sinkronisasi (Web Locks)
    alt Kunci didapat
        Sync->>IDB: Baca cursor terakhir dan Master SP
        loop Setiap halaman item sampai habis
            Sync->>GH: Query item project (GraphQL, 100 item per halaman)
            alt Berhasil
                GH-->>Sync: Item, field kategori, level, ESTIMASI (Hours), rateLimit
                loop Setiap item
                    alt Kategori, level, dan jam lengkap dan valid
                        Sync->>Sync: SP = SP Master ditambah ESTIMASI (Hours)
                    else Field kurang atau tidak dikenal
                        Sync->>Sync: Tandai spStatus incomplete atau unmapped
                    end
                end
                Sync->>IDB: Upsert work item dan status history dalam satu transaksi
                Sync->>IDB: Simpan cursor sinkronisasi
            else Rate limit habis
                GH-->>Sync: remaining 0 atau 403 dengan resetAt
                Sync->>Sync: Tunggu sampai resetAt lalu lanjut dari cursor
            else Token tidak valid
                GH-->>Sync: 401
                Sync-->>Web: Hentikan sinkronisasi dan tampilkan error token
            else Error jaringan atau 5xx
                GH-->>Sync: Error
                Sync->>Sync: Retry dengan backoff
            end
        end
        Sync->>IDB: Tandai item yang tidak ditemukan lagi sebagai isDeleted
        Sync->>IDB: Catat sync run
        Sync-->>Web: Data diperbarui (BroadcastChannel)
    else Kunci dipakai tab lain
        Sync-->>Web: Lewati, sinkronisasi sedang berjalan di tab lain
    end
```

### 5.3 Melihat Dashboard KPI dan Drill-down Story Point

```mermaid
sequenceDiagram
    actor User as Pengguna
    participant Web as Web App
    participant KPI as KPI Engine
    participant IDB as IndexedDB

    User->>Web: Buka Overview dan pilih filter
    Web->>KPI: Hitung KPI (filter)
    KPI->>IDB: Query work item, status history, review, mapping, target
    IDB-->>KPI: Data lokal
    alt Data tersedia
        KPI->>KPI: Hitung KPI dan bandingkan dengan target
        KPI-->>Web: Nilai KPI, Velocity, jumlah item perlu dilengkapi
        Web-->>User: Render kartu KPI, grafik, dan banner waktu sync terakhir
    else Data kosong atau sinkronisasi awal belum selesai
        KPI-->>Web: Hasil kosong
        Web-->>User: Tampilkan empty state dengan progres sinkronisasi
    end
    opt Pengguna klik kartu KPI
        User->>Web: Drill-down
        Web->>KPI: Ambil item penyusun KPI
        KPI->>IDB: Query item sesuai filter dan KPI
        IDB-->>KPI: Daftar item
        KPI-->>Web: Item dengan SP Master, jam, SP akhir, link GitHub
        Web-->>User: Tampilkan daftar item
    end
```

---

## 6. Database Schema

Database: **IndexedDB** di browser, diakses lewat **Dexie**. Tidak ada database server. Primary key bertipe `string` (node ID GitHub atau ID yang dibuat aplikasi), kecuali tabel log dengan auto-increment. Tanggal-waktu disimpan sebagai string ISO 8601 UTC (urut leksikografis); tanggal murni (`dueDate`) sebagai `YYYY-MM-DD`. IndexedDB tidak menegakkan foreign key; relasi pada diagram bersifat **logis** dan dijaga oleh aplikasi.

### ER Diagram (relasi logis antar object store)

```mermaid
erDiagram
    PROJECTS ||--o{ ITERATIONS : has
    PROJECTS ||--o{ WORK_ITEMS : contains
    PROJECTS ||--o{ STATUS_MAPPINGS : defines
    PROJECTS ||--o{ SYNC_RUNS : logs
    ITERATIONS ||--o{ WORK_ITEMS : includes
    STORY_POINT_MASTER ||--o{ WORK_ITEMS : prices
    WORK_ITEMS ||--o{ STATUS_HISTORY : tracks
    WORK_ITEMS ||--o{ PR_REVIEWS : receives
    MEMBERS ||--o{ PR_REVIEWS : writes
    TEAMS ||--o{ KPI_TARGETS : sets
    TEAMS }o--o{ MEMBERS : groups
    WORK_ITEMS }o--o{ MEMBERS : assigned_to

    META {
        string key PK
        json value
    }
    PROJECTS {
        string id PK
        int number
        string title
        boolean isSynced
        string cursor
        string lastSyncedAt
    }
    STATUS_MAPPINGS {
        string id PK
        string projectId FK
        string githubStatusName
        string category
    }
    STORY_POINT_MASTER {
        string id PK
        string taskCategory
        string level
        number points
        boolean isConfirmed
        string updatedAt
    }
    ITERATIONS {
        string id PK
        string projectId FK
        string title
        string startDate
        string endDate
    }
    WORK_ITEMS {
        string id PK
        string projectId FK
        string iterationId FK
        string spMasterId FK
        string type
        int number
        string title
        string url
        string state
        string currentStatus
        string taskCategory
        string level
        number estimateHours
        number spBase
        number storyPoints
        string spStatus
        string dueDate
        string githubCreatedAt
        string githubUpdatedAt
        string closedAt
        string mergedAt
        string readyForReviewAt
        json assigneeIds
        json labels
        boolean isDeleted
    }
    STATUS_HISTORY {
        int id PK
        string workItemId FK
        string fromStatus
        string toStatus
        string changedAt
        string source
    }
    PR_REVIEWS {
        string id PK
        string workItemId FK
        string reviewerId FK
        string state
        string submittedAt
    }
    MEMBERS {
        string id PK
        string login
        string name
        string avatarUrl
        boolean isActive
    }
    TEAMS {
        string id PK
        string name
        json memberIds
    }
    KPI_TARGETS {
        string id PK
        string teamId FK
        string kpiKey
        number targetValue
        string comparator
        string validFrom
        string validTo
    }
    SYNC_RUNS {
        int id PK
        string projectId FK
        string runType
        string status
        int attempts
        int itemsProcessed
        string errorMessage
        string startedAt
        string finishedAt
    }
```

### Skema Dexie (indeks)

```ts
db.version(1).stores({
  meta: "key",
  projects: "id, number",
  iterations: "id, projectId",
  workItems:
    "id, projectId, iterationId, currentStatus, taskCategory, level, spStatus, closedAt, githubUpdatedAt, isDeleted, *assigneeIds, [projectId+currentStatus]",
  statusHistory: "++id, workItemId, changedAt, [workItemId+changedAt]",
  prReviews: "id, workItemId, reviewerId, submittedAt",
  members: "id, login",
  teams: "id, name",
  statusMappings: "id, projectId, &[projectId+githubStatusName]",
  storyPointMaster: "id, &[taskCategory+level]",
  kpiTargets: "id, teamId, kpiKey",
  syncRuns: "++id, projectId, startedAt",
});
```

### Detail Object Store

#### meta
Penyimpanan key-value: `schemaVersion`, `orgLogin`, `orgId`, `lastFullSyncAt`, `lastSyncAt`, `settingsVersion`.

| Field | Tipe | Constraint | Deskripsi |
|---|---|---|---|
| key | string | PK | Nama kunci |
| value | json | NOT NULL | Nilai |

#### projects
| Field | Tipe | Constraint | Deskripsi |
|---|---|---|---|
| id | string | PK | Node ID ProjectV2 |
| number | number | indexed | Nomor project (dari `VITE_GITHUB_PROJECT_NUMBERS`) |
| title | string | NOT NULL | Nama project |
| isSynced | boolean | default true | Apakah disinkronkan |
| cursor | string | NULL | Cursor pagination untuk melanjutkan backfill |
| lastSyncedAt | string (ISO) | NULL | Sync sukses terakhir |

#### statusMappings
| Field | Tipe | Constraint | Deskripsi |
|---|---|---|---|
| id | string | PK | `projectId:githubStatusName` |
| projectId | string | indexed | Project |
| githubStatusName | string | UNIQUE per project | Nama status di GitHub |
| category | string | NOT NULL | `backlog`, `in_progress`, `in_review`, `done` |

#### storyPointMaster
Di-seed dengan 33 baris (11 kategori x 3 level).

| Field | Tipe | Constraint | Deskripsi |
|---|---|---|---|
| id | string | PK | `taskCategory:level` |
| taskCategory | string | NOT NULL | `bug`, `enhance`, `slicing`, `integration`, `refactor`, `test`, `list_endpoint`, `security`, `setup_configuration`, `analisis`, `wireframe` |
| level | string | NOT NULL | `simple`, `medium`, `complex` |
| points | number | NOT NULL, >= 0 | SP Master |
| isConfirmed | boolean | default true | `false` untuk nilai usulan (4 kategori baru) |
| updatedAt | string (ISO) | NOT NULL | Audit |
| (unik) | | UNIQUE (taskCategory, level) | Satu nilai per kombinasi |

#### iterations
| Field | Tipe | Constraint | Deskripsi |
|---|---|---|---|
| id | string | PK | ID iterasi di GitHub |
| projectId | string | indexed | Project |
| title | string | NOT NULL | Nama sprint |
| startDate / endDate | string (date) | NOT NULL | Rentang sprint |

#### workItems
| Field | Tipe | Constraint | Deskripsi |
|---|---|---|---|
| id | string | PK | Node ID item (issue/PR/draft) |
| projectId | string | indexed | Project |
| iterationId | string | NULL, indexed | Iterasi saat ini |
| spMasterId | string | NULL | Baris master SP yang dipakai |
| type | string | NOT NULL | `issue`, `pull_request`, `draft_issue` |
| number | number | NULL | Nomor issue/PR (NULL untuk draft) |
| title | string | NOT NULL | Judul (di-render sebagai teks, bukan HTML) |
| url | string | NULL | Tautan ke GitHub |
| state | string | NOT NULL | `open`, `closed`, `merged` |
| currentStatus | string | NULL, indexed | Status saat ini di project |
| taskCategory | string | NULL | Kategori ternormalisasi (mis. `bug`) |
| level | string | NULL | `simple`, `medium`, `complex` |
| estimateHours | number | NULL, >= 0 | Nilai field *ESTIMASI (Hours)* |
| spBase | number | NULL | SP Master saat dihitung |
| storyPoints | number | NULL | SP akhir = `spBase + estimateHours` |
| spStatus | string | NOT NULL, default `incomplete` | `complete`, `incomplete`, `unmapped` |
| dueDate | string (date) | NULL | Tenggat |
| githubCreatedAt | string (ISO) | NOT NULL | Waktu dibuat di GitHub |
| githubUpdatedAt | string (ISO) | indexed | Waktu update terakhir di GitHub |
| closedAt | string (ISO) | NULL, indexed | Waktu ditutup/Done |
| mergedAt | string (ISO) | NULL | Waktu merge (PR) |
| readyForReviewAt | string (ISO) | NULL | Waktu PR siap direview |
| assigneeIds | string[] | multiEntry index | ID anggota yang ditugaskan |
| labels | string[] | NULL | Label GitHub |
| isDeleted | boolean | default false | Soft delete |

#### statusHistory
| Field | Tipe | Constraint | Deskripsi |
|---|---|---|---|
| id | number | PK, auto-increment | ID |
| workItemId | string | indexed | Item |
| fromStatus | string | NULL | Status sebelumnya |
| toStatus | string | NOT NULL | Status baru |
| changedAt | string (ISO) | NOT NULL | Waktu perubahan |
| source | string | NOT NULL | `github_event` (akurat) atau `observed` (perkiraan, waktu terdeteksi saat sync) |

#### prReviews
| Field | Tipe | Constraint | Deskripsi |
|---|---|---|---|
| id | string | PK | Node ID review |
| workItemId | string | indexed | PR terkait |
| reviewerId | string | NULL | Reviewer (NULL bila bukan anggota terdaftar) |
| state | string | NOT NULL | `approved`, `changes_requested`, `commented` |
| submittedAt | string (ISO) | NOT NULL | Waktu review |

#### members
Diisi otomatis dari data GitHub (anggota organisasi, assignee, reviewer).

| Field | Tipe | Constraint | Deskripsi |
|---|---|---|---|
| id | string | PK | Node ID user GitHub |
| login | string | indexed | Username GitHub |
| name | string | NULL | Nama tampilan |
| avatarUrl | string | NULL | URL avatar |
| isActive | boolean | default true | Status keanggotaan |

#### teams
| Field | Tipe | Constraint | Deskripsi |
|---|---|---|---|
| id | string | PK | ID tim (dibuat aplikasi) |
| name | string | UNIQUE | Nama tim |
| memberIds | string[] | NOT NULL | Anggota tim (satu anggota boleh di banyak tim) |

#### kpiTargets
| Field | Tipe | Constraint | Deskripsi |
|---|---|---|---|
| id | string | PK | ID |
| teamId | string | indexed | Tim |
| kpiKey | string | indexed | Mis. `velocity`, `cycle_time_median` |
| targetValue | number | NOT NULL | Nilai target |
| comparator | string | NOT NULL | `gte` atau `lte` |
| validFrom / validTo | string (date) | NOT NULL / NULL | Masa berlaku |

#### syncRuns
| Field | Tipe | Constraint | Deskripsi |
|---|---|---|---|
| id | number | PK, auto-increment | ID |
| projectId | string | indexed | Project |
| runType | string | NOT NULL | `backfill`, `incremental`, `full_reconcile` |
| status | string | NOT NULL | `running`, `success`, `failed`, `paused_rate_limit` |
| attempts | number | default 0 | Jumlah percobaan |
| itemsProcessed | number | default 0 | Item terproses |
| errorMessage | string | NULL | Detail error (tanpa token) |
| startedAt / finishedAt | string (ISO) | NOT NULL / NULL | Waktu eksekusi |

### Catatan Index, Soft Delete, Audit, Retensi
- **Index:** lihat skema Dexie; indeks majemuk `[projectId+currentStatus]` untuk WIP dan filter status, `*assigneeIds` (multiEntry) untuk filter anggota, `closedAt` untuk periode Done.
- **Seed:** `storyPointMaster` di-seed otomatis saat database pertama dibuat; 4 kategori baru ditandai `isConfirmed = false` dan UI menampilkan penanda "nilai usulan" pada rincian SP terkait.
- **Perhitungan ulang:** perubahan `storyPointMaster` atau field item memicu perhitungan ulang `storyPoints` di Web Worker; KPI dihitung ulang otomatis.
- **Soft delete:** `workItems.isDeleted`; item terhapus/ter-transfer tidak dihitung dalam KPI, riwayat tetap tersimpan.
- **Migrasi skema:** Dexie `version(n)` dengan fungsi upgrade; perubahan skema tidak menghapus data pengguna.
- **Retensi:** `syncRuns` disimpan 30 hari (TBD); data work item disimpan selama pengguna tidak melakukan "Reset data lokal".
- **Penyimpanan:** meminta `navigator.storage.persist()`; menampilkan perkiraan penggunaan kuota (`navigator.storage.estimate()`).
- **Keamanan data:** token GitHub tidak disimpan di IndexedDB. Data bersifat per browser/profil; pada komputer bersama gunakan "Reset data lokal" setelah selesai.
- **Berbagi pengaturan:** hanya `teams`, `statusMappings`, `kpiTargets`, dan `storyPointMaster` yang dapat diekspor/diimpor (FR-20); data item selalu berasal dari sinkronisasi GitHub.

---

## 7. Tech Stack

> Catatan: Vite (versi terbaru) dan Bun adalah permintaan pengguna. Pilihan lainnya adalah **rekomendasi** pragmatis dan dapat disesuaikan dengan keahlian tim.

| Layer | Teknologi | Rasional |
|---|---|---|
| Build tool | **Vite (latest)** dengan template `react-ts` | Dev server cepat, dukungan Web Worker dan `import.meta.env` bawaan |
| Package manager / runner skrip | **Bun** (`bun install`, `bun run dev`, `bun run build`) | Instalasi cepat, satu perintah untuk skrip; menggunakan `bun.lock` |
| Frontend | React + TypeScript | Ekosistem matang untuk dashboard dan grafik. Alternatif: Vue atau Svelte |
| UI / styling | Tailwind CSS (+ shadcn/ui opsional) | Pengembangan UI cepat dan konsisten |
| Grafik | Recharts atau Apache ECharts | Grafik tren, burndown, dan kartu KPI |
| Routing | React Router (atau TanStack Router) | Filter tersimpan di URL (search params) |
| State | Zustand (state UI dan filter) + TanStack Query (cache hasil query lokal) | Ringan dan sederhana |
| Penyimpanan lokal | **IndexedDB via Dexie** (+ `dexie-react-hooks`) | Query berindeks, transaksi, migrasi skema; mampu menangani puluhan ribu record |
| Sinkronisasi | Web Worker (dukungan native Vite), Web Locks API, BroadcastChannel | UI tidak membeku, satu sync lintas tab, notifikasi pembaruan antar tab |
| Klien GitHub | `@octokit/graphql` atau `fetch` + query GraphQL terketik | Membaca `rateLimit`, pagination cursor. CORS diverifikasi saat spike |
| Validasi | Zod (ENV, file impor pengaturan, respons GitHub) | Fail-fast dan aman terhadap data tak terduga |
| Tanggal/zona waktu | date-fns + date-fns-tz | Perhitungan periode berdasarkan `VITE_APP_TIMEZONE` |
| Ekspor | Papa Parse / CSV manual; PDF via print stylesheet atau jsPDF | Ekspor CSV/PDF dari browser |
| Testing | Vitest (unit: rumus SP, KPI, normalisasi kategori), Testing Library, Playwright (E2E dengan GitHub API di-mock), `fake-indexeddb` | Rumus SP dan KPI wajib diuji dengan data sampel (termasuk contoh Task A: Bug Simple 1 jam = 2 SP) |
| Kualitas kode | ESLint + Prettier (atau Biome), TypeScript strict | Konsistensi |
| CI/CD | GitHub Actions dengan `oven-sh/setup-bun` (lint, test, build) | Satu ekosistem dengan repo |
| Hosting | Lokal (`bun run dev`) atau static host privat (Nginx/Caddy di belakang VPN/IP allowlist) | Sesuai NFR-04; **tidak untuk hosting publik** |
| Monitoring | Log in-app (`syncRuns`), Sentry browser (opsional) | Tanpa server log |

---

## Lampiran A: Setup Awal (Referensi)

```bash
bun create vite@latest team-kpi-dashboard --template react-ts
cd team-kpi-dashboard
bun install
bun add dexie dexie-react-hooks zod zustand @tanstack/react-query react-router-dom date-fns date-fns-tz recharts
bun add -d vitest fake-indexeddb @testing-library/react tailwindcss
cp .env.example .env.local   # isi VITE_GITHUB_TOKEN dan variabel lain, jangan di-commit
bun run dev                  # pengembangan
bun run build && bun run preview   # build produksi (lokal/privat)
```

`.gitignore` wajib memuat `.env.local` dan `.env.*.local`.

## Lampiran B: Roadmap Fase (Ringkas)

| Fase | Cakupan | Referensi |
|---|---|---|
| **MVP** | SPA tanpa backend (Vite + Bun), koneksi GitHub via ENV, sinkronisasi ke IndexedDB (polling), Master SP dan perhitungan SP, KPI inti, Overview + filter, drill-down, kualitas data, tim dan mapping status | FR-01 s.d. FR-13 |
| **Fase 2** | Target KPI, Sprint Report, kontribusi anggota, ekspor CSV/PDF, status sync lengkap, edit master SP, ekspor/impor pengaturan | FR-14 s.d. FR-20 |
| **Fase 3** | Backend tipis + database bersama, login GitHub OAuth + RBAC, webhook, notifikasi, laporan mingguan otomatis | FR-21 |
