import type { StateStorage } from 'zustand/middleware';

/**
 * Serialisasi penulisan persist asinkron (W-2).
 *
 * Akar masalah: middleware `persist` Zustand memanggil `storage.setItem`
 * (fire-and-forget) pada SETIAP `set`, tanpa mengantrekan dan tanpa
 * menunggu tulisannya. Kontrak `StateStorage.setItem` hanyalah
 * `Promise<void>` — tidak ada jaminan dua penulisan konkuren commit sesuai
 * urutan pemanggilan. Akibatnya penulisan lambat/ter-coba-ulang yang
 * diterbitkan lebih dulu dapat mendarat SETELAH penulisan yang lebih baru
 * dan diam-diam mengembalikan snapshot lama:
 *
 * - Simpan cepat: tulis `updateNote` (nilai baru) disusul tulis `indexNote`
 *   (embedding yang mendarat detik kemudian) atau tulis dari aksi
 *   sebelumnya; bila tulis lama mendarat terakhir, reload membaca judul
 *   lama, kutipan kosong, dan ekor refleksi hilang — padahal toast
 *   "Tersimpan" sudah tampil.
 * - Hapus lalu reload segera: tulis hapus kalah dengan tulis lama yang
 *   masih membawa entitas itu, sehingga catatan "hidup kembali".
 *
 * Pembungkus ini merantaikan seluruh `setItem`/`removeItem` per instans
 * storage sehingga penulisan commit sesuai urutan penerbitan (yang
 * diterbitkan terakhir selalu menang), dan `getItem` menunggu penulisan
 * yang tertunda agar pembacaan di halaman yang sama selalu melihat nilai
 * terbaru. Dipakai oleh `createIndexedDbStorage`, sehingga berlaku untuk
 * kedelapan domain store sekaligus.
 */
export interface FlushableStateStorage extends StateStorage {
  /** Resolve setelah seluruh penulisan yang sudah diantrekan selesai. */
  flush: () => Promise<void>;
}

export function withSerializedWrites(storage: StateStorage): FlushableStateStorage {
  let tail: Promise<void> = Promise.resolve();

  const enqueue = (op: () => unknown): Promise<void> => {
    // `await op()` menunggu tulis asinkron storage (tipenya `unknown`
    // pada StateStorage generik) sebelum penulisan berikutnya dijalankan.
    const run: Promise<void> = tail.then(
      async () => {
        await op();
      },
      async () => {
        await op();
      }
    );
    // Rantai tetap hidup bila satu penulisan gagal; pemanggil tetap
    // menerima penolakan dari promise penulisan itu sendiri.
    tail = run.catch(() => undefined);
    return run;
  };

  return {
    getItem: (name) => tail.then(() => storage.getItem(name)),
    setItem: (name, value) => enqueue(() => storage.setItem(name, value)),
    removeItem: (name) => enqueue(() => storage.removeItem(name)),
    flush: () => tail,
  };
}
