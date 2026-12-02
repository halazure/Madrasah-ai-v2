/**
 * Penjaga sinkronisasi editor (M-4).
 *
 * Masalah: halaman detail catatan/tulisan menyalin nilai dari store ke state
 * lokal (draf) pada SETIAP perubahan identitas objek store — termasuk
 * penulisan latar belakang seperti `indexNote` (embedding semantik yang
 * mendarat detik kemudian) atau perubahan metadata. Tanpa pemeriksaan,
 * penulisan itu menimpa ketikan yang belum tersimpan.
 *
 * Aturan:
 * - Entitas yang dilihat berganti (id berbeda) -> selalu sinkronkan.
 * - Entitas sama dan draf bersih -> sinkronkan (perubahan eksternal boleh
 *   masuk, mis. hasil penulisan embedding).
 * - Entitas sama dan draf kotor (ada ketikan belum tersimpan) -> JANGAN
 *   sinkronkan; draf pengguna menang sampai ia menyimpan atau berpindah.
 *
 * Kontrol yang menulis langsung ke store (folder, jenis, status, tag)
 * tetap aman karena mereka juga memperbarui state lokal secara langsung.
 */
export interface EditorSyncInput {
  /** Id entitas yang sedang dilihat (null bila belum ada). */
  currentId: string | null;
  /** Id entitas yang terakhir disinkronkan ke draf. */
  lastSyncedId: string | null;
  /** Apakah draf lokal memiliki perubahan yang belum tersimpan. */
  isDirty: boolean;
}

export function shouldSyncEditorFromStore(input: EditorSyncInput): boolean {
  if (!input.currentId) return false;
  if (input.currentId !== input.lastSyncedId) return true;
  return !input.isDirty;
}
