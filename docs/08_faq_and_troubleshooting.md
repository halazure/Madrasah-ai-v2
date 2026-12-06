# ❓ 08. Pertanyaan Umum (FAQ) dan Panduan Pemecahan Masalah (Troubleshooting)

Dokumen ini menjawab pertanyaan yang sering diajukan oleh pengguna maupun pengembang serta menyediakan langkah penyelesaian masalah operasional pada aplikasi **Madrasah**.

---

## 8.1 Pertanyaan Sering Diajukan (FAQ)

### Q: Apakah data catatan dan pustaka saya aman? Di mana data tersebut disimpan?
**A**: Seluruh data catatan, pustaka, kurikulum, proyek, draf menulis, graf konsep, dan flashcard disimpan **secara lokal penuh di dalam IndexedDB peramban perangkat Anda** (`madrasah_db` melalui `localforage`) tanpa memerlukan akun cloud. Anda dapat mengaktifkan perlindungan **Persistent Storage** dan mencadangkan seluruh data kapan saja lewat **Ekspor Backup JSON** atau **Ekspor ZIP Markdown** di halaman Pengaturan. Data hanya dikirim ke server saat Anda secara sadar memicu fitur asisten AI atau webhook penerbitan.

### Q: Mengapa aplikasi mengusung tema warna monokromatik hitam-putih?
**A**: Madrasah dirancang untuk mendukung pembelajaran mendalam (*deep work*). Dengan membatasi palet visual ke nuansa hitam-putih-slate, lingkungan digital tetap tenang dan terhindar dari distraksi visual sehingga perhatian sepenuhnya tertuju pada gagasan yang Anda olah.

### Q: Apakah saya wajib memiliki API Key untuk menggunakan Madrasah?
**A**: **Tidak wajib**. Seluruh fitur inti—mencatat Markdown + KaTeX, mengelola pustaka secara manual maupun lewat katalog terbuka (Open Library, Digital Archive, Crossref, OpenAlex, Wikidata), menyusun kurikulum, melihat Knowledge Graph, melacak proyek, dan melatih flashcard secara manual—berjalan 100% tanpa API Key. Anda hanya memerlukan `GEMINI_API_KEY` untuk fitur AI generatif dan *fallback* transkripsi suara server.

---

## 8.2 Panduan Pemecahan Masalah (Troubleshooting)

### Kendala 1: Fitur AI Tidak Merespons / Mengembalikan Kesalahan "Error 500" atau "Rate Limit 429"
* **Gejala**: Saat memicu *AI Syllabus Planner*, *Saran Tag*, atau penilaian flashcard AI, muncul pesan gagal memproses.
* **Penyebab**:
  1. Variabel `GEMINI_API_KEY` pada `.env` server atau **Settings > Secrets** kosong/tidak valid.
  2. Variabel `GEMINI_MODEL` diisi nama model usang/salah.
  3. Kuota permintaan Google Gemini API mencapai batas sementara (*Rate Limit 429*) atau layanan padat (`503`).
* **Solusi**:
  1. Pastikan `GEMINI_API_KEY` valid tanpa spasi tambahan di `.env` atau Environment Variables server.
  2. Kosongkan `GEMINI_MODEL` agar sistem merutekan model hybrid resmi (`gemini-3.1-flash-lite` dan `gemini-4-hydrogen`) secara otomatis.
  3. Restart server pengembangan (`npm run dev`) setelah mengubah `.env`, atau tunggu beberapa saat bila terkena batas kuota `429`.

### Kendala 2: Pencarian Katalog Pustaka Mencapai Kuota Google Books (429) atau Tidak Menemukan Buku
* **Gejala**: Saat mencari buku di tab **Cari Katalog**, muncul peringatan *"Batas kuota Google Books browser tercapai"* atau hasil katalog terbuka kosong.
* **Penyebab**:
  1. API publik Google Books sisi peramban menerapkan pembatasan kuota per IP pengguna.
  2. Judul mengandung subjudul panjang atau kata kunci spesifik yang tidak cocok persis dengan indeks Open Library / Digital Archive.
* **Solusi**:
  1. Pencarian yang sudah pernah berhasil tersimpan otomatis di cache sesi selama 15 menit, sementara server otomatis memicu kaskade 6 sumber terbuka (**Open Library** dengan pemangkasan subjudul, **Digital Archive**, **Crossref**, **OpenAlex**, **Wikidata**) tanpa token AI.
  2. Jika tetap tidak ditemukan, ketuk tombol **Cari via Web (AI)** untuk pencarian web berlandaskan rujukan (memerlukan `GEMINI_API_KEY`), atau ketuk **Gunakan ke Isi Manual** untuk langsung melengkapi detail secara manual.
  3. Untuk **Artikel / Modul** yang memiliki URL atau DOI, tempelkan tautan/DOI pada kolom *Tautan / DOI* di tab **Isi Manual** lalu tekan **Ambil Info**.
  4. Pengelola server dapat menambahkan `GOOGLE_BOOKS_API_KEY` opsional di `.env` agar cadangan server ikut menyertakan Google Books tanpa terkena kuota peramban.

### Kendala 3: Mikrofon / Voice-to-Text Tidak Merekam atau Gagal Transkripsi
* **Gejala**: Tombol mikrofon pada kolom catatan/dikte menampilkan error izin, langsung berhenti, atau gagal menyalin suara di peramban seluler.
* **Penyebab**:
  1. Izin mikrofon ditolak pada pengaturan situs peramban atau halaman diakses bukan melalui konteks aman (`https://` atau `localhost`).
  2. Pada peramban tanpa `SpeechRecognition` bawaan (misal Safari iOS / Firefox), sistem beralih ke `MediaRecorder` -> `/api/ai/transcribe-audio`, yang membutuhkan `GEMINI_API_KEY` aktif di server dan batas segmen audio maksimal 10 MB (~90 detik).
* **Solusi**:
  1. Izinkan akses mikrofon untuk domain aplikasi di bilah alamat peramban dan pastikan akses menggunakan HTTPS/`localhost`.
  2. Pastikan `GEMINI_API_KEY` aktif di server bila memakai peramban yang mengandalkan cadangan `MediaRecorder`.
  3. Rekam dikte per segmen ringkas (di bawah 90 detik) dan pastikan bahasa pengenalan (`ID` / `EN` / `AR`) sesuai dengan ucapan Anda.

### Kendala 4: Tab Navigasi atau Konten Terpotong pada Layar Smartphone
* **Gejala**: Bilah filter status pada Pustaka atau kolom papan Kanban di Studio Menulis terlihat memanjang ke samping.
* **Penyebab**: Bilah filter dan papan Kanban sengaja memakai kontainer gulir horisontal (`overflow-x-auto` / `snap-x`) agar tetap nyaman tanpa memecah layout vertikal mobile.
* **Solusi**: Geser (*swipe*) bilah filter atau kolom secara horisontal ke kiri atau kanan. Jika terjadi tumpang tindih atau overflow halaman tidak wajar, muat ulang halaman agar cache PWA memperbarui bundel CSS terbaru.

### Kendala 5: Catatan atau Progres Membaca Hilang Setelah Peramban Ditutup
* **Gejala**: Data kembali kosong dan layar sambutan muncul kembali keesokan harinya.
* **Penyebab**: Aplikasi dibuka melalui *Incognito / Private Browsing*, atau ekstensi pembersih peramban menghapus data situs secara otomatis.
* **Solusi**:
  1. Selalu gunakan jendela peramban reguler (bukan *Incognito*).
  2. Aktifkan **Aktifkan proteksi permanen** (*Persistent Storage*) pada menu **Pengaturan > Penyimpanan Lokal & Ruang Kerja**.
  3. Unduh **Ekspor Backup JSON** secara berkala agar seluruh 8 store IndexedDB dapat dipulihkan dalam hitungan detik.

### Kendala 6: Tampilan Graf Pengetahuan Terasa Berat
* **Gejala**: Simulasi fisika simpul D3.js terasa lambat saat catatan sudah mencapai ratusan entri; simpul dan label saling bertumpuk di layar HP.
* **Solusi**: Layout graf kini deterministik dan konvergen sebelum tampil (posisi simpul dipertahankan antar render), dengan auto-fit saat load dan tombol **Sesuaikan** untuk mengembalikan tampilan ke layar. Label simpul hanya tampil penuh bila zoom cukup besar (atau pada simpul terpilih/hover/tetangga) — perbesar dengan cubit/jepit untuk membaca label, atau ketuk simpul untuk melihat labelnya beserta tetangganya. Bila graf masih terlalu padat, gunakan tombol filter tipe simpul di panel atas Graf Pengetahuan untuk menyembunyikan kategori tertentu sementara waktu dan hindari menyeret simpul terlalu cepat secara berulang.
