import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { Draft } from '../types';
import { createSyncMetadata, updateSyncMetadata } from './syncUtils';
import { SyncMetadata } from '../types';
import { generateEmbedding, EMBEDDING_MODEL_ID } from '../lib/semanticSearch';
import { createIndexedDbStorage } from './indexedDbStorage';
import { cleanupAfterDraftDelete } from './cascadeCleanup';

interface WritingState {
  drafts: Draft[];
  
  addDraft: (draft: Omit<Draft, 'id' | 'createdAt' | 'status' | keyof SyncMetadata> & { id?: string; status?: Draft['status'] }) => string;
  // W-2: sama seperti updateNote/deleteNote di notesStore — mengembalikan
  // promise penulisan persist agar penyimpan menunggu commit IndexedDB
  // sebelum menampilkan "Tersimpan".
  updateDraft: (id: string, draft: Partial<Draft>) => Promise<void>;
  deleteDraft: (id: string) => Promise<void>;
  indexDraft: (id: string) => Promise<boolean>;
}

export const useWritingStore = create<WritingState>()(
  persist(
    (set, get) => ({
      drafts: [],
      
      addDraft: (draftData) => {
        const id = draftData.id || crypto.randomUUID();
        const newDraft: Draft = {
          title: draftData.title,
          content: draftData.content,
          icon: draftData.icon,
          tags: draftData.tags,
          embedding: draftData.embedding,
          id,
          status: draftData.status || 'idea',
          createdAt: Date.now(),
          ...createSyncMetadata(),
        };
        set((state) => ({
          drafts: [newDraft, ...state.drafts]
        }));
        return id;
      },
      
      updateDraft: (id, draftData) => {
        // W-2: kembalikan promise tulis persist (lihat catatan di interface).
        const write = set((state) => ({
          drafts: state.drafts.map(d =>
            d.id === id ? { ...d, ...draftData, ...updateSyncMetadata(d) } : d
          )
        })) as unknown as Promise<void> | void;
        return Promise.resolve(write);
      },
      
      deleteDraft: (id) => {
        // W-2: hapus juga harus menunggu commit sebelum pindah halaman.
        const write = set((state) => ({
          drafts: state.drafts.filter(d => d.id !== id)
        })) as unknown as Promise<void> | void;
        const persisted = Promise.resolve(write);
        cleanupAfterDraftDelete(id);
        return persisted;
      },

      indexDraft: async (id) => {
        const state = get();
        const draft = state.drafts.find(d => d.id === id);
        if (!draft) return false;

        const textToEmbed = `${draft.title} ${draft.content}`.trim();
        if (!textToEmbed) return false;

        try {
          const embedding = await generateEmbedding(textToEmbed, 'passage');
          if (!Array.isArray(embedding) || embedding.length === 0) return false;

          set((state) => ({
            drafts: state.drafts.map(d =>
              d.id === id ? { ...d, embedding, embeddingModel: EMBEDDING_MODEL_ID } : d
            )
          }));
          return true;
        } catch (error) {
          console.error('Failed to index draft:', error);
          return false;
        }
      },
    }),
    {
      name: 'madrasah-writing-storage-v2',
      storage: createJSONStorage(() => createIndexedDbStorage('writing_store')),
    }
  )
);

