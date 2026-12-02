import test from "node:test";
import assert from "node:assert/strict";
import { cosineSimilarity } from "../lib/semanticSearch";

/**
 * WS-F: mekanika pencarian semantik (murni, tanpa mengunduh model).
 * Pemeriksaan model live dilakukan ad hoc di Node: embedding 384 dimensi,
 * sim(fotosintesis, klorofil)=0.588 vs sim(fotosintesis, rendang)=0.407,
 * dan searchSemantic mengembalikan hasil di atas threshold 0.38.
 * Catatan: model Xenova/all-MiniLM-L6-v2 berbahasa Inggris — untuk konten
 * Indonesia, skor kemiripan antar-dokumen berkisar ~0.39-0.40 dan urutan
 * teratas bisa meleset (temuan WS-F, bukan regresi; lihat laporan).
 */
test("cosine similarity behaves correctly (WS-F)", () => {
  assert.equal(cosineSimilarity([1, 0], [1, 0]), 1);
  assert.equal(cosineSimilarity([1, 0], [0, 1]), 0);
  assert.equal(cosineSimilarity([1, 0], [-1, 0]), -1);
  assert.equal(cosineSimilarity([], []), 0);
  assert.equal(cosineSimilarity([1, 2], [1]), 0);
  assert.equal(cosineSimilarity([0, 0], [1, 1]), 0);
  const sim = cosineSimilarity([1, 2, 3], [1, 2, 3]);
  assert.ok(Math.abs(sim - 1) < 1e-9);
  // Vektor yang hampir sama harus lebih mirip daripada yang tidak terkait.
  assert.ok(
    cosineSimilarity([0.9, 0.1, 0.2], [1, 0, 0.2]) >
      cosineSimilarity([0.9, 0.1, 0.2], [0, 1, 0.9])
  );
});
