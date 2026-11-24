# Team KPI Dashboard

SPA (Vite + React + Bun) yang menghitung KPI tim dan Story Point dari GitHub Projects v2. Data disinkronkan dari browser ke IndexedDB; permintaan ke GitHub lewat proxy kecil di server (lokal: sesi `gh`; Vercel: token server + password tim). Spesifikasi: [`PRD-Team-KPI-Dashboard.md`](./PRD-Team-KPI-Dashboard.md).

## Koneksi GitHub otomatis

Tidak perlu mengisi token di `.env`. Saat dashboard dibuka, server (`bun run dev` / `bun run preview`) mengambil token dari sesi GitHub CLI di komputer itu (`gh auth token`) dan meneruskan query lewat `/api/github/graphql` (`server/githubProxy.ts`). Bila belum login, dashboard menampilkan layar "Hubungkan GitHub" dan otomatis tersambung begitu login selesai:

```bash
gh auth login --scopes read:project,read:org
# sudah login tapi scope kurang:
gh auth refresh -s read:project,read:org
```

- Token **tidak pernah dikirim ke browser** dan tidak ada di bundle. CSP `connect-src 'self'`.
- Proxy hanya meneruskan **query baca** (mutation ditolak), mewajibkan header `X-Team-Kpi`, dan menolak origin lain.
- Opsional untuk mesin tanpa `gh`: isi `GITHUB_TOKEN=` (tanpa awalan `VITE_`) di `.env.local`; nilainya hanya dibaca server.
- Mode lokal: siapa pun yang dapat membuka server dashboard memakai akses GitHub akun tersebut, jadi jalankan hanya secara lokal/jaringan privat. Untuk hosting publik lihat **Deploy ke Vercel** di bawah.

## Deploy ke Vercel (password tim)

Di Vercel tidak ada `gh` CLI. Server memakai **satu token GitHub** yang disimpan di Vercel, dan dashboard dikunci dengan **satu password tim**. Proxy yang sama berjalan sebagai Vercel Functions (`api/` → `server/vercel.ts`). Tidak perlu membuat OAuth App.

1. **Buat token** (akun yang punya akses ke project FE-TASK): GitHub → Settings → Developer settings → Personal access tokens → *Tokens (classic)* → scope `repo`, `read:org`, `read:project`.
   Bisa juga memakai hasil `gh auth token`, tetapi token itu ikut tercabut bila akun tersebut `gh auth logout`.
2. **Environment Variables** di Vercel → Settings:
   - `GITHUB_TOKEN`: token dari langkah 1
   - `DASHBOARD_PASSWORD`: password tim (≥ 10 karakter; makin panjang makin aman)
   - semua `VITE_*` dari `.env.example` (dipakai saat build; `.env` tidak ikut ke Vercel)
3. **Redeploy.** Tim membuka dashboard → isi password → dashboard sinkron otomatis. Sesi berlaku 7 hari; tombol *Keluar* di bagian atas.

Keamanan:
- `GITHUB_TOKEN` hanya dibaca server, tidak pernah dikirim ke browser. Setelah password benar, browser hanya mendapat cookie sesi terenkripsi (`HttpOnly; Secure; SameSite=Lax`).
- Tanpa `DASHBOARD_PASSWORD`, token **tidak dipakai** (API menolak, layar menampilkan instruksi konfigurasi), jadi data tidak pernah terbuka publik.
- Proxy hanya meneruskan query baca (mutation ditolak) walaupun token punya izin tulis. Password salah diperlambat ±0,8 detik per percobaan.
- Ganti `DASHBOARD_PASSWORD` atau `GITHUB_TOKEN` lalu redeploy = semua sesi otomatis keluar.
- Semua pengguna melihat data lewat akses akun pemilik token. Data hasil sinkron tersimpan di IndexedDB browser masing-masing; di komputer bersama pakai *Reset data lokal*.

Opsional, login per orang: isi `GITHUB_OAUTH_CLIENT_ID`, `GITHUB_OAUTH_CLIENT_SECRET`, `SESSION_SECRET` (dari sebuah GitHub OAuth App dengan callback `https://<domain>/api/auth/callback`). Bila diisi, mode "Masuk dengan GitHub" (hanya anggota org) menggantikan password tim.

## Menjalankan

```bash
bun install
cp .env.example .env.local     # isi org, nomor project, nama field (token tidak perlu)
bun run dev                    # http://localhost:5173
bun run build && bun run preview   # build produksi (dengan CSP)
bun run test                   # unit test (Vitest)
bun run typecheck && bun run lint
```

Akun `gh` perlu scope `read:project` (atau `project`), `read:org`, dan akses baca ke repo terkait (`repo`).

## Bintang leaderboard

Bintang diberikan kepada 2 peringkat teratas poin tertinggi dengan minimal 145 SP selesai pada periode. Angkanya ada di `src/domain/leaderboard.ts` (`STAR_SLOTS`, `STAR_MIN_SP`).

## Mode tampilan

Gelap (default) atau terang, dipilih di bagian bawah sidebar dan diingat per browser. Cetak/PDF selalu terang.

## Daily Standup Meeting (DSM)

- **DSM → Standup harian**: satu akun mencatat task tiap PIC per tanggal (rencana, hasil, SP dikerjakan, kendala, kehadiran), lalu **Tutup hari**. SP task beberapa hari diisi per hari; totalnya tidak bisa melebihi SP task.
- **DSM → Laporan bulanan**: rekap bulanan per hari dan per PIC, matriks, kendala, CSV, dan cetak/PDF. Memakai tanggal DSM (bukan Month/Years). Task Rejected ikut laporan, tidak ikut KPI.
- **Pengaturan → DSM**: maksimal SP per hari (umum dan per PIC), peringatan atau blokir, hari kerja, cadangan.
- **Link Project** di atas halaman Standup harian: project tersinkron tampil otomatis, tautan lain bisa ditambah/dihapus (hanya http/https, ikut cadangan). Menambah task juga bisa dengan menempel link issue atau link panel Project.
- Data tersimpan di IndexedDB `team-kpi-dsm` pada **satu browser dan satu alamat** (localhost dan Vercel tidak berbagi data). Tidak ikut terhapus oleh "Reset data lokal". Cadangkan JSON secara rutin.

## Struktur

| Path | Isi |
|---|---|
| `src/config/env.ts` | Validasi ENV dengan Zod (fail-fast, nilai token tidak pernah ditampilkan) |
| `src/db/` | Skema Dexie/IndexedDB (PRD §6) dan seed Master SP |
| `src/domain/storyPoint.ts` | Master SP, normalisasi kategori/level, `SP = SP Master + ESTIMASI (Hours)` |
| `src/domain/kpi.ts` | KPI Engine, berisi fungsi murni (12 KPI, velocity, tren, sprint report, kontribusi) |
| `server/githubProxy.ts` | Proxy GitHub di dev/preview server: token dari `gh auth token`, hanya query baca |
| `server/oauth.ts`, `server/vercel.ts`, `api/` | Login hosting (password tim, atau OAuth opsional; cookie terenkripsi) dan Vercel Functions |
| `src/sync/` | Klien GraphQL (rate limit, retry), Sync Engine, Web Worker + Web Locks, status sesi GitHub |
| `src/dsm/`, `src/domain/dsm.ts` | DSM: database lokal terpisah, repository, cadangan, aturan SP harian dan laporan |
| `src/kpi/` | Worker KPI (liveQuery Dexie, hitung ulang otomatis saat data berubah) |
| `src/ui/` | Halaman: Overview, Sprint Report, Kontribusi, Perlu dilengkapi, Status Sinkronisasi, Pengaturan |
| `tests/` | Unit test: rumus SP (Task A/B/C), KPI, sync engine (GitHub di-mock + fake-indexeddb), proxy GitHub, ENV, impor/ekspor |

## Keputusan implementasi (perlu diketahui)

- **Sinkronisasi inkremental** = paginasi penuh item project (100 per halaman) dengan upsert idempoten. GitHub Projects v2 tidak menyediakan filter `updatedAt` pada item, jadi pendekatan ini sekaligus dipakai untuk rekonsiliasi soft delete. Biaya: sekitar 1 poin GraphQL per halaman, jadi 10.000 item ≈ 100 poin per sync. Interval polling otomatis diperpanjang bila sisa rate limit < 25%.
- **Resumable:** cursor dan `activeRunId` disimpan per project. Item yang tidak terlihat sampai run selesai ditandai `isDeleted`.
- **Riwayat status** hanya dari pengamatan antar-sync (`source = observed`, waktu = `updatedAt` item project). Event timeline status Projects v2 belum dipakai (technical spike, Open Question #8). Akibatnya, item yang sudah Done saat backfill pertama **tidak punya Cycle Time** (dikecualikan dan jumlahnya ditampilkan). Cycle Time akan terisi untuk pekerjaan setelah aplikasi mulai dipakai.
- **Waktu Done** = `closedAt`/`mergedAt`. Bila item Done tetapi issue belum ditutup (atau draft), dipakai waktu transisi ke status Done (perkiraan).
- **Task = issue/draft di project, bukan PR.** PR yang menjadi item project tidak dihitung sebagai task (field-nya tidak diisi tim dan pekerjaannya sudah tercatat di issue). PR hanya dipakai untuk PR Review/Merge Time dan jumlah review.
- **Periode = field Month + Years project** (`VITE_GITHUB_FIELD_MONTH`/`_YEAR`), sama seperti filter `month:Oktober years:2026` di GitHub; filter dashboard memilih bulan. Task tanpa Month/Years tidak masuk periode mana pun. Project yang tidak memakai field itu sama sekali memakai tanggal selesai.
- **Rumus SP** mengikuti asumsi PRD: 1 jam = 1 poin (Open Question #1). Nilai Master SP untuk 4 kategori baru ditandai "nilai usulan" dan dapat dikonfirmasi di Pengaturan → Master Story Point.
- **Scope creep** di Sprint Report diperkirakan dari item yang dibuat setelah sprint dimulai, karena waktu item masuk ke iterasi tidak tersedia.
- **CSP** dipasang lewat `<meta>` hanya pada build produksi. Dev server Vite memerlukan skrip inline untuk HMR.
- **Ekspor PDF** memakai print stylesheet browser (`window.print()`).

## Belum diimplementasikan

- E2E Playwright (PRD §7). CI GitHub Actions tersedia di `.github/workflows/ci.yml`.
- Pengambilan event timeline status dari GitHub (lihat di atas).
- Fase 3 (backend, OAuth, webhook).
