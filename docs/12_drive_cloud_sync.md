# ☁️ 12. Sinkronisasi Cloud Google Drive

> Status: diterapkan di branch `feat/drive-cloud-sync` (dari `main` fb6d82b),
> belum di-merge, belum di-deploy. PR/merge dan uji live di HP dilakukan
> lewat browser setelah branch ini ditinjau.

## 12.1 Mengapa Drive, dan mengapa bukan Firebase

Madrasah adalah local-first: IndexedDB di perangkat adalah sumber
kebenaran, aplikasi tetap jalan penuh tanpa internet. Yang ditambahkan
di sini hanyalah **salinan cloud dari backup terpadu JSON v2** di Google
Drive akun pengguna sendiri — bukan database cloud baru.

Alasan Drive dipilih (keputusan Egi, 9 Des 2026):

- Akun `egisetia8.8.8@gmail.com` sudah Google AI Plus 400 GB; pemakaian
  live 9 Des 2026 baru 3,8 GB (0,95%). Tidak ada biaya baru, tidak ada
  billing baru, tidak ada vendor baru.
- Data tetap milik pengguna, di Drive-nya sendiri (kedaulatan data,
  sesuai prinsip Madrasah).
- Tidak ada backend baru: sinkronisasi berjalan dari peramban lewat
  Google Identity Services (GIS) + Drive REST API, hanya `fetch`.
- Firebase/Supabase akan memaksa penulisan ulang lapisan penyimpanan,
  proyek Cloud baru, dan aturan keamanan baru — risiko lebih besar untuk
  kebutuhan satu pengguna, dua perangkat (HP + laptop).

Yang **bukan** bagian dari fitur ini: sinkronisasi real-time,
multi-pengguna, berbagi, dan sinkronisasi otomatis NotebookLM
(NotebookLM tidak punya API — tetap unggah manual).

## 12.2 Arsitektur

```
HP / Laptop (IndexedDB, 8 store)          Google Drive (akun pengguna)
┌─────────────────────────────┐            ┌──────────────────────────────┐
│ Zustand stores              │            │ Folder: "02 Madrasah"      │
│  -> exportUnifiedBackup()   │──unggah──▶ │  madrasah-backup-v2.json   │
│  <- importUnifiedBackup()   │──unduh───  │  madrasah-backup-v2-*.json  │
│  (backup lokal dulu)        │            │  madrasah-backup-v2-       │
└─────────────────────────────┘            │  konflik-*.json            │
        ▲                                  └──────────────────────────────┘
        │  src/store/driveSyncStore.ts (status + debounce 30 dtk)
        │  src/lib/driveClient.ts (GIS + Drive REST, fetch saja)
        │  src/utils/driveSync.ts (logika murni, teruji)
```

Komponen:

| Berkas | Peran |
|---|---|
| `src/utils/driveSync.ts` | Logika murni: amplop sync, keputusan upload/download/konflik, nama berkas. Teruji `node:test`. |
| `src/lib/driveClient.ts` | GIS (lazy load `https://accounts.google.com/gsi/client`), token OAuth, Drive REST (list, cari/buat folder, unduh, unggah multipart, perbarui). Token hanya di memori. |
| `src/store/driveSyncStore.ts` | Status Drive, token di memori, `syncNow`, penyelesaian konflik, debounce unggah, pengamat tulis lokal (`useDriveSyncWatcher`, dipanggil dari `App.tsx`). |
| `src/modules/settings/SettingsPage.tsx` | Seksi "Sinkronisasi Cloud — Google Drive" + seksi "Space & NotebookLM" + dialog konfirmasi impor Space. |
| `src/components/ui/GlobalSyncBadge.tsx` | Menampilkan status Drive (Drive / Drive... / Konflik Drive / Peringatan Drive) bila terhubung; bila tidak, tetap menampilkan status lokal seperti sebelumnya. |
| `src/utils/spaceInterchange.ts` | Format `madrasah-space-v1`, pratinjau gabungan add-only, dan generator paket sumber NotebookLM. |

## 12.3 Amplop sinkronisasi

Berkas utama di Drive: `madrasah-backup-v2.json`. Isinya amplop
`madrasah-drive-sync-v1` v1:

```json
{
  "_madrasah_drive_sync": true,
  "format": "madrasah-drive-sync-v1",
  "version": 1,
  "timestamp": "<stempel waktu backup v2, ISO>",
  "deviceId": "<uuid perangkat, dibuat sekali dan disimpan lokal>",
  "deviceLabel": "opsional",
  "backup": { "_madrasah_backup": true, "format": "madrasah-local-v2", "version": 2, "...": "..." }
}
```

Validasi sebelum restore: amplop harus lolos `parseDriveSyncEnvelope`
dan backup di dalamnya harus lolos `validateAndPreviewBackup`.
Berkas rusak atau format lain ditolak sebelum ada data yang ditimpa.

## 12.4 Keputusan sinkronisasi (`decideSyncAction`)

| Keadaan | Keputusan |
|---|---|
| Berkas belum ada di Drive | `upload-first-time` |
| Lokal dan Drive sama-sama berubah sejak sinkron terakhir | `conflict` — berhenti, minta pilihan pengguna |
| Hanya Drive yang berubah | `download` |
| Hanya lokal yang berubah | `upload` |
| Tidak ada yang berubah | `up-to-date` |
| Belum pernah sinkron | sisi yang stempel waktunya lebih baru menang |

## 12.5 Konflik dan cadangan — tidak ada penimpaan diam-diam

- **Sebelum memulihkan versi Drive**, data lokal saat itu diunggah dulu
  ke Drive sebagai berkas berversi
  `madrasah-backup-v2-<tanggal>.json`.
- **Konflik:** tidak ada yang diunduh atau diunggah otomatis. Pengguna
  memilih di Pengaturan:
  - *Pakai Versi Lokal* — versi Drive saat itu disimpan dulu sebagai
    `madrasah-backup-v2-konflik-<stempel>.json`, lalu versi lokal diunggah.
  - *Pakai Versi Drive* — versi lokal saat itu disimpan dulu sebagai
    salinan konflik, lalu versi Drive dipulihkan (aplikasi memuat ulang).
- Unggah otomatis hanya berjalan bila keputusannya `upload` /
  `upload-first-time`. Bila keputusannya `download` atau `conflict`,
  unggah otomatis tidak mengunduh apa pun; pengguna memutuskan manual.

## 12.6 Folder Drive — batasan scope `drive.file`

Scope yang dipakai: `https://www.googleapis.com/auth/drive.file`.
Dengan scope ini aplikasi hanya dapat melihat berkas/folder yang ia
buat sendiri atau yang dibuka dengannya. Folder "02 Madrasah" yang
dibuat tangan di Drive **belum tentu terlihat** oleh aplikasi.

Perilaku `ensureSyncFolder()`:

1. Cari folder bernama "02 Madrasah" — bila ditemukan, pakai itu.
2. Bila tidak ditemukan, cari/buat folder aplikasi
   "Madrasah — Cloud Sync" dan pakai itu. Nama folder yang dipakai
   ditampilkan di Pengaturan.

Bila Egi ingin berkas persis di dalam folder "02 Madrasah" buatannya,
caranya: setelah sinkronisasi pertama, pindahkan berkas
`madrasah-backup-v2.json` dari folder aplikasi ke "02 Madrasah" di
aplikasi Drive, atau buka folder itu dengan aplikasi Madrasah lewat
pemilih berkas Drive (langkah lanjutan, di luar Fase 1 ini).

## 12.7 Penyiapan (sekali, gratis, tanpa billing)

1. Google Cloud Console → APIs & Services → Credentials → buat
   **OAuth client ID (Web)** di proyek yang sama dengan akun
   `egisetia8.8.8@gmail.com`. Aktifkan **Google Drive API**.
2. Authorized JavaScript origins: `https://madrasah-ai-workspace.vercel.app`
   (dan `http://localhost:5173` untuk pengembangan lokal).
3. Salin Client ID (ini ID publik, bukan rahasia) ke variabel
   `VITE_GOOGLE_DRIVE_CLIENT_ID` di Vercel (Production + Preview),
   lalu deploy ulang. Tanpa variabel ini, Pengaturan menampilkan
   panduan dan tombol Hubungkan nonaktif.
4. Tidak ada `client_secret`, tidak ada kunci layanan, tidak ada
   penagihan. Client ID tidak boleh di-commit sebagai nilai —
   `.env.example` hanya berisi nama variabel kosong.

## 12.8 Cara memakai (HP + laptop)

1. HP: buka Madrasah → Pengaturan → Sinkronisasi Cloud → Hubungkan
   Google Drive → pilih akun `egisetia8.8.8@gmail.com` → izinkan akses
   `drive.file` → tekan **Sinkronkan Sekarang**. Berkas
   `madrasah-backup-v2.json` muncul di Drive.
2. Laptop: buka Madrasah di laptop → Pengaturan → Hubungkan Google
   Drive dengan akun yang sama → **Sinkronkan Sekarang**. Karena
   Drive lebih baru, data lokal laptop dicadangkan dulu ke Drive
   sebagai berkas berversi, lalu versi Drive dipulihkan. Aplikasi
   memuat ulang dengan data yang sama seperti di HP.
3. Sehari-hari: cukup tekan Sinkronkan Sekarang sesekali, atau biarkan
   unggah otomatis (30 detik setelah ada perubahan, bila terhubung).
   Bila muncul "Konflik Drive", buka Pengaturan dan pilih versinya —
   versi yang kalah tetap tersimpan sebagai salinan konflik.

## 12.9 Format pertukaran Space (`madrasah-space-v1`)

Space "Madrasah dan NotebookLM" (slug `madrasah-dan-notebooklm`) dan
Madrasah PWA bertukar data lewat JSON `madrasah-space-v1` v1.
Spesifikasi lengkap dan perubahan Space yang masih diperlukan ada di
`workspace/goals/madrasah-pwa-audit-fix/files/spesifikasi-space-drive-sync.md`.

Ringkasan format:

```json
{
  "_madrasah_space_interchange": true,
  "format": "madrasah-space-v1",
  "version": 1,
  "exportedAt": "<ISO>",
  "source": "space-madrasah-dan-notebooklm",
  "books": [{ "spaceBookId": 1, "title": "...", "author": "...", "totalPages": 171, "currentPage": 10, "status": "berjalan", "monthLabel": "Des 2026", "phase": 1, "dailyTarget": 10 }],
  "readingLogs": [{ "id": "...", "spaceBookId": 1, "bookTitle": "...", "date": "<ISO>", "pageFrom": 1, "pageTo": 10, "pagesRead": 10, "status": "sudah" }],
  "notes": [{ "id": "...", "spaceBookId": 1, "bookTitle": "...", "kind": "catatan|istilah|pertanyaan", "title": "...", "content": "...", "createdAt": "<ISO>", "resolved": false }],
  "dailyPlan": [{ "date": "2026-12-10", "spaceBookId": 1, "pageFrom": 1, "pageTo": 10, "status": "menunggu" }]
}
```

- **Kunci pencocokan adalah judul yang dinormalisasi** (+ penulis),
  bukan id: Space memakai id numerik, Madrasah memakai UUID.
- **Impor add-only:** pratinjau dulu (`mergeSpaceInterchangeIntoMadrasahPreview`),
  hanya yang belum ada yang ditambahkan; yang sudah ada dilewati.
  Tidak ada penghapusan dan tidak ada penimpaan.
- Catatan Space jenis `pertanyaan` masuk sebagai catatan Madrasah
  berjudul `[Pertanyaan untuk guru] ...`.
- Status Space `selesai` → `finished`, `berjalan` → `reading`,
  lainnya → `wishlist`.

## 12.10 NotebookLM — tetap manual, paketnya sudah disiapkan

NotebookLM tidak punya API, jadi tidak ada sinkronisasi otomatis
ke NotebookLM. Yang disediakan Madrasah adalah **generator paket
sumber** (`buildNotebookSourcePack`, tombol "Unduh Paket NotebookLM"
di Pengaturan): instruksi notebook yang sama, template catatan per
buku yang sama, dan 5 prompt perisai yang sama seperti paket Fase 1
(`workspace/goals/madrasah-pwa-audit-fix/files/paket-notebooklm-fase-1.md`),
diisi dengan buku dan catatan yang sedang berjalan. Berkas paket itu
diunggah tangan sebagai sumber pertama di notebook fase yang
bersangkutan. Spesifikasi lengkap ada di dokumen spesifikasi Space.

## 12.11 Pengujian

- `npm run lint` — `tsc --noEmit`, bersih (tanpa `any` baru).
- `npm test` — 110 tes lolos (99 baseline + 11 baru):
  `src/utils/driveSync.test.ts` (amplop, nama berkas, matriks keputusan)
  dan `src/utils/spaceInterchange.test.ts` (validasi format, ekspor,
  gabungan add-only, paket NotebookLM).
- `npm run build` — build Vite + server berhasil.
- Belum diuji live: login Google di HP, unggah/unduh Drive sungguhan,
  konflik dua perangkat, dan restore di HP Egi. Itu langkah uji live
  setelah PR di-merge (lihat 12.12).

## 12.12 Langkah berikut (PR via browser, lalu uji live)

1. Tinjau diff branch `feat/drive-cloud-sync` (lihat ringkasan di bawah).
2. Buka PR dari branch itu ke `main` lewat browser (login halazure,
   GitHub connector read-only sehingga PR dibuat lewat browser).
3. Merge setelah tinjauan; Vercel deploy otomatis ke
   `madrasah-ai-workspace.vercel.app`.
4. Atur `VITE_GOOGLE_DRIVE_CLIENT_ID` di Vercel bila belum, deploy ulang.
5. Uji live di HP Egi: hubungkan Drive → Sinkronkan → cek berkas di
   Drive → buka di laptop → Sinkronkan → pastikan data sama →
   ubah di kedua perangkat → pastikan muncul dialog konflik, bukan
   penimpaan diam-diam.
