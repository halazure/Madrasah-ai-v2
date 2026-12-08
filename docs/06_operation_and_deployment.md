# ⚙️ 06. Panduan Operasional, Instalasi, dan Deployment

Dokumen ini berisi informasi operasional teknis mengenai konfigurasi lingkungan, keamanan sistem, pengujian, serta langkah instalasi untuk pengembangan lokal maupun rilis produksi.

---

## 6.1 Protokol Keamanan dan Optimasi Performa

### 1. Perlindungan Kredensial Server
Seluruh interaksi kecerdasan buatan dan kunci API opsional disalurkan melalui server Express (`server.ts` / `server/app.ts`). Kredensial seperti `GEMINI_API_KEY` dan `GOOGLE_BOOKS_API_KEY` hanya dibaca di memori server dan **tidak pernah** disuntikkan ke bundel peramban klien.

### 2. Efisiensi Memori & Penyimpanan Lokal
- **Dynamic Vite Importing**: Pada server backend, modul Vite hanya diimpor secara dinamis ketika `process.env.NODE_ENV !== "production"`, menjaga jejak memori server produksi tetap ringan.
- **IndexedDB Multi-Store Registry**: State frontend disimpan secara terisolasi di 8 *object store* IndexedDB dalam `madrasah_db` (via `localforage`), melewati batas 5MB `localStorage`, dilengkapi ekspor/impor cadangan JSON terpadu (`madrasah-local-v2`) serta dukungan *Persistent Storage* peramban.

---

## 6.2 Konfigurasi Variabel Lingkungan (.env)

Aplikasi membutuhkan file `.env` di direktori akar untuk fitur AI sisi server. Salin file `.env.example` ke `.env` dan sesuaikan variabel berikut:

| Nama Variabel | Status | Nilai Default | Keterangan |
| :--- | :--- | :--- | :--- |
| `GEMINI_API_KEY` | **Wajib untuk fitur AI & Transkripsi** | *Kosong* | Kredensial Google Gemini API untuk `@google/genai` (fitur inti tanpa AI tetap bekerja penuh tanpa kunci ini). |
| `GEMINI_MODEL` | Opsional | *Hybrid Otomatis* | Override opsional nama model Gemini (biarkan kosong agar server otomatis memilih `gemini-3.1-flash-lite` dan `gemini-4-hydrogen`). |
| `GOOGLE_BOOKS_API_KEY` | Opsional | *Kosong* | Kunci Google Books API sisi server untuk cadangan pencarian `/api/ai/book-info` ketika kuota browser klien terkena pembatasan (*rate limit*). |
| `APP_URL` | Opsional | *Kosong* | Alamat URL publik aplikasi Anda. |
| `VITE_GOOGLE_DRIVE_CLIENT_ID` | Opsional (wajib untuk sinkronisasi Drive) | *Kosong* | Client ID OAuth Web (publik, bukan rahasia) untuk Google Identity Services + Drive API, scope `drive.file`. Gratis, tanpa billing. Tanpa variabel ini tombol Hubungkan Drive nonaktif. Lihat `docs/12_drive_cloud_sync.md` §12.7. |
| `NODE_ENV` | Otomatis | `development` | Mengontrol mode jalannya aplikasi (`development` atau `production`). |

---

## 6.3 Panduan Instalasi, Pengujian & Pengembangan Lokal

### Prasyarat Sistem
- **Node.js**: Versi 18 ke atas (Direkomendasikan versi LTS terbaru).
- **NPM**: Versi 9 ke atas (bawaan Node.js).

### Langkah-Langkah Memulai

1. **Unduh Sumber Kode**
   Pastikan Anda berada di direktori akar proyek Madrasah.

2. **Pasang Paket Dependensi**
   ```bash
   npm install
   ```

3. **Buat Berkas Konfigurasi Lingkungan**
   ```bash
   cp .env.example .env
   ```
   Buka file `.env` dan isi `GEMINI_API_KEY` (serta opsional `GOOGLE_BOOKS_API_KEY` bila dibutuhkan).

4. **Jalankan Server Pengembangan**
   ```bash
   npm run dev
   ```
   Buka peramban dan arahkan ke **`http://localhost:3000`**.

5. **Jalankan Pengujian Unit & Validasi Tipe**
   - Pengecekan TypeScript ketat:
     ```bash
     npm run lint
     ```
   - Pengujian unit logika murni (`node:test` via `tsx`):
     ```bash
     npx tsx --test src/utils/*.test.ts
     ```

---

## 6.4 Alur Deployment Produksi (Full-Stack Container)

Aplikasi Madrasah dapat dikemas ke dalam Container (Docker / Google Cloud Run) atau dijalankan langsung di server Node.js.

### 1. Proses Pembangunan (Build Phase)
```bash
npm run build
```
Perintah ini menjalankan dua tahap berurutan:
1. **Pembangunan Frontend**: Vite mengompilasi React, TypeScript, aset PWA, dan Tailwind CSS v4 ke direktori `/dist`.
2. **Pembundelan Backend**: `esbuild` membundel `server.ts` menjadi satu berkas CommonJS di **`dist/server.cjs`** lengkap dengan sourcemap.

### 2. Proses Menjalankan Produksi (Runtime Phase)
```bash
npm run start
```
Menjalankan **`node dist/server.cjs`** pada port **3000** (`0.0.0.0`), melayani berkas statis `/dist` dan seluruh 12 rute API `/api/*`.

---

## 6.5 Panduan Deployment ke Vercel (Serverless Architecture)

Madrasah mendukung penuh deployment ke **Vercel** memakai gabungan Static Edge CDN + Node.js Serverless Function.

### 1. Struktur Arsitektur Vercel
- **Frontend SPA**: Dibangun lewat `vite build` dan disajikan dari direktori `dist/`.
- **Backend API (Serverless Function)**: Berkas **`api/index.ts`** mengekspor instance Express dari `server/app.ts` dengan konfigurasi `maxDuration: 60` dan `memory: 1024`.
- **Penyelarasan Rute (`vercel.json`)**:
  ```json
  {
    "$schema": "https://openapi.vercel.sh/vercel.json",
    "framework": "vite",
    "outputDirectory": "dist",
    "functions": {
      "api/index.ts": {
        "maxDuration": 60,
        "memory": 1024
      }
    },
    "rewrites": [
      { "source": "/api/(.*)", "destination": "/api" },
      { "source": "/(.*)", "destination": "/index.html" }
    ]
  }
  ```
- **Proteksi Stream Serverless**: `server/app.ts` menyertakan middleware pendeteksi `req._body` agar kompatibel dengan runtime Vercel yang melakukan *pre-parse* body sebelum diteruskan ke Express.

### 2. Langkah-Langkah Deploy ke Vercel
1. Hubungkan repositori proyek di dashboard [Vercel](https://vercel.com) (**Add New > Project**).
2. Pastikan **Framework Preset** adalah `Vite`, **Build Command** `npm run build`, dan **Output Directory** `dist`.
3. Isi **Environment Variables** pada pengaturan proyek Vercel:
   - `GEMINI_API_KEY`: Kunci Google Gemini API.
   - `GEMINI_MODEL`: Opsional (kosongkan untuk routing hybrid otomatis).
   - `GOOGLE_BOOKS_API_KEY`: Opsional (cadangan kuota pencarian Google Books di sisi server).
   - `APP_URL`: URL domain Vercel Anda (misal `https://madrasah-pwa.vercel.app`).
4. Klik **Deploy** dan verifikasi kesehatan endpoint dengan mengakses `https://<domain-anda>.vercel.app/api/health`:
   ```json
   {
     "status": "ok",
     "service": "madrasah-api",
     "timestamp": 1788898323686,
     "environment": "vercel"
   }
   ```
