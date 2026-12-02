import test from "node:test";
import assert from "node:assert/strict";
import {
  cosineSimilarity,
  EMBEDDING_MODEL_ID,
  SEMANTIC_SIMILARITY_THRESHOLD,
} from "../lib/semanticSearch";

/**
 * Mekanika pencarian semantik (murni, tanpa mengunduh model).
 * Model aktif: Xenova/multilingual-e5-small (migrasi dari MiniLM, Des 2026 —
 * benchmark 44 dokumen / 30 query Indonesia: NDCG@5 0,941 vs 0,664).
 * Threshold default 0,82 dikalibrasi dari benchmark tersebut; threshold lama
 * 0,38 tidak berlaku untuk e5 (pada 0,38 semua dokumen lolos).
 * Pemeriksaan model live dilakukan ad hoc di Node dengan cache model.
 */
test("konfigurasi model semantik aktif adalah e5 dengan threshold 0,82", () => {
  assert.equal(EMBEDDING_MODEL_ID, "Xenova/multilingual-e5-small");
  assert.equal(SEMANTIC_SIMILARITY_THRESHOLD, 0.82);
});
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
