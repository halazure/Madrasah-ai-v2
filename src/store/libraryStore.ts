import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { Book, Author, Category, ReadingLog, SyncMetadata } from '../types';
import { createSyncMetadata, updateSyncMetadata } from './syncUtils';
import { createIndexedDbStorage } from './indexedDbStorage';
import { cleanupAfterBookDelete } from './cascadeCleanup';

interface LibraryState {
  books: Book[];
  authors: Author[];
  categories: Category[];
  readingLogs: ReadingLog[];
  
  // Actions
  addBook: (book: Omit<Book, 'id' | 'createdAt' | keyof SyncMetadata> & { id?: string }) => string;
  updateBook: (id: string, book: Partial<Book>) => void;
  deleteBook: (id: string) => void;
  
  addAuthor: (name: string) => string; // returns new ID
  addCategory: (name: string) => string;

  addReadingLog: (log: Omit<ReadingLog, 'id' | 'createdAt' | keyof SyncMetadata>) => string;
  deleteReadingLog: (id: string) => void;
}

export const useLibraryStore = create<LibraryState>()(
  persist(
    (set, get) => ({
      books: [],
      authors: [],
      categories: [],
      readingLogs: [],
      
      addBook: (bookData) => {
        const id = bookData.id || crypto.randomUUID();
        const newBook: Book = {
          ...bookData,
          id,
          createdAt: Date.now(),
          ...createSyncMetadata(),
        };
        set((state) => ({
          books: [newBook, ...state.books]
        }));
        return id;
      },
      
      updateBook: (id, bookData) => {
        set((state) => ({
          books: state.books.map(b =>
            b.id === id ? { ...b, ...bookData, ...updateSyncMetadata(b) } : b
          )
        }));
      },
      
      deleteBook: (id) => {
        set((state) => ({
          books: state.books.filter(b => b.id !== id),
          // Also clean up reading logs for deleted book
          readingLogs: (state.readingLogs || []).filter(l => l.bookId !== id)
        }));
        cleanupAfterBookDelete(id);
      },

      addAuthor: (name) => {
        const id = crypto.randomUUID();
        set((state) => ({
          authors: [...state.authors, { id, name, createdAt: Date.now(), ...createSyncMetadata() }]
        }));
        return id;
      },

      addCategory: (name) => {
        const id = crypto.randomUUID();
        set((state) => ({
          categories: [...state.categories, { id, name, createdAt: Date.now(), ...createSyncMetadata() }]
        }));
        return id;
      },

      addReadingLog: (logData) => {
        const id = crypto.randomUUID();
        const newLog: ReadingLog = {
          ...logData,
          id,
          createdAt: Date.now(),
          ...createSyncMetadata(),
        };
        set((state) => ({
          readingLogs: [newLog, ...(state.readingLogs || [])]
        }));
        return id;
      },

      deleteReadingLog: (id) => {
        set((state) => ({
          readingLogs: (state.readingLogs || []).filter(l => l.id !== id)
        }));
      },
    }),
    {
      name: 'madrasah-library-storage-v2',
      storage: createJSONStorage(() => createIndexedDbStorage('library_store')),
    }
  )
);
