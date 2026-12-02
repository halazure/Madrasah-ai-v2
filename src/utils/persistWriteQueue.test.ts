import test from "node:test";
import assert from "node:assert/strict";
import type { StateStorage } from "zustand/middleware";
import { withSerializedWrites } from "../store/persistWriteQueue";

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

interface MockBackend {
  storage: StateStorage;
  read: () => string | null;
}

/**
 * Storage asinkron yang menunda flush — memodelkan IndexedDB/localforage.
 * Penulisan PERTAMA mendapat jeda ekstra sehingga, tanpa serialisasi,
 * penulisan itu selesai SETELAH penulisan kedua (urutan commit terbalik).
 */
function createMockStorage(baseDelayMs: number, firstWriteExtraDelayMs = 0): MockBackend {
  let value: string | null = null;
  let calls = 0;
  return {
    storage: {
      getItem: async () => value,
      setItem: async (_name: string, next: string) => {
        calls += 1;
        const delay =
          baseDelayMs + (calls === 1 && firstWriteExtraDelayMs > 0 ? firstWriteExtraDelayMs : 0);
        await sleep(delay);
        value = next;
      },
      removeItem: async () => {
        value = null;
      },
    },
    read: () => value,
  };
}

test("W-2: serialized persist writes — slow earlier write cannot overwrite newer save", async () => {
  // Skenario D3: simpan pertama (snapshot lama) diterbitkan, lalu simpan
  // kedua (nilai baru yang diketik) — tulis pertama lambat dan selesai
  // belakangan. Tanpa antrean, nilai lama menang; dengan antrean, nilai
  // terbaru yang diterbitkan terakhir selalu menang.
  const backend = createMockStorage(5, 40);
  const queued = withSerializedWrites(backend.storage);

  const first = queued.setItem("madrasah-notes-storage-v2", "SNAPSHOT-LAMA");
  const second = queued.setItem("madrasah-notes-storage-v2", "SNAPSHOT-BARU");
  await Promise.all([first, second]);

  assert.equal(backend.read(), "SNAPSHOT-BARU");
});

test("W-2: control — the same delayed storage loses the race without serialization", async () => {
  // Kasus kontrol: membuktikan mock di atas benar-benar dapat mendeteksi
  // race ini. Storage mentah (tanpa pembungkus) menyelesaikan tulis
  // pertama belakangan, sehingga snapshot lama menimpa simpan yang baru.
  const backend = createMockStorage(5, 40);

  const first = backend.storage.setItem("madrasah-notes-storage-v2", "SNAPSHOT-LAMA");
  const second = backend.storage.setItem("madrasah-notes-storage-v2", "SNAPSHOT-BARU");
  await Promise.all([first, second]);

  assert.equal(backend.read(), "SNAPSHOT-LAMA");
});

test("W-2: queued storage getItem observes the latest issued write", async () => {
  const backend = createMockStorage(30);
  const queued = withSerializedWrites(backend.storage);

  const pending = queued.setItem("k", "TERBARU");
  // Pembacaan yang datang selagi tulis tertunda harus melihat nilai
  // terbaru, bukan snapshot sebelum tulis diterbitkan.
  assert.equal(await queued.getItem("k"), "TERBARU");
  await pending;
  assert.equal(await queued.getItem("k"), "TERBARU");
});

test("W-2: removeItem joins the same queue as setItem", async () => {
  const backend = createMockStorage(5, 40);
  const queued = withSerializedWrites(backend.storage);

  const first = queued.setItem("k", "AKAN-DIHAPUS");
  const second = queued.removeItem("k");
  await Promise.all([first, second]);
  assert.equal(backend.read(), null);

  const third = queued.setItem("k", "DITULIS-LAGI");
  await third;
  assert.equal(backend.read(), "DITULIS-LAGI");
});

test("W-2: flush resolves after all writes issued so far", async () => {
  const backend = createMockStorage(20);
  const queued = withSerializedWrites(backend.storage);

  const pending = queued.setItem("k", "TERSIMPAN");
  await queued.flush();
  assert.equal(backend.read(), "TERSIMPAN");
  await pending;
});
