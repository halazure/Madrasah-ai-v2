import test from "node:test";
import assert from "node:assert/strict";
import { validateAndPreviewBackup } from "../store/indexedDbStorage";

/**
 * WS-F: validasi impor/restore backup (bagian yang dapat diuji tanpa
 * peramban). Restore penuh ke IndexedDB adalah operasi destruktif dan
 * hanya boleh diuji di profil/isolasi peramban terpisah — bukan di sini.
 * Berkas backup FAT asli (2026-12-01) juga sudah diperiksa secara ad hoc:
 * summary totalEntities=10 dengan breakdown notes=1, books=3, drafts=1,
 * concepts=0, projects=1, paths=1, flashcards=1, relations=2 (L-5b).
 */
function makeV2Backup(): string {
  return JSON.stringify({
    _madrasah_backup: true,
    format: "madrasah-local-v2",
    version: 2,
    timestamp: "2026-12-01T17:42:25.177Z",
    stores: {
      notes_store: {
        "madrasah-notes-storage-v2": {
          state: { notes: [{ id: "n1", title: "Catatan uji" }], tags: [], folders: [] },
        },
      },
      library_store: {
        "madrasah-library-storage-v2": {
          state: {
            books: [
              { id: "b1", title: "Buku Satu" },
              { id: "b2", title: "Buku Dua" },
            ],
            authors: [],
          },
        },
      },
    },
    preferences: {},
  });
}

test("backup validation accepts a valid v2 backup and counts entities (WS-F, L-5b)", () => {
  const summary = validateAndPreviewBackup(makeV2Backup());
  assert.equal(summary.version, 2);
  assert.equal(summary.storeCount, 2);
  assert.equal(summary.totalEntities, 3);
  assert.equal(summary.breakdown.notes, 1);
  assert.equal(summary.breakdown.books, 2);
  assert.equal(summary.breakdown.drafts, 0);
  // summary.breakdown memiliki 8 kunci; total adalah jumlah nilainya.
  assert.equal(Object.keys(summary.breakdown).length, 8);
  assert.equal(
    Object.values(summary.breakdown).reduce((a, b) => a + b, 0),
    summary.totalEntities
  );
});

test("backup validation rejects corrupt, empty, and wrong-format files (WS-F)", () => {
  assert.throws(() => validateAndPreviewBackup("not json"), /not valid JSON/);
  assert.throws(() => validateAndPreviewBackup("[]"), /Format berkas JSON/);
  assert.throws(
    () => validateAndPreviewBackup(JSON.stringify({ version: 99 })),
    /tidak memuat data Madrasah yang valid/
  );
  assert.throws(
    () => validateAndPreviewBackup(JSON.stringify({ _madrasah_backup: true, version: 3, stores: {} })),
    /lebih baru daripada versi aplikasi/
  );
  assert.throws(
    () =>
      validateAndPreviewBackup(
        JSON.stringify({ _madrasah_backup: true, version: 2, stores: {} })
      ),
    /Berkas backup kosong/
  );
});
