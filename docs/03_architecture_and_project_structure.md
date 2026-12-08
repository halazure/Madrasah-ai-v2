# 🛠️ 03. Arsitektur Sistem dan Struktur Proyek

## 3.1 Arsitektur Sistem Umum
**Madrasah — Personal Knowledge Operating System** mengusung arsitektur **Full-Stack Single Container** yang menggabungkan kecepatan Single Page Application (SPA) berbasis React dengan keandalan server Express.js di sisi backend.

```
+-------------------------------------------------------------------------+
|                        PERAMBAN PENGGUNA (CLIENT)                       |
|                                                                         |
|   +-----------------------+                    +--------------------+   |
|   |     Zustand Store     | <----------------> |   React Frontend   |   |
|   |   (IndexedDB Lokal)   |                    |     (Vite SPA)     |   |
|   +-----------------------+                    +--------------------+   |
+---------------------------------------------------|---------------------+
                                                    |
                                                    | (HTTPS / JSON)
                                                    v
+-------------------------------------------------------------------------+
|                        SERVER BACKEND (EXPRESS)                         |
|                                                                         |
|   +----------------------+                     +--------------------+   |
|   |    Caching Engine    | <-----------------> |   API Gateway &    |   |
|   |   (In-Memory Map)    |                     |   Rate Limiters    |   |
|   +----------------------+                     +--------------------+   |
|                                                           |             |
+-----------------------------------------------------------|-------------+
                                                            |
                                                            | (HTTPS / REST)
                                                            v
                                                  +------------------------+
                                                  |  Google Gemini API     |
                                                  |  (@google/genai SDK)   |
                                                  +------------------------+
```

### 1. Sisi Klien (Frontend Client)
Aplikasi klien dibangun menggunakan **React 18+** dan dikompilasi menggunakan **Vite 6**. Seluruh pengelolaan status aplikasi (*global state*) dikonsolidasikan menggunakan **Zustand**. Keuntungan pola ini adalah:
- **Keringanan & Kepatuhan**: Zustand tidak memerlukan pembungkus *Provider* berlebih, meminimalkan rendering ulang yang tidak perlu.
- **Ketahanan Penyimpanan Luring (IndexedDB Multi-Store Registry)**: Data disimpan secara lokal di peramban menggunakan IndexedDB (didukung `localforage` dengan 8 *object store* terisolasi dalam database `madrasah_db`), lengkap dengan registri terpusat untuk diagnostik kuota, proteksi *Persistent Storage*, dan ekspor/impor cadangan JSON terpadu (v2 + fallback v1). Penulisan persist diserialisasi per store (`src/store/persistWriteQueue.ts`, W-2): tulis asinkron commit sesuai urutan penerbitan sehingga tulis lama yang lambat tidak dapat menimpa simpan yang lebih baru; `updateNote`/`updateDraft`/`deleteNote`/`deleteDraft` mengembalikan promise tulisnya, dan editor menunggu promise itu commit sebelum menampilkan "Tersimpan".
- **Zero-Config Workspace**: Aplikasi langsung siap digunakan melalui layar sambutan lokal instan tanpa memerlukan akun cloud maupun kunci API Firebase. Sinkronisasi cloud bersifat opsional dan terpisah: salinan backup JSON v2 di Google Drive (`drive.file`, lihat `docs/12_drive_cloud_sync.md`) — IndexedDB tetap sumber kebenaran dan aplikasi tetap jalan penuh tanpa internet.
- **Ergonomi Sentuh & Responsivitas**: Dilengkapi dengan hook penanganan gesture sentuh dan bilah tab gulir bebas hambatan (`no-scrollbar`).
- **Ketahanan Fatal & Notifikasi (Resilience & Toast)**: Dilengkapi dengan `ErrorBoundary` level akar dan pencegat kejadian *runtime* global via pustaka *toast* `sonner` untuk menampilkan jejak *error* transparan kepada pengguna tanpa memecah konsol peramban secara sunyi.

### 2. Sisi Server (Backend Gateway)
Server backend menggunakan **Express.js** yang berjalan di Node.js. Server ini memiliki tanggung jawab krusial:
- **Keamanan Kredensial AI**: Menjaga rahasia `GEMINI_API_KEY` (dan opsional `GOOGLE_BOOKS_API_KEY`) dari jangkauan peramban. Aplikasi klien hanya memanggil rute `/api/*`.
- **Google Gemini Hybrid Engine**: Mengarahkan beban ringan ke `gemini-3.1-flash-lite` (`ThinkingLevel.MINIMAL`), tugas sintesis/kurikulum ke `gemini-4-hydrogen` (`ThinkingLevel.LOW`), serta transkripsi audio cadangan lewat generateContent multimodal pada tier lite (model khusus `gemini-3.5-transcribe` hanya tersedia lewat Interactions API, bukan generateContent — lihat Round 2, 4 Des 2026).
- **Rate Limiting**: Melindungi server dari lonjakan trafik dan penyalahgunaan kuota menggunakan `express-rate-limit` (`/api/*` dan `/api/ai/*`).
- **Bounded LRU Cache (TTL 2 Jam, Maks 500 Entri)**: Menyimpan respons AI dan kaskade katalog multi-sumber berdasarkan hash SHA-256 payload yang telah dinormalisasi untuk memotong latensi dan konsumsi token.
- **Robust JSON Sanitizer**: Membersihkan blok kode Markdown dan memulihkan objek JSON secara otomatis melalui fungsi `cleanAndParseJson` dan `repairTruncatedJson`.

---

## 3.2 Struktur Proyek Aktual

Struktur direktori Madrasah diorganisasikan secara modular untuk memastikan skalabilitas jangka panjang dan kemudahan navigasi:

```
/madrasah-pkos
├── .env.example              # Template konfigurasi variabel lingkungan (GEMINI_API_KEY, GEMINI_MODEL, GOOGLE_BOOKS_API_KEY, APP_URL)
├── AGENTS.md                 # Aturan baku dan batasan AI Coding Agent
├── README.md                 # Gerbang utama dan panduan cepat proyek
├── index.html                # Entry HTML SPA + metadata OpenGraph & PWA
├── metadata.json             # Identitas aplikasi & izin (termasuk mikrofon)
├── vercel.json               # Konfigurasi deployment Vercel (rewrites, functions, caching)
├── server.ts                 # Standalone Node.js Express server (Cloud Run / Docker / Local)
├── api/                      # Vercel Serverless Functions
│   └── index.ts              # Titik masuk Serverless Function untuk Vercel
├── server/                   # Inti aplikasi backend
│   └── app.ts                # Logika Express terpusat (12 endpoint API, AI routing, katalog multi-sumber, SSRF guard, webhook)
├── package.json              # Dependensi, skrip dev, build esbuild, lint, dan start
├── vite.config.ts            # Konfigurasi Vite + PWA manifest (`vite-plugin-pwa`)
├── tsconfig.json             # Konfigurasi TypeScript compiler ketat
├── public/                   # Aset publik statis & ikon PWA
├── docs/                     # Dokumentasi resmi sistem (Single Source of Truth: 01 s.d. 11)
└── src/                      # Sumber kode utama frontend
    ├── App.tsx               # Komponen akar React + inisialisasi migrasi
    ├── main.tsx              # Entry point frontend + ErrorBoundary + global error listener
    ├── index.css             # Konfigurasi Tailwind CSS v4, Typography plugin, & tema font
    ├── app/
    │   └── Router.tsx        # Sistem perutean berbasis react-router-dom
    ├── components/           # Komponen UI global, layout, dan modal fitur
    │   ├── ErrorBoundary.tsx # Penangkap galat akar monokrom
    │   ├── OfflineIndicator.tsx # Penanda status koneksi luring
    │   ├── PWAInstallButton.tsx # Pemicu instalasi PWA lintas perangkat
    │   ├── curriculum/       # Export/Import silabus (ShareCurriculumModal, ImportCurriculumModal)
    │   ├── layout/           # MainLayout, Sidebar, MobileNav, CommandPalette, QuickAddDialog, HijriClock, OnboardingTour, ShortcutGuide, AboutDialog
    │   ├── library/          # Formulir materi dua-mode & kategori (MaterialFormBody, CategoryPickerField)
    │   ├── publishing/       # Ekspor literer & penerbitan webhook (ExportLiteraryModal, PublishWebhookModal)
    │   ├── ui/               # Primitif monokrom (Button, Card, Dialog, ConfirmDialog, EmptyState, PageHeader, MetadataRow, MarkdownRenderer, ProvenanceBadge, ReliabilityBadge, GlobalSyncBadge, SyncStatusIndicator, Toaster, VoiceInputButton)
    │   └── writing/          # Panel deteksi entitas waktu nyata (ContextualSidebar)
    ├── hooks/                # Custom React Hooks
    │   ├── useKnowledgeGraph.ts # Penggabungan edge eksplisit & terinferensi graf
    │   ├── usePWAInstall.ts  # Siklus prompt instalasi PWA
    │   └── useVoiceDictation.ts # Mesin dikte hibrida Web Speech API + MediaRecorder
    ├── lib/                  # Klien layanan & pencarian lokal
    │   ├── api.ts            # Klien fetch API + proyeksi payload hemat token + parser NDJSON
    │   ├── bookCatalog.ts    # Pencarian katalog browser (Google Books cache 15m + cooldown 429) & fallback server
    │   └── semanticSearch.ts # Pencarian makna lokal berbasis Transformers.js
    ├── store/                # Zustand stores + persistensi IndexedDB
    │   ├── authStore.ts      # Nama ruang kerja lokal & akses instan
    │   ├── cascadeCleanup.ts # Orkestrator pembersihan lintas-store saat entitas dihapus
    │   ├── curriculumStore.ts# Jalur belajar, fase, dan kompetensi
    │   ├── graphStore.ts     # Status visualisasi dan filter graf
    │   ├── indexedDbStorage.ts # Registri 8 object store `madrasah_db`, backup JSON v2, & diagnostik kuota
    │   ├── persistWriteQueue.ts # Serialisasi tulis persist per store (W-2) + `flush()` (+ persistWriteQueue.test.ts, persistDurability.test.ts)
    │   ├── knowledgeStore.ts # Konsep atomik, fragmen sumber, dan relasi
    │   ├── libraryStore.ts   # Pustaka buku/kitab/artikel/modul, penulis, kategori, & log baca
    │   ├── notesStore.ts     # Catatan Zettelkasten, folder, tag (UUID kanonis), dan indeks semantik
    │   ├── projectsStore.ts  # Proyek dan daftar tugas (termasuk tugas Inbox mandiri)
    │   ├── publishingStore.ts# Pengaturan endpoint webhook penerbitan
    │   ├── reviewStore.ts    # Dek flashcard dan penjadwalan SM-2
    │   ├── syncStateStore.ts # Status penyimpanan lokal & waktu simpan terakhir
    │   ├── syncUtils.ts      # Pembantu metadata revisi lokal
    │   ├── toastStore.ts     # Antrean notifikasi toast
    │   ├── tourStore.ts      # Status onboarding pengguna baru
    │   ├── uiStore.ts        # Kontrol dialog global & status panel samping
    │   ├── useSyncMigration.ts # Hook sinkronisasi hidrasi 8 store, migrasi tag/inbox, & backfill relasi AI
    │   └── writingStore.ts   # Draf Studio Menulis & pipeline 6 tahap
    ├── types/                # Definisi tipe TypeScript global (index.ts)
    ├── utils/                # Utilitas murni & unit test (`node:test`)
    │   ├── autoLinker.ts     # Pemindai entitas otomatis & pembentuk relasi
    │   ├── bookMetadata.ts   # Penormal ISBN/bahasa, skor judul/penulis, & pemeringkat kandidat (+ bookMetadata.test.ts)
    │   ├── catalogResilience.ts # Pemeta Crossref/OpenAlex/Wikidata/Google Books, ekstraktor DOI/HTML SSRF-safe (+ catalogResilience.test.ts)
    │   ├── cn.ts             # Penggabung kelas Tailwind (`clsx` + `tailwind-merge`)
    │   ├── dataMigration.ts  # Orkestrator migrasi kutipan ke fragmen sumber
    │   ├── dataMigrationLogic.ts # Logika murni migrasi fragmen & kalibrasi reliabilitas (+ dataMigrationLogic.test.ts)
    │   ├── imageCompression.ts # Kompresi sampul lokal via HTML5 Canvas
    │   ├── libraryPersistence.ts # Validasi form materi & resolusi sampul aman
    │   ├── storeIntegrity.ts # Penjaga integritas lintas-store, resolusi tag kanonis, & sanitasi graf (+ storeIntegrity.test.ts)
    │   └── voiceDictation.ts # Sanitasi MIME audio, prompt transkripsi, & penyisipan sadar-kursor (+ voiceDictation.test.ts)
    └── modules/              # Modul halaman fungsional
        ├── analytics/        # AnalyticsPage (Metrik pembelajaran & kecepatan baca)
        ├── auth/             # LoginPage (Layar sambutan lokal & pemulihan cepat JSON)
        ├── concepts/         # ConceptsPage (Konsep atomik & generator flashcard)
        ├── curriculum/       # CurriculumPage & PathDetailPage
        ├── dashboard/        # DashboardPage (Mission Control & refleksi pasif)
        ├── graph/            # KnowledgeGraphPage & NodeDetailPage
        ├── library/          # LibraryPage & BookDetailPage
        ├── notes/            # NotesPage, NoteDetailPage, & sub-komponen (`components/`)
        ├── projects/         # ProjectsPage & ProjectDetailPage
        ├── review/           # ReviewPage, DeckDetailPage, & ReviewSessionPage (SM-2 teks/lisan)
        ├── settings/         # SettingsPage (Diagnostik IndexedDB, Backup v2, ZIP, Ta'dib Audit, Webhook)
        └── writing/          # WritingPage & WritingDetailPage
```

---

## 3.3 Tumpukan Teknologi Utama

| Modul Teknologi | Pustaka yang Digunakan | Justifikasi Pemilihan |
| :--- | :--- | :--- |
| **Kerangka Kerja** | React 19 & Vite 6 | Kecepatan bundling sangat cepat di sisi pengembangan dan struktur modular modern. |
| **Bahasa Pemrograman**| TypeScript 5.8 | Deteksi kesalahan tipe secara ketat pada struktur data sebelum kompilasi produksi. |
| **Gaya Visual** | Tailwind CSS v4 | Utilitas CSS modern dengan ukuran berkas akhir minimal tanpa berkas CSS terpisah. |
| **Animasi** | Motion (`motion/react`) | Transisi mikro halus berbasis properti compositor (`transform`, `opacity`). |
| **Manajemen Status** | Zustand 5 | Ringan tanpa boilerplate berlebih, terintegrasi penuh dengan registri 8 *object store* **IndexedDB** (`localforage`) serta kaskade pembersihan relasi terpadu. |
| **PWA & Luring** | `vite-plugin-pwa` (Workbox) | Sumber tunggal konfigurasi manifes & service worker produksi (`devOptions.enabled: false` agar aman dari cache basi saat pengembangan). |
| **Visualisasi & Math**| D3.js, Recharts, KaTeX | D3.js untuk Graf Pengetahuan interaktif (disanitasi referensial); Recharts untuk analitik; KaTeX untuk notasi ilmiah/matematika. |
| **Pencarian Lokal** | Transformers.js (`@xenova/transformers`), model `Xenova/multilingual-e5-small` (~129 MB, unduhan sekali lalu cache) | Menghasilkan vektor semantik lokal di peramban untuk kemiripan makna catatan & draf. Prefix wajib `query: `/`passage: `; threshold 0,82 (dikalibrasi benchmark Des 2026: NDCG@5 0,941 vs MiniLM 0,664). Setiap embedding menyimpan `embeddingModel`; vektor model lama dianggap belum terindeks dan diindeks ulang via tombol Indeks Ulang Data. |
| **Server Samping** | Express.js & `tsx` | Melayani 12 endpoint API `/api/*`, rate limiting, ekstraksi metadata aman, dan kompatibel Container maupun Vercel. |
| **AI Gateway** | Google GenAI SDK (`@google/genai`) | Arsitektur hybrid `gemini-3.1-flash-lite` dan `gemini-4-hydrogen` (transkripsi suara juga lewat router hybrid ini). |
| **Pengujian** | `tsx --test` (`node:test`) | Pengujian unit deterministik untuk parser katalog, migrasi data, integritas lintas-store, utilitas dikte suara, dan durabilitas simpan persist (W-2: simpan cepat & hapus segera). |

---

## 3.4 Standar Koding & Pengemasan Produksi

Proyek ini memberlakukan aturan kompilasi ketat untuk mencegah kegagalan di lingkungan Cloud Run / Production:

### 1. Type Safety Mutlak
- Dilarang keras menggunakan tipe implisit `any` atau penanda `never` yang dipaksakan. Seluruh data hasil manipulasi API atau Zustand harus terikat pada model di `src/types/index.ts`.
- Pemeriksaan sintaksis dijalankan otomatis melalui `npm run lint` (yang memicu `tsc --noEmit`).

### 2. Strategi Bundling Server Esbuild
Untuk mengatasi masalah ketidakcocokan ESM (*ES Modules*) dan CJS (*CommonJS*) pada impor berkas di lingkungan server Node.js standar, proses pembentukan kode produksi dikonfigurasi sebagai berikut:
```json
"build": "vite build && esbuild server.ts --bundle --platform=node --format=cjs --packages=external --sourcemap --outfile=dist/server.cjs"
```
Dengan membungkus server backend menggunakan **esbuild** ke format CJS (`dist/server.cjs`), seluruh jalur impor relatif internal diselesaikan saat build, menyisakan pustaka luar pihak ketiga sebagai referensi eksternal yang aman dan mempercepat waktu boot container secara signifikan.
