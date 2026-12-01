import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { Note, Folder, Tag } from '../types';
import { createSyncMetadata, updateSyncMetadata } from './syncUtils';
import { SyncMetadata } from '../types';
import { generateEmbedding, EMBEDDING_MODEL_ID } from '../lib/semanticSearch';
import { createIndexedDbStorage } from './indexedDbStorage';
import { resolveNoteTagIds } from '../utils/storeIntegrity';
import { cleanupAfterNoteDelete } from './cascadeCleanup';

interface NotesState {
  notes: Note[];
  folders: Folder[];
  tags: Tag[];
  
  addNote: (note: Omit<Note, 'id' | 'createdAt' | keyof SyncMetadata> & { id?: string }) => string;
  // W-2: mengembalikan promise penulisan persist. Middleware `persist`
  // Zustand (v5) mengembalikan promise `storage.setItem` dari `set` yang
  // dibungkusnya; `Promise.resolve` mengadopsi promise itu bila ada
  // (dan langsung resolve bila storage sinkron). Pemanggil yang
  // meng-await promise ini dijamin tulisannya sudah commit ke IndexedDB
  // sebelum melanjutkan — "Tersimpan" tidak boleh tampil sebelum itu.
  updateNote: (id: string, note: Partial<Note>) => Promise<void>;
  deleteNote: (id: string) => Promise<void>;

  addFolder: (name: string, parentId?: string | null) => string;
  updateFolder: (id: string, name: string) => void;
  deleteFolder: (id: string) => void;

  addTag: (name: string) => string;
  deleteTag: (id: string) => void;
  indexNote: (id: string) => Promise<boolean>;
}

export const useNotesStore = create<NotesState>()(
  persist(
    (set, get) => ({
      notes: [],
      folders: [],
      tags: [],
      
      addNote: (noteData) => {
        const id = noteData.id || crypto.randomUUID();
        const normalizedTags = resolveNoteTagIds(
          noteData.tags,
          get().tags,
          (name) => get().addTag(name)
        );
        const newNote: Note = {
          type: 'fleeting',
          status: 'unprocessed',
          ...noteData,
          tags: normalizedTags,
          id,
          createdAt: Date.now(),
          ...createSyncMetadata(),
        };
        set((state) => ({
          notes: [newNote, ...state.notes]
        }));
        return id;
      },
      
      updateNote: (id, noteData) => {
        const normalizedTags =
          noteData.tags !== undefined
            ? resolveNoteTagIds(noteData.tags, get().tags, (name) => get().addTag(name))
            : undefined;
        // W-2: kembalikan promise tulis persist (lihat catatan di interface)
        // agar penyimpan dapat menunggu commit sebelum menampilkan "Tersimpan".
        // `set` yang dibungkus persist mengembalikan promise `setItem`
        // storage (tipenya `unknown` di sini); Promise.resolve mengadopsinya.
        const write = set((state) => ({
          notes: state.notes.map(n =>
            n.id === id
              ? {
                  ...n,
                  ...noteData,
                  ...(normalizedTags !== undefined ? { tags: normalizedTags } : {}),
                  ...updateSyncMetadata(n),
                }
              : n
          )
        })) as unknown as Promise<void> | void;
        return Promise.resolve(write);
      },
      
      deleteNote: (id) => {
        // W-2: hapus juga harus menunggu commit — reload segera setelah
        // hapus tidak boleh menghidupkan kembali catatan dari snapshot lama.
        const write = set((state) => ({
          notes: state.notes.filter(n => n.id !== id)
        })) as unknown as Promise<void> | void;
        const persisted = Promise.resolve(write);
        cleanupAfterNoteDelete(id);
        return persisted;
      },

      addFolder: (name, parentId = null) => {
        const id = crypto.randomUUID();
        set((state) => ({
          folders: [
            ...state.folders,
            { id, name, parentId, createdAt: Date.now(), ...createSyncMetadata() }
          ]
        }));
        return id;
      },

      updateFolder: (id, name) => set((state) => ({
        folders: state.folders.map(f =>
          f.id === id ? { ...f, name, ...updateSyncMetadata(f) } : f
        )
      })),

      deleteFolder: (id) => set((state) => ({
        folders: state.folders.filter(f => f.id !== id),
        notes: state.notes.map(n => n.folderId === id ? { ...n, folderId: null, ...updateSyncMetadata(n) } : n)
      })),

      addTag: (name) => {
        const state = get();
        const existing = state.tags.find(t => t.name.toLowerCase() === name.toLowerCase());
        if (existing) return existing.id;
        
        const id = crypto.randomUUID();
        set((state) => ({
          tags: [...state.tags, { id, name, ...createSyncMetadata() }]
        }));
        return id;
      },

      deleteTag: (id) => set((state) => ({
        tags: state.tags.filter(t => t.id !== id),
        notes: state.notes.map(n => ({
          ...n,
          tags: n.tags.filter(tagId => tagId !== id)
        }))
      })),

      indexNote: async (id) => {
        const state = get();
        const note = state.notes.find(n => n.id === id);
        if (!note) return false;

        const textToEmbed = `${note.title} ${note.content} ${note.rawQuote || ''}`.trim();
        if (!textToEmbed) return false;

        try {
          const embedding = await generateEmbedding(textToEmbed, 'passage');
          if (!Array.isArray(embedding) || embedding.length === 0) return false;

          set((state) => ({
            notes: state.notes.map(n =>
              n.id === id ? { ...n, embedding, embeddingModel: EMBEDDING_MODEL_ID } : n
            )
          }));
          return true;
        } catch (error) {
          console.error('Failed to index note:', error);
          return false;
        }
      },

    }),
    {
      name: 'madrasah-notes-storage-v2',
      storage: createJSONStorage(() => createIndexedDbStorage('notes_store')),
    }
  )
);

