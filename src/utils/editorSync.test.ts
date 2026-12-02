import test from "node:test";
import assert from "node:assert/strict";
import { shouldSyncEditorFromStore } from "./editorSync";

test("editor sync guard: navigates, clean drafts, and dirty drafts (M-4)", () => {
  // Entitas baru dibuka -> sinkronkan.
  assert.equal(
    shouldSyncEditorFromStore({ currentId: "n1", lastSyncedId: null, isDirty: false }),
    true
  );
  // Berpindah ke catatan lain, walau draf kotor -> sinkronkan (draf lama
  // sudah ditinggalkan).
  assert.equal(
    shouldSyncEditorFromStore({ currentId: "n2", lastSyncedId: "n1", isDirty: true }),
    true
  );
  // Entitas sama, draf bersih -> sinkronkan (perubahan latar belakang
  // seperti embedding boleh masuk).
  assert.equal(
    shouldSyncEditorFromStore({ currentId: "n1", lastSyncedId: "n1", isDirty: false }),
    true
  );
  // Entitas sama, draf kotor -> JANGAN sinkronkan (ketikan pengguna menang).
  // Inilah regresi M-4: indexNote yang mendarat saat mengetik tidak boleh
  // menimpa draf.
  assert.equal(
    shouldSyncEditorFromStore({ currentId: "n1", lastSyncedId: "n1", isDirty: true }),
    false
  );
  // Tidak ada entitas -> jangan sinkronkan.
  assert.equal(
    shouldSyncEditorFromStore({ currentId: null, lastSyncedId: "n1", isDirty: false }),
    false
  );
});

test("editor sync guard models the FAT M-4 sequence", () => {
  // 1. Catatan dibuat dan dibuka: sinkron awal.
  let lastSyncedId: string | null = null;
  assert.equal(
    shouldSyncEditorFromStore({ currentId: "n1", lastSyncedId, isDirty: false }),
    true
  );
  lastSyncedId = "n1";
  // 2. Pengguna mengetik (draf kotor).
  // 3. indexNote async mendarat (objek store baru, id sama) -> ditolak.
  assert.equal(
    shouldSyncEditorFromStore({ currentId: "n1", lastSyncedId, isDirty: true }),
    false
  );
  // 4. Pengguna menyimpan (draf bersih) -> sinkron berikutnya diizinkan.
  assert.equal(
    shouldSyncEditorFromStore({ currentId: "n1", lastSyncedId, isDirty: false }),
    true
  );
});
