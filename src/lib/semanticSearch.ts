import { pipeline, env } from '@xenova/transformers';
import { create } from 'zustand';

// Model embedding semantik lokal (benchmark 2026-12-02, 44 dokumen / 30 query
// Indonesia): Xenova/multilingual-e5-small — NDCG@5 0,941 vs MiniLM 0,664,
// Recall@5 0,892 vs 0,605, MRR 1,0 vs 0,748. Model (~129 MB) diunduh sekali
// saat pertama kali dipakai, lalu di-cache oleh browser. e5 WAJIB memakai
// prefix "query: " / "passage: " (lihat kartu model intfloat) dan threshold
// yang dikalibrasi ulang — JANGAN campur embedding antar-model.
export const EMBEDDING_MODEL_ID = 'Xenova/multilingual-e5-small';
export const SEMANTIC_SIMILARITY_THRESHOLD = 0.82;
env.allowRemoteModels = true;
env.allowLocalModels = false;

interface SemanticSearchState {
  isModelLoading: boolean;
  modelError: string | null;
  setIsModelLoading: (loading: boolean) => void;
  setModelError: (error: string | null) => void;
}

export const useSemanticSearchStore = create<SemanticSearchState>((set) => ({
  isModelLoading: false,
  modelError: null,
  setIsModelLoading: (loading: boolean) => set({ isModelLoading: loading }),
  setModelError: (error: string | null) => set({ modelError: error }),
}));

let embedder: any = null;
let embedderPromise: Promise<any> | null = null;

export async function getEmbedder() {
  if (embedder) return embedder;
  if (embedderPromise) return embedderPromise;

  const store = useSemanticSearchStore.getState();
  store.setIsModelLoading(true);
  store.setModelError(null);

  embedderPromise = pipeline('feature-extraction', EMBEDDING_MODEL_ID)
    .then((loaded) => {
      embedder = loaded;
      return loaded;
    })
    .catch((err: unknown) => {
      const msg =
        err instanceof Error && err.message
          ? `Model semantik lokal gagal dimuat (${err.message}). Pastikan koneksi tersedia pada unduhan pertama.`
          : 'Model semantik lokal gagal dimuat di peramban.';
      useSemanticSearchStore.getState().setModelError(msg);
      throw err;
    })
    .finally(() => {
      embedderPromise = null;
      useSemanticSearchStore.getState().setIsModelLoading(false);
    });

  return embedderPromise;
}

export type EmbeddingKind = 'query' | 'passage';

export async function generateEmbedding(text: string, kind: EmbeddingKind): Promise<number[]> {
  const clean = text.trim();
  if (!clean) {
    return [];
  }
  const model = await getEmbedder();
  // Prefix wajib e5 (kartu model intfloat): tanpa prefix, skor query vs
  // dokumen tidak terkalibrasi dan threshold 0,82 tidak berlaku.
  const prefixed = kind === 'query' ? `query: ${clean}` : `passage: ${clean}`;
  const output = await model(prefixed, { pooling: 'mean', normalize: true });
  return Array.from(output.data);
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (!a || !b || a.length !== b.length || a.length === 0) return 0;
  let dotProduct = 0;
  let mA = 0;
  let mB = 0;
  for (let i = 0; i < a.length; i++) {
    const valA = a[i];
    const valB = b[i];
    dotProduct += valA * valB;
    mA += valA * valA;
    mB += valB * valB;
  }
  if (mA === 0 || mB === 0) return 0;
  return dotProduct / (Math.sqrt(mA) * Math.sqrt(mB));
}

export interface SemanticSearchResult {
  id: string;
  similarity: number;
}

export async function searchSemantic(
  query: string,
  items: { id: string; embedding?: number[] }[],
  threshold = SEMANTIC_SIMILARITY_THRESHOLD
): Promise<SemanticSearchResult[]> {
  if (!query.trim()) return [];
  const validItems = items.filter((item) => Array.isArray(item.embedding) && item.embedding.length > 0);
  if (validItems.length === 0) return [];

  const queryEmbedding = await generateEmbedding(query, 'query');
  if (queryEmbedding.length === 0) return [];

  return validItems
    .map((item) => ({
      id: item.id,
      similarity: cosineSimilarity(queryEmbedding, item.embedding!),
    }))
    .filter((res) => res.similarity >= threshold)
    .sort((a, b) => b.similarity - a.similarity);
}
