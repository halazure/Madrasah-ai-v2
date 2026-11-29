# 🤝 09. Panduan Kontribusi Pengembang (Contribution Guidelines)

Kami menyambut baik kontribusi pengembang, desainer, akademisi, dan pengguna untuk bersama-sama menjaga kualitas **Madrasah — Personal Knowledge Operating System**.

---

## 9.1 Siklus Kontribusi Kode (Developer Workflow)

Setiap kontribusi kode wajib mengikuti alur kerja terstruktur berikut:

```
[Fork Repositori] ---> [Buat Branch Fitur] ---> [Tulis Kode & Unit Test]
                                                           |
                                                           v
[Kirim Pull Request] <-- [Linter, Test & Build] <-- [Komit Perubahan]
```

1. **Fork & Clone**: Lakukan fork terhadap repositori Madrasah ke akun pribadi Anda, lalu clone ke lingkungan lokal.
2. **Buat Cabang Kerja (Branching)**: Jangan menulis kode langsung di cabang `main`. Gunakan prefiks yang jelas:
   - Fitur baru: `feature/nama-fitur`
   - Perbaikan bug: `bugfix/deskripsi-error`
   - Pembaruan dokumen: `docs/nama-dokumen`
3. **Patuhi Aturan Desain**: Rujuk `AGENTS.md` dan `docs/02_design_and_ux.md` sebelum membuat atau mengubah komponen. Pastikan seluruh UI mengikuti palet monokrom slate, tipografi baku (`Plus Jakarta Sans` untuk judul, `Inter` untuk teks layar, `JetBrains Mono` untuk metadata/angka), lengkungan `rounded-2xl`/`rounded-xl`, target sentuh `>= 44px`, dan set ikon tunggal `@lucide-react`.
4. **Kirim Pull Request (PR)**: Sertakan ringkasan perubahan yang jelas dan pastikan seluruh dokumentasi terkait di `/docs/` ikut diperbarui.

---

## 9.2 Konvensi Pesan Komit (Commit Message Conventions)

Gunakan format **Conventional Commits**:

`<tipe>(<lingkup-opsional>): <deskripsi pendek dalam bahasa Indonesia>`

Daftar tipe yang diizinkan:
- **`feat`**: Penambahan fitur baru (`feat(library): tambah ekstraktor metadata DOI`).
- **`fix`**: Perbaikan bug (`fix(nav): rapikan tata letak header drawer mobile`).
- **`docs`**: Pembaruan dokumentasi (`docs: sinkronkan dokumentasi API dan modul v1.2.5`).
- **`style`**: Penyesuaian gaya visual tanpa mengubah logika (`style: seragamkan radius input ke rounded-xl`).
- **`refactor`**: Restrukturisasi kode demi efektivitas (`refactor(catalog): satukan logika fallback pencarian`).
- **`chore`**: Pemeliharaan dependensi atau skrip build (`chore: perbarui konfigurasi esbuild`).

---

## 9.3 Standar Kualitas & Pemeriksaan Mandiri

Sebelum mengajukan Pull Request, pastikan kontribusi Anda lolos pemeriksaan berikut:

### 1. Kepatuhan TypeScript (Zero Type Errors)
```bash
npm run lint
```
Menjalankan `tsc --noEmit` secara penuh dan harus selesai tanpa kesalahan tipe maupun variabel/impor menggantung.

### 2. Pengujian Unit Logika Murni (`node:test` via `tsx`)
```bash
npx tsx --test src/utils/*.test.ts
```
Setiap perubahan pada utilitas murni (misalnya pemeringkatan katalog, ketahanan suara, migrasi V2, maupun persistensi pustaka) harus mempertahankan kelulusan seluruh uji unit atau menambahkan kasus uji baru yang relevan.

### 3. Keberhasilan Bundling Produksi
```bash
npm run build
```
Memastikan aset Vite SPA dan bundel server `dist/server.cjs` terbangun bersih tanpa error.

### 4. Kebersihan Kode, State & Ergonomi Mobile
- **Aksesibilitas Mobile**: Uji tampilan pada viewport sempit (`360px`–`420px`) serta desktop; pastikan tidak ada overflow horisontal (`scrollWidth <= clientWidth`), target sentuh minimal `44px`, dan dialog modal tidak tertutup oleh `MobileNav`.
- **Registri Penyimpanan Lokal**: Bila menambah atau mengubah Zustand store yang dipersistensikan di IndexedDB, pastikan store terdaftar di `src/store/indexedDbStorage.ts` agar tercakup dalam diagnostik, ekspor JSON terpadu, impor, dan reset data.
- **Modularitas & Documentation Hygiene**: Hindari pengulangan logika komponen, jaga file tetap terpisah rapi di `src/components/`, `src/utils/`, atau `src/modules/`, dan perbarui `/docs/` setiap kali ada perubahan fungsional atau endpoint API.
