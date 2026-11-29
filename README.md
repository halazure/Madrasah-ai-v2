# 🕋 Madrasah — Personal Knowledge Operating System

> **Personal Knowledge Operating System (PKOS) — Monochrome Slate Edition**

```
Versi: v1.2.5  |  Kreator: Egi Setia (egiistw88)  |  Lisensi: © 2026 Madrasah OS
Motto: "Tuntutlah ilmu dari buaian hingga ke liang lahat." (Hadits Riwayat)
```

**Madrasah — Personal Knowledge Operating System** adalah sistem operasi pengetahuan pribadi (Personal Knowledge Operating System) modern yang dirancang khusus untuk mengintegrasikan seluruh siklus hidup intelektual individu. Aplikasi ini menggabungkan penataan kurikulum belajar, manajemen literatur pustaka multi-sumber, pencatatan Markdown berbasis Zettelkasten, dikte suara (*Voice-to-Text*) hibrida, penulisan bebas gangguan, serta pelatihan retensi ingatan jangka panjang melalui kartu flash (*spaced repetition*) dalam satu antarmuka monokromatik yang hening dan tanpa distraksi.

Aplikasi ini dioptimalkan sepenuhnya untuk perangkat desktop maupun mobile secara responsif (penyimpanan lokal penuh via IndexedDB tanpa akun cloud), menghadirkan harmoni visual tinggi, tipografi presisi, mesin penautan entitas otomatis (*Automated Knowledge & Entity Linking*), serta fungsionalitas cerdas berbasis **Google Gemini API (`@google/genai`)**.

---

## 📚 Daftar Isi Dokumentasi Resmi (Single Source of Truth)

Untuk memudahkan penelusuran, arsitektur informasi, dan pemeliharaan jangka panjang, dokumentasi Madrasah disusun secara modular ke dalam direktori `/docs` berikut:

### [🕋 01. Identitas, Visi, dan Filosofi Produk](docs/01_identity_and_philosophy.md)
*Menjelaskan makna nama "Madrasah", visi demokratisasi manajemen pengetahuan pribadi tingkat lanjut, filosofi belajar terstruktur, prinsip kedaulatan data lokal, serta batasan epistemik Ta'dib.*

### [🎨 02. Desain dan Sistem Pengalaman Pengguna (UI/UX)](docs/02_design_and_ux.md)
*Dokumentasi prinsip estetika monokrom murni (Monochrome Zen), penolakan terhadap ornamen hiasan teknis palsu (Anti-AI-Slop), spesifikasi tipografi (`Plus Jakarta Sans`, `Inter`, `JetBrains Mono`), lengkukan elemen (`rounded-2xl`/`rounded-xl`), penataan layering z-index, serta standarisasi responsivitas seluler.*

### [🛠️ 03. Arsitektur Sistem dan Struktur Proyek](docs/03_architecture_and_project_structure.md)
*Rincian diagram hubungan klien-server, struktur direktori proyek aktual (komponen, hooks, utilitas, unit test, dan server), arsitektur IndexedDB multi-store, serta standar TypeScript ketat.*

### [📦 04. Panduan Modul dan Fitur Sistem](docs/04_modules_and_features.md)
*Penjelasan fungsional lengkap seluruh pilar Madrasah: Beranda, Analitik, Kurikulum, Pustaka (kaskade 6 katalog + ekstraktor URL/DOI + Web AI Search), Otak Kedua (Zettelkasten), Konsep, Graf Pengetahuan, Ulasan SM-2 (teks & lisan), Proyek Kerja, Studio Menulis, Voice-to-Text hibrida, serta Pengaturan & Ekspor.*

### [📊 05. Model Data dan Integrasi API Backend](docs/05_data_model_and_api.md)
*Definisi skema antarmuka TypeScript untuk seluruh entitas sistem (`src/types/index.ts`), dokumentasi lengkap 12 rute API backend Express, pembatasan frekuensi, Bounded LRU Cache (TTL 2 jam, maks 500 entri), dan sanitasi JSON AI.*

### [⚙️ 06. Panduan Operasional, Instalasi, dan Deployment](docs/06_operation_and_deployment.md)
*Panduan instalasi prasyarat lokal, konfigurasi variabel lingkungan (`.env`), penyimpanan lokal IndexedDB, pengujian unit test & linter, serta alur build produksi full-stack dan Vercel Serverless.*

### [🗺️ 07. Peta Jalan Pengembangan (Roadmap) dan Changelog](docs/07_roadmap_and_changelog.md)
*Melacak sejarah rilis perubahan sistem (changelog) serta memetakan perkembangan arsitektur penyimpanan lokal, lapisan Ta'dib, Voice-to-Text, ketahanan katalog, dan ekosistem publikasi.*

### [❓ 08. Pertanyaan Umum (FAQ) dan Panduan Pemecahan Masalah](docs/08_faq_and_troubleshooting.md)
*Jawaban atas privasi data IndexedDB, filosofi warna monokrom, serta solusi praktis kendala API Gemini, pencarian katalog buku/kuota Google Books, izin mikrofon dikte suara, dan performa graf.*

### [🤝 09. Panduan Kontribusi Pengembang (Contribution Guidelines)](docs/09_contribution_guidelines.md)
*Siklus kontribusi kode, konvensi pesan komit, standar pengujian unit test (`tsx --test`), TypeScript linter, dan kebersihan dokumentasi sebelum Pull Request.*

---

## ⚡ Langkah Cepat Memulai (Quick Start)

### 1. Unduh Dependensi
```bash
npm install
```

### 2. Konfigurasi Variabel Lingkungan
Salin `.env.example` menjadi `.env` dan masukkan kunci API **Google Gemini** Anda:
```bash
cp .env.example .env
```
Isi variabel utama di dalam `.env`:
```env
# Penyedia AI Tunggal (Google GenAI SDK — Hybrid Hemat Token)
GEMINI_API_KEY="your-google-gemini-api-key"
GEMINI_MODEL="" # Opsional: kosongkan untuk routing hybrid otomatis (gemini-3.1-flash-lite & gemini-4-hydrogen)
GOOGLE_BOOKS_API_KEY="" # Opsional: menambah kuota pencarian Google Books via server
```

### 3. Jalankan Server Lokal
```bash
npm run dev
```
Aplikasi berjalan secara terintegrasi pada port **3000** di alamat **`http://localhost:3000`**.

---

*Madrasah — Personal Knowledge Operating System dirancang dengan ketulusan, kesederhanaan monokrom, dan fungsionalitas tinggi untuk menemani petualangan intelektual Anda.*
