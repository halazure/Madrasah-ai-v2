# 📦 04. Panduan Modul dan Fitur Sistem

Modul fungsional **Madrasah — Personal Knowledge Operating System** dikelompokkan ke dalam empat pilar utama serta lapis pengaturan kedaulatan data yang saling terhubung.

---

## 4.1 Pilar 1: Utama (Core Navigation)

### 🕋 Beranda (Mission Control)
Beranda adalah ruang kendali utama pengguna saat membuka aplikasi pertama kali.
- **Fungsi**: Memberikan tinjauan umum instan tentang keadaan "Otak Kedua" pengguna.
- **Fitur Utama**:
  - **Jam Hijriah Dinamis (`HijriClock.tsx`)**: Menampilkan penanggalan Hijriah dan waktu lokal secara *real-time* (`tabular-nums`) untuk menyelaraskan ritme belajar harian, lengkap dengan tombol ringkas ramah jempol (`min-h-[44px]`) pada header seluler.
  - **Prioritas Teratas**: Rekomendasi bacaan buku aktif, antrean review flashcard jatuh tempo hari ini, dan progres belajar dalam kurikulum.
  - **Ruang Produksi**: Daftar draf tulisan yang sedang disunting dan proyek aktif yang membutuhkan tindak lanjut.
  - **Catatan Belum Terhubung & Resurfacing Mingguan**: Kartu pasif yang menyoroti catatan/konsep berelasi rendah (0–1 tautan) serta catatan *processed* yang belum disentuh selama >14 hari agar ide lama tidak mengendap.
  - **Palet Perintah (`Cmd/Ctrl + K`)**: Pencarian instan lintas modul, catatan, konsep, proyek, buku & penulis, draf, kurikulum, maupun dek ulasan, dilengkapi input dikte suara langsung.
  - **Tangkapan Kilat Multi-Tab (`QuickAddDialog.tsx`, `Cmd/Ctrl + Shift + I`)**: Modal penangkapan ide instan berbasis bilah tab 4-kategori (*Catatan Inbox*, *Tugas Proyek / Inbox Tugas*, *Ide Tulisan*, *Kutipan Literatur*) dengan heuristik deteksi tipe otomatis, pengisian prioritas/tenggat tugas, pengindeksan semantik langsung, dikte suara terintegrasi, serta target sentuh minimal `44px`.

### 🎙️ Dikte Suara Hibrida (`VoiceInputButton.tsx` & `useVoiceDictation.ts`)
Sistem masukan suara monokrom lintas-perangkat yang terintegrasi di **9 titik input utama**:
1. **Tangkapan Kilat** (`QuickAddDialog.tsx` — dipicu juga dari baris aksi cepat `MobileNav`).
2. **Catatan Baru** (`AddNoteDialog.tsx`).
3. **Editor Catatan & Kutipan** (`NoteDetailPage.tsx` — mendukung dikte untuk kutipan mentah maupun isi catatan).
4. **Catatan Cepat Pustaka** (`BookDetailPage.tsx`).
5. **Pencarian Katalog Pustaka** (`MaterialFormBody.tsx` — mencari judul/penulis dengan suara).
6. **Sesi Ulasan Memori SM-2** (`ReviewSessionPage.tsx` — menjawab kartu secara lisan sebelum dinilai AI).
7. **Studio Menulis** (`WritingDetailPage.tsx` — menyisipkan dikte tepat pada posisi kursor aktif).
8. **Asisten AI Zettelkasten** (`AIAssistantDialog.tsx`).
9. **Palet Perintah Global** (`CommandPalette.tsx`).
- **Mekanisme Hibrida**: Memanfaatkan Web Speech API (`SpeechRecognition`) untuk pratinjau transkrip instan tanpa latensi pada peramban yang mendukung, lalu otomatis beralih (*fallback*) ke perekaman `MediaRecorder` yang dikirim ke `/api/ai/transcribe-audio` (generateContent multimodal via router hybrid) untuk Safari iOS, Firefox, maupun WebView seluler.
- **Kontrol Ergonomis**: Mendukung pengalihan bahasa cepat (`ID` / `EN` / `AR`), penghitung durasi `font-mono tabular-nums`, pembatalan aman (*cleanup* trek mikrofon saat dialog ditutup), dan penyisipan teks sadar-kursor.

### 📈 Analitik Produktivitas (`AnalyticsPage.tsx`)
Menyediakan visualisasi data kuantitatif mengenai aktivitas kognitif pengguna melalui grafik monokrom Recharts.
- **Grafik Komitmen Harian**: Kurva aktivitas pembuatan catatan, sesi membaca, dan review harian.
- **Metrik Distribusi Pengetahuan**: Distribusi jenis catatan (*fleeting*, *literature*, *permanent*, dll.) dan status bacaan pustaka.
- **Indikator Performa Memori**: Persentase akurasi dan konsistensi sesi latihan *spaced repetition*.

---

## 4.2 Pilar 2: Sumber Belajar (Learning Resources)

### 🗺️ Kurikulum & AI Syllabus Planner (`CurriculumPage.tsx` & `PathDetailPage.tsx`)
Modul perancangan dan pelacakan peta jalan belajar mandiri secara hierarkis (**Jalur -> Fase -> Kompetensi**).
- **AI Syllabus Planner**: Masukkan topik studi (contoh: *"Dasar Ushul Fiqih"* atau *"Sistem Terdistribusi"*), AI otomatis menyusun 3 fase belajar berurutan beserta daftar kompetensi rinci, disertai penafian epistemik standar Ta'dib.
- **Integrasi Pustaka, Catatan & Penilaian**: Setiap kompetensi dapat ditautkan ke buku rujukan dari Pustaka, dilacak status penyelesainya (*not-started*, *in-progress*, *done*) beserta status penilaian (`assessmentStatus`), serta memiliki aksi 1-klik **"Catat"** untuk membuat catatan belajar tertaut otomatis.
- **Kurikulum Kolaboratif (`ShareCurriculumModal.tsx` & `ImportCurriculumModal.tsx`)**: Mengekspor jalur kurikulum menjadi ringkasan Markdown atau berkas JSON portabel lengkap dengan daftar bacaan rekomendasi, serta mengimpor silabus komunitas ke ruang kerja lokal (dengan opsi memasukkan buku rekomendasi ke status *wishlist*).

### 📚 Pustaka (`LibraryPage.tsx` & `BookDetailPage.tsx`)
Modul manajemen literatur untuk **Buku**, **Kitab**, **Artikel**, dan **Modul**.
- **Formulir Materi Dua-Mode & Ketahanan Katalog (`MaterialFormBody.tsx`)**:
  - **Tab Cari Katalog**: Pencarian paralel ke **Google Books** dari peramban (dengan cache `sessionStorage` 15 menit dan cooldown HTTP `429` 60 detik) serta kaskade 6 sumber bebas-token di server (`/api/ai/book-info`: **Open Library** + fallback *Work*/pemangkasan subjudul, **Digital Archive**, **Crossref**, **OpenAlex**, **Wikidata**, dan Google Books server opsional via `GOOGLE_BOOKS_API_KEY`). Jika hasil tidak ditemukan atau kuota tercapai, pengguna dapat langsung menekan **Gunakan ke Isi Manual** dari panel diagnostik atau memilih opsi *opt-in* **Cari via Web (AI)** (`/api/ai/book-info-web`) berbasis Gemini Search Grounding lengkap dengan sumber rujukan dan penafian Ta'dib.
  - **Tab Isi Manual**: Dukungan jenis materi (*Buku*, *Kitab*, *Artikel*, *Modul*), tombol **Ambil Info** pada kolom *Tautan / DOI* (`/api/ai/url-metadata`), pelengkap metadata dari ISBN, unggah sampul lokal terkompresi via kanvas HTML5 (`imageCompression.ts`, lebar maks 900px), pemilihan/pembuatan kategori instan (`CategoryPickerField.tsx`), serta deteksi duplikasi materi sebelum disimpan — penyimpanan dihentikan oleh dialog konfirmasi dengan pilihan **Batal**, **Buka yang Ada**, atau **Simpan sebagai Edisi Berbeda** (ISBN berbeda yang sama-sama valid dianggap edisi berbeda, bukan duplikat; lihat `findDuplicateBook` di `src/utils/bookMetadata.ts`). Kelompok duplikat yang sudah tersimpan hanya ditampilkan sebagai pratinjau non-destruktif di halaman Pustaka (`findAllDuplicateBooks`); penggabungan atau penghapusan memerlukan persetujuan terpisah.
  - **Mode Scan untuk sampul buku (`ScanCoverEditor.tsx`, `scanCover.ts`, `scanDetect.ts`)**: Foto sampul dari HP diluruskan seperti hasil scan — 4 handle sudut yang bisa digeser (deteksi sudut otomatis OpenCV.js 5.0.0 via npm, dimuat lazy hanya saat editor dibuka, fallback ke persegi inset), warp perspektif + perataan cahaya + auto-levels + unsharp mask, pratinjau live, slider banding sebelum/sesudah, pilihan rasio aspek 3:4 / 2:3 / ikut tepi, koreksi orientasi EXIF, output 1200×1600 WebP, serta tombol unduh hasil dan unggah biasa. Sepenuhnya client-side dan gratis, tanpa API/AI berbayar.
- **Siklus Pembacaan & Catatan Cepat**: Melacak status baca (*Wishlist*, *Owned*, *Reading*, *Finished*, *Summarized*, *Connected*, *Applied*, *Published*), riwayat log halaman baca (`ReadingLog`), penulisan **Catatan Cepat** tertaut `sourceId`, serta **Ringkasan Literatur AI** (masalah utama, metodologi, kesimpulan).

---

## 4.3 Pilar 3: Zettelkasten & Jaring Kognitif (The Cognitive Core)

### 🧠 Otak Kedua (`NotesPage.tsx` & `NoteDetailPage.tsx`)
Pusat pencatatan Zettelkasten ringkas dengan dukungan Markdown penuh dan rumus matematika **KaTeX**.
- **Taksonomi Inti**: **Fleeting** (Sekilas -> masuk Inbox *Unprocessed*), **Literature** (Literatur terikat sumber/kutipan & fragmen), dan **Permanent** (Pemikiran matang mandiri *Processed*), selain kategori transisi (*knowledge*, *project*, *writing*, *personal*, *research*).
- **Folder Hierarkis, Tag & Pencarian Semantik**: Penyaringan lipat pada mobile, pencarian teks maupun kemiripan makna lokal via vektor `Transformers.js`, pengelompokan folder bersarang, dan penandaan lintas-folder.
- **Fragmen Sumber & Kejujuran Epistemik**: Mengaitkan kutipan langsung (`SourceFragment`), mengkalibrasi tingkat keandalan sumber (*Primer 1.0*, *Sekunder 0.7*, *Tersier 0.4*, *Belum Diverifikasi 0.1*) melalui `ReliabilityBadge`, menandai domain keilmuan (`epistemicDomain`), serta mengonfirmasi relasi buatan AI satu-ketuk lewat `ProvenanceBadge`.
- **AI Zettelkasten Assistant (`AIAssistantDialog.tsx`)**: Merekomendasikan tag, ikon Lucide representatif, keterkaitan catatan/konsep, serta melakukan sintesis pertanyaan di atas korpus pengetahuan pengguna.

### 💡 Konsep (`ConceptsPage.tsx`)
Modul pengkristalan unit gagasan abstrak lintas literatur.
- **Evolusi Kedewasaan**: Melacak tingkat kematangan konsep (*Emerging*, *Defined*, *Mastered*) dan domain epistemik.
- **Provenance & Generator Flashcard**: Melampirkan bukti kutipan `SourceFragment` asal lahirnya konsep, filter konsep terverifikasi manual, serta membuat kartu memori SM-2 langsung dari definisi konsep via AI atau manual.

### 📊 Graf Pengetahuan (`KnowledgeGraphPage.tsx`)
Visualisasi jaring kognitif interaktif berbasis **D3.js**, digambar sebagai jaringan neuron otak: simpul adalah soma bergradien slate dengan nukleus dan dendrit bercabang deterministik per id (`src/utils/graphNeuron.ts`), sisi adalah akson melengkung berakhir bouton sinaptik di simpul tujuan (arah relasi) dengan pulsa sinyal menyusuri akson (dibatasi 48 pulsa, mati pada `prefers-reduced-motion`). Ukuran soma mengikuti derajat relasi (hub besar, daun kecil) dan tarikan jangkar wilayah per tipe simpul mengelompokkan region pengetahuan secara lembut. Hover/pilih simpul meredupkan neuron dan akson di luar jaringannya agar relasi relevan terbaca bersih. Logika visual lama dipertahankan: warna akson per jenis relasi, relasi AI belum terverifikasi putus-putus dan samar sebanding skor keyakinan.
- **Dual Edge Engine & Sanitasi Referensial**: Menggabungkan relasi eksplisit tersimpan dengan relasi terdeteksi otomatis (`autoLinker.ts`), termasuk kompetensi kurikulum dan dek ulasan sebagai simpul terhubung, serta disanitasi lewat `sanitizeGraphElements` agar tautan yatim maupun *self-loop* tersaring sebelum dirender D3.js. Relasi AI yang belum diverifikasi manusia digambarkan dengan garis putus-putus dan opasitas proporsional terhadap skor keyakinan (`confidenceScore`).
- **Kontrol Kanvas & Mobile Bottom Sheet**: Filter 7 tipe simpul (*Catatan*, *Tulisan*, *Proyek*, *Konsep*, *Pustaka*, *Penulis*, *Fragmen*), mode layar penuh, tombol "Tautkan Node", navigasi langsung untuk simpul konsep & penulis, serta laci detail bawah (*bottom sheet*) pada perangkat seluler.
- **Layout Deterministik & Anti-Tumpuk**: Posisi awal simpul memakai spiral phyllotaxis (sudut emas) dan dipertahankan antar render lewat ref keyed by id — mengetik di pencarian atau memilih simpul tidak me-reset layout. Simulasi dijalankan sampai konvergen sebelum tampil pertama, lalu auto-fit (zoom-to-fit dari bounding box simpul) saat load dan saat ukuran wadah berubah; tombol **Sesuaikan** mengembalikan tampilan kapan pun. Tabrakan memakai force kustom sadar-label (kotak label diukur via canvas) di samping `forceCollide`; label simpul ber-halo putih dan hanya tampil penuh bila zoom cukup besar atau pada simpul terpilih/hover/tetangga (selebihnya hanya inisial di dalam soma), label sisi disembunyikan sampai zoom cukup besar. Toolbar filter/pencarian bersifat in-flow (tidak lagi menutupi graf di mobile).

### 🔁 Latihan & Tinjauan (`ReviewPage.tsx` & `ReviewSessionPage.tsx`)
Sistem *spaced repetition* berbasis sains kognitif untuk retensi jangka panjang.
- **Pembuatan Dek Fleksibel**: Mendukung dek yang ditautkan ke catatan/konsep sumber maupun dek mandiri umum tanpa catatan sumber wajib (*Catatan Sumber (Opsional)*).
- **Algoritma SuperMemo-2 (SM-2)**: Menghitung interval pengulangan optimal (`interval`, `repetition`, `efactor`, `dueDate`) per kartu dan dek.
- **AI Flashcard Generator & Conceptual Grading**: Mengekstrak 5–7 kartu atomik dari catatan atau konsep, dan menilai jawaban pengguna (baik lewat ketikan maupun dikte lisan `VoiceInputButton`) pada skala kualitas 0–5 beserta umpan balik ringkas.

---

## 4.4 Pilar 4: Ruang Kerja (Workspace Production)

### 💼 Proyek (`ProjectsPage.tsx` & `ProjectDetailPage.tsx`)
Manajemen eksekusi nyata agar pengetahuan berbuah karya terukur.
- **Siklus, Inbox Tugas & Daftar Tugas**: Status proyek (*Planned*, *Active*, *Review*, *Completed*, *Archived*) dan manajemen tugas (`todo`, `in-progress`, `done`, `priority`, `dueDate`) dengan kontrol sentuh `>= 44px` di seluler. Bagian **Inbox Tugas** pada `ProjectsPage.tsx` menampung tugas mandiri (`projectId: null`) dari *Tangkapan Kilat* maupun proyek yang dihapus, lengkap dengan aksi centang selesai, pindah ke proyek, dan hapus.
- **Auto-Linking**: Pemindaian otomatis judul dan deskripsi proyek untuk menghubungkannya dengan buku, catatan, dan konsep di Graf Pengetahuan.

### ✍️ Studio Menulis (`WritingPage.tsx` & `WritingDetailPage.tsx`)
Lingkungan penulisan bebas gangguan dengan alur produksi 6-status (*Idea*, *Outline*, *Draft*, *Editing*, *Review*, *Published*). Tulisan baru — termasuk dari Tangkapan Kilat — sengaja mendarat di tahap *Idea* (kolom IDE); kolom "Draf" adalah tahap ketiga, bukan tahap awal.
- **Kanban & List View**: Papan Kanban mendukung *snap-scroll* alami di layar mobile.
- **Contextual Sidebar & WikiLink**: Mendeteksi entitas Otak Kedua secara langsung saat mengetik dan memungkinkan penyisipan `[[WikiLink]]` sekali klik tanpa meninggalkan editor.
- **Ekspor Literer & Penerbitan**:
  - Salin Markdown lengkap dengan *Frontmatter YAML* atau unduh berkas `.md`.
  - **Ekspor Literer (`ExportLiteraryModal.tsx`)**: Pratinjau tipografi (Serif Klasik untuk cetak/e-book atau Sans Modern), Cetak Bersih PDF terisolasi A4 portrait, dan unduh **E-Book HTML Mandiri (`.html`)** siap baca luring.
  - **Publikasikan via Webhook (`PublishWebhookModal.tsx`)**: Mengirim payload draf langsung ke CMS/webhook personal melalui proxy `/api/publishing/webhook`.

---

## 4.5 Pengaturan & Kedaulatan Data (`SettingsPage.tsx`)

Pusat kendali teknis atas penyimpanan lokal perangkat, indeks vektor AI, migrasi arsitektur, dan integrasi penerbitan:
- **Penyimpanan Lokal & Ruang Kerja**: Mengubah nama ruang kerja lokal, memantau status driver `IndexedDB` + jumlah total entitas di seluruh 8 store (`GlobalSyncBadge`), melihat kuota penyimpanan peramban, dan mengaktifkan izin **Persistent Storage** (`navigator.storage.persist()`).
- **Backup Terpadu & Portabilitas Data**:
  - **Cadangkan Data (JSON)**: Mengekspor seluruh 8 *object store* IndexedDB beserta preferensi lokal ke format `madrasah-backup-YYYY-MM-DD.json` (`madrasah-local-v2`). Field `summary` pada berkas backup adalah rincian per tipe entitas dengan 8 kunci (`notes`, `books`, `drafts`, `concepts`, `projects`, `paths`, `flashcards`, `relations`) — **bukan** jumlah total; jumlah total entitas adalah penjumlahan nilai-nilainya. Rincian ini tidak menghitung folder, tag, tugas, dek, penulis, kompetensi, dan log baca, sehingga total yang dilaporkan adalah hitungan minimum.
  - **Evakuasi Markdown (ZIP)**: Membundel catatan, tulisan, dan daftar pustaka ke dalam berkas `.zip` terstruktur memakai `JSZip`.
  - **Pulihkan Data (Impor)**: Memvalidasi berkas JSON backup, menampilkan dialog ringkasan jumlah entitas, lalu membersihkan seluruh `ALL_DOMAIN_STORES` dan preferensi lokal sebelum menimpa penyimpanan lokal secara konsisten.
  - **Zona Bahaya**: Penghapusan total terkonfirmasi terhadap seluruh database lokal dan preferensi.
- **Bantuan & Tur Interaktif**: Memulai ulang panduan pengenalan antarmuka (`OnboardingTour`).
- **AI & Pencarian Semantik (Lokal)**: Menampilkan cakupan vektor `Transformers.js` (`indexedNotes`/`totalNotes`, `indexedDrafts`/`totalDrafts`) serta tombol **Indeks Ulang Data** secara inkremental maupun penuh.
- **Pembaruan Arsitektur Data (V2) & Kaidah Ta'dib**: Menjalankan migrasi catatan lama ke `SourceFragment` (`migrateNotesToFragments`) serta **Audit Relasi AI** (`auditAiRelationsWithSummary`) untuk menjamin tidak ada relasi AI yang terverifikasi otomatis tanpa persetujuan pengguna.
- **Penerbitan Pihak Ketiga & Webhook**: Mengonfigurasi nama platform tujuan, target Webhook URL, opsional Secret/Bearer Token (`publishingStore`), serta tombol **Uji Koneksi (Test Webhook)** langsung.
