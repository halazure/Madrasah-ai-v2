# 🗺️ 07. Peta Jalan Pengembangan (Roadmap) dan Changelog

Dokumen ini melacak visi pengembangan fungsionalitas **Madrasah — Personal Knowledge Operating System** serta mencatat riwayat pembaruan sistem yang telah diimplementasikan.

---

## 7.1 Peta Jalan Pengembangan (Roadmap)

Pengembangan **Madrasah** dibagi ke dalam tiga fase strategis untuk membangun sistem operasi pengetahuan personal yang tenang, jujur secara epistemik, dan berdaulat penuh atas datanya sendiri.

### Fase 1: Fondasi Kokoh & PKOS Inti (Selesai)
- [x] **Bahasa Visual Monokrom Terpadu**: Pembersihan total palet warna sekunder menuju nuansa monokrom hitam-putih-slate murni.
- [x] **Zettelkasten & AI Copilot**: Manajemen catatan Markdown + KaTeX hierarkis lengkap dengan saran tag dan koneksi relasional berbasis AI.
- [x] **Visualisasi Graf Pengetahuan**: Jaringan kognitif interaktif bertenaga D3.js dengan penyorotan simpul dan laci detail seluler.
- [x] **Latihan Memori SM-2**: Implementasi algoritma SuperMemo-2 lengkap dengan *AI Flashcard Generator* dan *AI Grading Assistant* (ketikan maupun suara).
- [x] **AI Syllabus Planner**: Desain kurikulum otomatis dari topik studi mentah ke dalam fase belajar modular tertaut pustaka rujukan.
- [x] **Studio Menulis Bebas Gangguan**: Lingkungan penulisan esai murni terhubung dengan bank referensi Otak Kedua dan `[[WikiLink]]`.

### Fase 1.5: Lapisan Ta'dib & Fondasi Berpikir-Reflektif (Berjalan)
Perbaikan integritas epistemik di atas fondasi Fase 1 (rincian: `docs/10_tadib_layer_prd.md` dan `docs/11_reading_reflection_connecting_prd.md`).

**A. Lapisan Ta'dib (Provenance & Kejujuran Epistemik AI)**
- [x] **Fase 0 — FR1**: Nilai `verifiedBySystem: false` jujur untuk seluruh relasi `createdBy: 'ai_agent'` pada `autoLinker.ts` dan `useKnowledgeGraph.ts`.
- [x] **Fase 1 — FR2+FR3**: Komponen `ProvenanceBadge` + aksi "Konfirmasi" satu-ketuk (merekam `verifiedAt`) terintegrasi di `NoteDetailPage.tsx` dan `ConceptsPage.tsx`, serta pembedaan visual garis putus-putus di `KnowledgeGraphPage.tsx`.
- [x] **Fase 2 — FR4+FR5**: Field `epistemicDomain` (`umum` / `akidah` / `fiqih` / `tasawuf` / `sejarah`) + penafian konsisten *"Hasil AI — periksa ke sumber sebelum dijadikan pegangan."* di seluruh permukaan keluaran AI.
- [ ] **Fase 3 — Jalur Validasi Ulama**: Gerbang validasi otoritatif lanjutan sebelum dibuka untuk publik eksternal secara luas.

**B. Fondasi Baca–Berpikir–Refleksi–Menyambungkan**
- [x] **Panel Catatan/Konsep Belum Terhubung**: Kueri pasif atas relasi berjumlah 0–1 di `DashboardPage.tsx`.
- [x] **Resurfacing Mingguan**: Catatan `processed` yang tidak disentuh selama >14 hari dimunculkan kembali secara bergilir di `DashboardPage.tsx`.
- [x] **Aksi Konfirmasi Satu-Ketuk**: Menggunakan kembali `ProvenanceBadge` tanpa dialog berlapis.

### Fase 2: Ketahanan Penyimpanan Lokal & Portabilitas Data (Selesai)
- [x] **Zero-Config Local Entry (`authStore.ts` & `LoginPage.tsx`)**: Akses ruang kerja lokal langsung siap pakai di IndexedDB tanpa akun atau kunci cloud eksternal.
- [x] **IndexedDB Multi-Store Registry & Unified Backup (`indexedDbStorage.ts` & `SettingsPage.tsx`)**: Ekspor/impor JSON terpadu lintas seluruh 8 *object store*, ekspor ZIP Markdown, diagnostik kapasitas peramban, dan proteksi *Persistent Storage*.
- [ ] **Sinkronisasi Peer-to-Peer / Eksternal Opsional**: Sinkronisasi lintas-perangkat mandiri di luar platform cloud terpusat (rencana masa depan opsional).

### Fase 3: Kolaborasi, Ekspor Literer, dan Ekosistem Penerbitan (Selesai)
- [x] **Ekspor Format Kaya & Literer (`ExportLiteraryModal.tsx`)**: Ekspor Markdown (+ Frontmatter YAML), cetak bersih PDF terisolasi bertipografi buku, dan unduh **E-Book HTML Mandiri (`.html`)**.
- [x] **Pustaka Kolaboratif (`ShareCurriculumModal.tsx` & `ImportCurriculumModal.tsx`)**: Berbagi silabus belajar dalam format Markdown/JSON serta mengimpor silabus komunitas lengkap dengan penambahan buku rekomendasi ke pustaka lokal.
- [x] **API Penerbitan Pihak Ketiga (`PublishWebhookModal.tsx` & `/api/publishing/webhook`)**: Penerbitan langsung naskah draf ke CMS atau webhook personal via proxy server dengan header `Authorization: Bearer` dan `X-Webhook-Secret`.

---

## 7.2 Riwayat Perubahan (Changelog)

### Visualisasi Neuron Graf Pengetahuan (1 Januari 2027, branch `feat/graph-neuron`)
- Graf Pengetahuan digambar ulang mengikuti visualisasi neuron otak manusia dalam palet slate monokrom: soma bergradien dengan nukleus, dendrit bercabang deterministik per id simpul, akson melengkung dengan bouton sinaptik sebagai penanda arah (menggantikan garis lurus dan mata panah), serta pulsa sinyal menyusuri akson (maksimal 48, menghormati `prefers-reduced-motion`).
- Kerapian layout: ukuran soma menurut derajat relasi, jangkar wilayah lembut per tipe simpul, jarak tautan dan gaya tolak dikencangkan, hover/pilih meredupkan jaringan di luar fokus. Geometri murni di `src/utils/graphNeuron.ts` dengan unit test; logika bisnis graf (filter, pencarian, penautan otomatis, relasi AI putus-putus) tidak berubah.

### Belum dirilis — Mode Scan untuk Upload Sampul Buku (6 Desember 2026, branch `feat/cover-scan-mode`)
Foto sampul hasil jepretan HP diubah menjadi terlihat seperti scan nyata — koreksi perspektif, perataan cahaya, dan potong tepi — bukan sekadar upscale. Penyebab sampul lama kurang tajam: `compressCoverImageFile` mengecilkan sampul ke lebar 360px (kini 900px untuk jalur unggah biasa). Sepenuhnya open source dan gratis, tanpa Gemini/AI berbayar.
* **Pipeline client-side (`scanCover.ts`)**: warp perspektif dari 4 titik sudut (homografi + sampling bilinear, chunked per blok baris agar UI tidak nge-freeze), perataan pencahayaan (iluminasi latar via downscale + blur, dibagi per kanal), auto-levels (persentil 1–99), unsharp mask ringan; output 1200×1600 (3:4) WebP kualitas 0.9. Koreksi orientasi EXIF dibaca dan diterapkan saat foto dimuat. Fungsi murni (homografi, auto-levels, EXIF, orientasi, aspek) tercakup tes unit.
* **Editor Mode Scan (`ScanCoverEditor.tsx`)**: dialog dengan 4 handle sudut yang bisa digeser (sentuh 44px, dukung keyboard), pratinjau hasil warp live (resolusi rendah, debounce), slider banding sebelum/sesudah (clip + garis geser), pilihan rasio aspek 3:4 / 2:3 / ikut tepi, tombol "Pakai hasil scan", "Unduh hasil scan" (WebP/JPG ke perangkat), dan "Unggah biasa" (jalur lama). Alur lama (input URL sampul, hapus sampul) tidak berubah.
* **Deteksi sudut otomatis (`scanDetect.ts`, OpenCV.js 5.0.0 via npm `@techstark/opencv-js`)**: dimuat lazy hanya saat editor dibuka (chunk terpisah ~15,5 MB, gzip ~3,9 MB; wasm ter-embed, tanpa berkas .wasm eksternal dan tanpa CDN — ikut precache service worker sehingga tetap jalan offline; batas precache Workbox dinaikkan ke 20 MB di `vite.config.ts`). Alur: downscale maks 800px → grayscale → Gaussian blur → Canny → findContours → approxPolyDP → segi-empat konveks terbesar → urutkan sudut → petakan ke resolusi penuh. Bila tidak ada segi-empat yang meyakinkan, dipakai persegi inset bawaan dan pengguna diberi tahu dengan ramah; handle manual tetap menjadi override utama. Pengurutan sudut, pemetaan koordinat, dan pemilihan quad tercakup tes unit.
* **Keterbatasan**: OpenCV.js mengalokasikan heap wasm (~190 MB RSS tambahan saat pertama dimuat di Node; di HP perlu verifikasi); posisi node warp penuh 1200×1600 ~1,7 detik di Node (di HP bisa 2–4 detik, dengan progres). Deteksi mengasumsikan sampul kontras dengan latar — sampul dengan latar yang ramai/berwarna mirip bisa gagal terdeteksi dan kembali ke handle manual. Belum ada penyimpanan posisi sudut antar sesi; deteksi tidak mengubah isi/teks sampul (tidak ada regenerasi AI).

### Belum dirilis — Perombakan Layout Graf Pengetahuan (6 Desember 2026, branch `fix/graph-layout-overhaul`)
Perbaikan total tampilan Graf Pengetahuan yang sebelumnya berantakan di layar HP (simpul dan label saling bertumpuk). Akar masalah: posisi awal acak (`Math.random`) dan simulasi dibuat ulang setiap kali pencarian/seleksi berubah; gaya simulasi lemah dan tabrakan tidak memperhitungkan lebar label; semua label selalu tampil; zoom awal tetap 0.8 tanpa fit; toolbar overlay menutupi graf; `wrapperRef` dipakai dua div sekaligus; label sisi bahkan tidak pernah diberi posisi sehingga menumpuk di titik (0,0).
* **Layout deterministik & persisten (`KnowledgeGraphPage.tsx`)**: posisi awal spiral phyllotaxis (sudut emas), posisi simpul disimpan di ref keyed by id dan dipakai ulang antar render; efek D3 tidak lagi bergantung pada `searchTerm`/`selectedNodeId` (sorot pencarian/seleksi diterapkan lewat efek visual terpisah tanpa membangun ulang simulasi).
* **Konvergensi + zoom-to-fit**: simulasi dijalankan sampai konvergen (maks. 400 tick, tanpa menggambar tiap tick) sebelum tampil pertama; auto-fit dari bounding box simpul (termasuk radius & label) saat load dan saat ukuran wadah berubah (`ResizeObserver`); tombol **Sesuaikan** untuk fit manual; zoom/pan dan drag simpul tetap berfungsi.
* **Tabrakan sadar-label & label bertingkat**: force kustom pemisah label (kotak label diukur via canvas, didorong sepanjang sumbu penetrasi terkecil) di samping `forceCollide` yang diperkuat; label ber-halo putih (`paint-order: stroke`); label simpul tampil penuh hanya bila zoom ≥ 0.85 atau pada simpul terpilih/hover/tetangga (selebihnya hanya inisial di dalam lingkaran); label sisi tampil hanya bila zoom ≥ 1.1; posisi label sisi kini dihitung di titik tengah garis (sebelumnya menumpuk di 0,0).
* **Toolbar in-flow & perbaikan ref**: toolbar filter/pencarian menjadi elemen in-flow di atas graf (tidak lagi overlay); `wrapperRef` ganda dipecah menjadi `cardRef` (layar penuh) dan `graphRef` (ukur ukuran). Tidak ada perubahan perilaku lain (filter tipe, highlight pencarian, klik pilih simpul, auto-linker, tampilan daftar, layar penuh, panel detail) dan tidak ada dependensi baru.

### Belum dirilis — Round 2 Pengujian Lanjutan (4 Desember 2026, branch `fix/transcribe-generatecontent-fallback`)
Tindak lanjut pengujian 8 area yang belum teruji pada FAT 2 Des 2026 (backup restore, penolakan backup tidak valid, impor kurikulum, mobile 390×844, log konsol/jaringan, dikte suara, jalur error Gemini 503/429, endpoint AI zettelkasten).
* **BUG — Transkripsi suara server rusak total (`server/app.ts`, `src/utils/voiceDictation.ts`)**: `/api/ai/transcribe-audio` memanggil model `gemini-3.5-transcribe` lewat `generateContent`, padahal model itu hanya tersedia lewat Interactions API — setiap panggilan gagal 404 NOT_FOUND (terbukti live: HTTP 500 dengan pesan model tidak ditemukan). Perbaikan: jalur ini sekarang memakai `executeAIRequest` (router hybrid yang sama dengan endpoint AI lain: failover lite → synthesis, retry backoff, error bertipe) dengan audio sebagai `inlineData` multimodal; helper baru `buildTranscriptionContents()` + tes regresi; respons kosong model dipetakan ke 422 `empty-audio`. Dokumen 01/03/04/05/06/07/08 diperbarui.
* **Pengujian Round 2**: zettelkasten live 200 (sintesis koheren, 31,9 dtk); grade-flashcard 503 bertipe lalu retry 200 (`quality: 5`); validasi backup 15/15 (berkas FAT asli v2 diterima, 7 varian rusak ditolak); impor kurikulum format ekspor resmi diterima; seluruh aset produksi HTTP 200; suite unit 62 tes lolos.

### Belum dirilis — FAT Quality Hardening (Desember 2026, branch `fix/fat-quality-hardening`)
Tindak lanjut temuan FAT 2 Desember 2026 (40 skenario: 37 PASS, 3 FAIL; verdict READY WITH LIMITATIONS) menuju pemakaian pribadi sehari-hari yang lebih stabil. Tidak ada migrasi destruktif, tidak ada perubahan format data, tidak ada perubahan konfigurasi produksi.
* **M-1 — Gerbang duplikat pustaka (`bookMetadata.ts`, `LibraryPage.tsx`)**: ISBN berbeda yang sama-sama valid kini dianggap edisi berbeda, bukan duplikat; penyimpanan dihentikan oleh dialog konfirmasi **Batal / Buka yang Ada / Simpan sebagai Edisi Berbeda**; pratinjau non-destruktif kelompok duplikat lama di halaman Pustaka.
* **M-2/M-3 — Ketahanan AI (`aiResilience.ts`, `server/app.ts`, `src/lib/api.ts`)**: error AI bertipe (`AiRequestError`) sehingga status 503/429/504/401 tidak lagi menjadi HTTP 500 generik; retry exponential backoff + jitter hanya untuk error sementara; timeout pada model terakhir di-retry sekali; `fetchAiWithRetry` di 9 call site; penilaian flashcard tidak pernah menampilkan skor saat AI gagal (state error terpisah + tombol "Coba Lagi"); modal generator kartu menampilkan error eksplisit dan tidak menghasilkan kartu parsial.
* **M-4 — Keandalan editor (`editorSync.ts`, `NoteDetailPage.tsx`, `WritingDetailPage.tsx`)**: sinkronisasi store → draf dijaga dirty-check sehingga penulisan latar belakang (embedding `indexNote`/`indexDraft`) tidak lagi menimpa ketikan; indikator Belum tersimpan / Menyimpan… / Tersimpan; guard `beforeunload`; dialog konfirmasi saat meninggalkan halaman dengan perubahan belum tersimpan.
* **W-2 — Durabilitas simpan cepat (`persistWriteQueue.ts`, `indexedDbStorage.ts`, `notesStore.ts`, `writingStore.ts`, `NoteDetailPage.tsx`, `WritingDetailPage.tsx`)**: penulisan persist diserialisasi per store sehingga tulis lama yang lambat tidak dapat menimpa simpan yang lebih baru; `updateNote`/`updateDraft`/`deleteNote`/`deleteDraft` mengembalikan promise tulisnya dan editor menunggu commit IndexedDB sebelum menampilkan "Tersimpan" (gagal flush = draf tetap kotor + toast error); simpan membaca nilai yang tampil di layar via ref DOM; `indexNote`/`indexDraft` dijalankan setelah simpan commit. Total test: 59 pass (dari 51 baseline).
* **M-5 — Diagnostik katalog (`catalogResilience.ts`, `server/app.ts`, `MaterialFormBody.tsx`)**: status per sumber (`ok`/`empty`/`rate_limited`/`timeout`/`unavailable`/`unconfigured`/`skipped`) di payload `/api/ai/book-info` dan panel diagnostik UI; log server Google Books hanya mencatat boolean `keyPresent`, tidak pernah nilai kunci.
* **L-1–L-5 — UX & PWA**: Escape menutup dialog paling atas (stack-aware); tag sidebar diturunkan dari catatan yang benar-benar menggunakannya; judul konsep membuka dialog detail; `navigateFallbackAllowlist` mengecualikan `/api/*` dari service worker; legenda donat analitik; dokumentasi arti `summary` backup dan tahap awal IDE.
* **WS-F — Penutupan celah pengujian & keamanan**: unit test validasi backup, ekspor Markdown, dan kemiripan semantik; pemeriksaan live pencarian semantik (Transformers.js); proteksi SSRF pada `/api/publishing/webhook` (target jaringan privat/lokal kini ditolak HTTP 400). Total test: 47 pass (dari 27 baseline).

### v1.2.6 (November 2026)
* **Harmonisasi Lintas Modul & Integritas Referensial (`storeIntegrity.ts` & `cascadeCleanup.ts`)**:
  - **Sinkronisasi Hidrasi 8 Store & Migrasi Otomatis (`useSyncMigration.ts`)**: Menunggu hidrasi asinkron seluruh 8 *object store* IndexedDB sebelum menjalankan backfill `syncStatus`, menormalkan literal tag catatan menjadi `Tag.id` UUID kanonis, mengonversi nilai warisan `task.projectId === 'inbox'` ke `null`, dan menjalankan audit relasi AI secara aman.
  - **Kaskade Penghapusan Lintas Store (`cascadeCleanup.ts`)**: Menghapus catatan, buku, draf, proyek, jalur/fase/kompetensi kurikulum, konsep, atau dek ulasan otomatis membersihkan referensi yatim (*relations*, `sourceFragments`, `outputIds`, `bookIds`, `noteId`, `conceptId`, `authorId`) di seluruh store terkait.
  - **Inbox Tugas & Skema `Task` Lengkap (`QuickAddDialog.tsx`, `ProjectsPage.tsx`, `ProjectDetailPage.tsx`)**: Menambahkan field resmi `priority` dan `dueDate` pada `Task`, menghilangkan string ajaib `'inbox'` maupun *type cast* `as any`, serta menghadirkan panel **Inbox Tugas** pada `ProjectsPage` untuk tugas mandiri tanpa proyek.
  - **Penyelarasan Graf Pengetahuan, Review, Command Palette & PWA**: Menambahkan filter simpul `Fragmen` (`source_fragment`) dan sanitasi graf referensial (`sanitizeGraphElements`) pada `useKnowledgeGraph.ts`/`KnowledgeGraphPage.tsx`, mengizinkan pembuatan dek ulasan tanpa catatan sumber wajib, memperluas indeks `CommandPalette` ke Konsep/Kurikulum/Dek Ulasan/Penulis, menormalkan pemulihan cadangan v2 untuk membersihkan seluruh domain store, serta menjadikan `vite-plugin-pwa` sumber tunggal manifes & Service Worker (`devOptions.enabled: false`).

### v1.2.5 (November 2026)
* **Finishing UI/UX Monokrom, Konsistensi Tipografi & Perbaikan Drawer Mobile**:
  - **Perbaikan Header Drawer `MobileNav.tsx`**: Memecah header laci navigasi seluler menjadi tata letak 2 baris bersih (Baris 1: lencana `[M]`, judul `Madrasah`, `<GlobalSyncBadge compact />`, nama ruang kerja, dan tombol tutup `X` `44×44px`; Baris 2: strip 3 tombol aksi cepat berlabel *Dikte*, *Kilat*, *Cari* `min-h-[44px]`) sehingga bebas tabrakan pada layar selebar `360px–390px`.
  - **Konsistensi Tipografi, Radius & Palet Monokrom**: Menyelaraskan elemen interaktif yang sebelumnya memakai `font-serif` menuju `font-sans` (`NoteDetailPage.tsx`, `WritingPage.tsx`, `WritingDetailPage.tsx`, `ContextualSidebar.tsx`, `AboutDialog.tsx`, `ErrorBoundary.tsx`), menghilangkan aksen warna merah (`ErrorBoundary.tsx`, `ImportCurriculumModal.tsx`), menghapus garis kiri kutipan `border-l-2`, serta menyamakan kelengkungan `rounded-xl` / `rounded-2xl`, `tabular-nums`, dan area sentuh mobile `>= 44px` di seluruh modul.
  - **Sinkronisasi Dokumentasi Lengkap (`README.md` & `/docs/`)**: Memperbarui seluruh dokumentasi teknis agar 100% mencerminkan struktur folder aktual, skema TypeScript, 12 rute Express, dan perilaku UI terkini.
* **Ketahanan Katalog Multi-Sumber & Ekstraksi Tautan / DOI (`catalogResilience.ts`)**:
  - **Cache Sesi & Cooldown 429 Google Books (`src/lib/bookCatalog.ts`)**: Menambahkan cache `sessionStorage` 15 menit dan cooldown 60 detik saat terkena HTTP `429`, serta dukungan kunci server opsional `GOOGLE_BOOKS_API_KEY`.
  - **Kaskade 6 Katalog Terbuka (`book-info-v6`)**: Memperlonggar pencarian Open Library & Digital Archive dengan pemangkasan subjudul (`stripBookSubtitle`) dan cadangan level *Work*, serta pencarian paralel gratis ke **Crossref**, **OpenAlex**, dan **Wikidata**.
  - **Cadangan *Opt-In* Cari via Web (AI) (`/api/ai/book-info-web`)**: Pencarian web berbasis Gemini Search Grounding yang hanya berjalan saat dipilih pengguna, lengkap dengan tautan rujukan `groundingChunks` dan penafian *Kaidah Ta'dib*.
  - **Ekstraktor URL / DOI & Pemulihan Cepat (`MaterialFormBody.tsx` & `/api/ai/url-metadata`)**: Menambahkan tombol **Gunakan ke Isi Manual** pada diagnostik katalog dan tombol **Ambil Info** pada kolom *Tautan / DOI* (`Artikel`/`Modul`) dengan proteksi SSRF penuh.
* **Refaktor & Reformat Alur Tambah & Edit Materi Pustaka (`MaterialFormBody.tsx`)**:
  - **Alur Dua-Mode Terpadu (`Cari Katalog` | `Isi Manual`)**: Komponen bersama untuk `LibraryPage.tsx` dan `BookDetailPage.tsx`, disertai `CategoryPickerField.tsx` dan utilitas `src/utils/libraryPersistence.ts`.
  - **Keandalan Katalog & Jenis Materi**: Dukungan tipe `Buku`, `Kitab`, `Artikel`, `Modul`; kompresi unggah sampul lokal (`src/utils/imageCompression.ts`); penolakan sampul rusak/1×1; validasi formulir eksplisit (`noValidate`); penyaringan entri uji/spam Digital Archive; serta inferensi bahasa Indonesia dari prefiks ISBN `978602`/`978623`/`978979`.
* **Integrasi Voice-to-Text Hibrida (`useVoiceDictation.ts` & `VoiceInputButton.tsx`)**:
  - **Mesin Dikte Ganda**: Memadukan Web Speech API untuk transkrip instan dan *fallback* otomatis berbasis `MediaRecorder` ke `/api/ai/transcribe-audio` (generateContent multimodal via router hybrid) untuk Safari iOS/Firefox/WebView seluler.
  - **Cakupan 9 Titik Input**: Terintegrasi di `QuickAddDialog`, `AddNoteDialog`, `NoteDetailPage` (kutipan & konten), `BookDetailPage`, `MaterialFormBody`, `ReviewSessionPage`, `WritingDetailPage`, `AIAssistantDialog`, dan `CommandPalette`, dengan izin `"microphone"` di `metadata.json`.
* **Penyelarasan Semantik Lokal, V2 & Ta'dib (`dataMigrationLogic.ts`)**:
  - Menambahkan timestamp `verifiedAt` pada `Relation`/`Edge`; memastikan deteksi otomatis graf selalu `verifiedBySystem: false`; menambahkan kalibrasi `reliabilityScore` pada fragmen sumber di `NoteDetailPage.tsx`; memperbaiki migrasi V2 `migrateNotesToFragments`; dan memastikan metrik cakupan indeks `Transformers.js` bekerja akurat untuk catatan & draf.
* **Penghapusan Total Firebase & Arsitektur Vercel (`indexedDbStorage.ts` & `server/app.ts`)**:
  - Menghapus penuh SDK Firebase dan aturan Firestore menuju ruang kerja lokal nol-konfigurasi di `IndexedDB` (`madrasah_db` — 8 object store), backup JSON `madrasah-local-v2`, serta modularisasi `server/app.ts` + `api/index.ts` untuk deployment *serverless* Vercel.

### v1.2.0-beta (September 2026)
* **Audit Relasi AI (Kaidah Ta'dib) & Status Lokal Terpusat**:
  - Implementasi `backfillUnverifiedAiRelations`, komponen `ReliabilityBadge` 4-tingkat, serta `GlobalSyncBadge` dan `syncStateStore.ts`.

### v1.1.5-beta (September 2026)
* **Ekosistem Penerbitan Webhook, Silabus Kolaboratif & Ekspor Literer**:
  - Menambahkan rute proxy `/api/publishing/webhook` (header `Authorization: Bearer` & `X-Webhook-Secret`), `publishingStore.ts`, `PublishWebhookModal.tsx`, `ShareCurriculumModal.tsx`, `ImportCurriculumModal.tsx`, serta `ExportLiteraryModal.tsx` (cetak PDF A4 & unduh `.html`).

### v1.1.4-beta — v1.1.0-beta (September 2026)
* **Ketahanan Gateway AI, Bundling, KaTeX & Fondasi Ta'dib**:
  - Menambahkan `repairTruncatedJson`, `cleanAndParseJson`, `ErrorBoundary` global + `sonner`, dukungan formula matematika `KaTeX`, pemisahan chunk `vite.config.ts`, `ProvenanceBadge`, serta penafian epistemik AI standar di seluruh modul.

### v1.0.0-beta (Agustus 2026)
* **Identity Release & Mobile-First Parity**:
  - Rilis identitas **Egi Setia (`egiistw88`)**, mesin penautan otomatis (*Auto-Linker Engine* + `[[WikiLink]]`), `AboutDialog`, laci navigasi seluler `MobileNav`, standar target sentuh minimal `44px`, z-index dialog terisolasi (`z-[100]`), modul Konsep, serta pemecahan dokumentasi resmi ke `/docs/`.

### v0.9.0-alpha (Juli 2026)
* **Monochrome Overhaul & Pembundel Produksi**:
  - Penghapusan seluruh warna sekunder menuju palet monokrom slate, penghapusan tombol melayang, dan pembundelan produksi `dist/server.cjs` via `esbuild`.

### v0.1.0-alpha (Juni 2026)
* **Peluncuran Awal Madrasah PKOS**:
  - Peluncuran Beranda dengan Jam Hijriah, Otak Kedua Zettelkasten, Pustaka, Kurikulum, Proyek, Studio Menulis, Graf Pengetahuan D3.js, dan SM-2 Flashcard.
