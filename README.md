# Team KPI Dashboard

SPA tanpa backend (Vite + React + Bun) yang menghitung KPI tim dan Story Point dari GitHub Projects v2. Data disinkronkan dari browser ke IndexedDB. Spesifikasi: [`PRD-Team-KPI-Dashboard.md`](./PRD-Team-KPI-Dashboard.md).

> **Peringatan keamanan (NFR-04).** Semua variabel `VITE_*`, termasuk token GitHub, **tertanam di bundle JavaScript**. Jalankan hanya secara lokal atau di jaringan privat (VPN/IP allowlist). Jangan deploy ke hosting publik. Pakai fine-grained PAT read-only berumur pendek.

## Menjalankan

```bash
bun install
cp .env.example .env.local     # isi token, org, nomor project
bun run dev                    # http://localhost:5173
bun run build && bun run preview   # build produksi (dengan CSP)
bun run test                   # unit test (Vitest)
bun run typecheck && bun run lint
```

Izin token (fine-grained PAT, resource owner = organisasi): **Organization → Projects: Read**, **Repository → Issues / Pull requests / Metadata: Read** untuk repo terkait, dan **Organization → Members: Read** (opsional, untuk status aktif anggota). Cek ulang terhadap dokumentasi GitHub.

## Struktur

| Path | Isi |
|---|---|
| `src/config/env.ts` | Validasi ENV dengan Zod (fail-fast, nilai token tidak pernah ditampilkan) |
| `src/db/` | Skema Dexie/IndexedDB (PRD §6) dan seed Master SP |
| `src/domain/storyPoint.ts` | Master SP, normalisasi kategori/level, `SP = SP Master + ESTIMASI (Hours)` |
| `src/domain/kpi.ts` | KPI Engine, berisi fungsi murni (12 KPI, velocity, tren, sprint report, kontribusi) |
| `src/sync/` | Klien GraphQL (rate limit, retry), Sync Engine, Web Worker + Web Locks |
| `src/kpi/` | Worker KPI (liveQuery Dexie, hitung ulang otomatis saat data berubah) |
| `src/ui/` | Halaman: Overview, Sprint Report, Kontribusi, Perlu dilengkapi, Status Sinkronisasi, Pengaturan |
| `tests/` | Unit test: rumus SP (Task A/B/C), KPI, sync engine (GitHub di-mock + fake-indexeddb), ENV, impor/ekspor |

## Keputusan implementasi (perlu diketahui)

- **Sinkronisasi inkremental** = paginasi penuh item project (100 per halaman) dengan upsert idempoten. GitHub Projects v2 tidak menyediakan filter `updatedAt` pada item, jadi pendekatan ini sekaligus dipakai untuk rekonsiliasi soft delete. Biaya: sekitar 1 poin GraphQL per halaman, jadi 10.000 item ≈ 100 poin per sync. Interval polling otomatis diperpanjang bila sisa rate limit < 25%.
- **Resumable:** cursor dan `activeRunId` disimpan per project. Item yang tidak terlihat sampai run selesai ditandai `isDeleted`.
- **Riwayat status** hanya dari pengamatan antar-sync (`source = observed`, waktu = `updatedAt` item project). Event timeline status Projects v2 belum dipakai (technical spike, Open Question #8). Akibatnya, item yang sudah Done saat backfill pertama **tidak punya Cycle Time** (dikecualikan dan jumlahnya ditampilkan). Cycle Time akan terisi untuk pekerjaan setelah aplikasi mulai dipakai.
- **Waktu Done** = `closedAt`/`mergedAt`. Bila item Done tetapi issue belum ditutup (atau draft), dipakai waktu transisi ke status Done (perkiraan).
- **SP untuk PR** dihitung bila field lengkap (Open Question #5 belum dijawab). PR Review/Merge Time hanya dari PR yang menjadi item project.
- **Rumus SP** mengikuti asumsi PRD: 1 jam = 1 poin (Open Question #1). Nilai Master SP untuk 4 kategori baru ditandai "nilai usulan" dan dapat dikonfirmasi di Pengaturan → Master Story Point.
- **Scope creep** di Sprint Report diperkirakan dari item yang dibuat setelah sprint dimulai, karena waktu item masuk ke iterasi tidak tersedia.
- **CSP** dipasang lewat `<meta>` hanya pada build produksi. Dev server Vite memerlukan skrip inline untuk HMR.
- **Ekspor PDF** memakai print stylesheet browser (`window.print()`).

## Belum diimplementasikan

- E2E Playwright (PRD §7). CI GitHub Actions tersedia di `.github/workflows/ci.yml`.
- Pengambilan event timeline status dari GitHub (lihat di atas).
- Fase 3 (backend, OAuth, webhook).
