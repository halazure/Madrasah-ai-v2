import test from "node:test";
import assert from "node:assert/strict";
import { createJSONStorage, type StateStorage } from "zustand/middleware";
import { useNotesStore } from "../store/notesStore";
import { useWritingStore } from "../store/writingStore";

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

interface MockBackend {
  storage: StateStorage<Promise<void>>;
  read: () => string | null;
}

/**
 * Mock persist dengan flush yang tertunda — memodelkan penulisan IndexedDB
 * yang asinkron. Tanpa await pada promise simpan, pembacaan segera setelah
 * simpan masih melihat snapshot lama.
 */
function createMockStorage(setItemDelayMs: number): MockBackend {
  let value: string | null = null;
  return {
    storage: {
      getItem: async () => value,
      setItem: async (_name: string, next: string) => {
        await sleep(setItemDelayMs);
        value = next;
      },
      removeItem: async () => {
        value = null;
      },
    },
    read: () => value,
  };
}

interface StoredNotesSnapshot {
  state: {
    notes: Array<{ id: string; title: string; content: string; rawQuote?: string }>;
  };
}

interface StoredDraftsSnapshot {
  state: {
    drafts: Array<{ id: string; title: string; content: string }>;
  };
}

function readNotesSnapshot(raw: string | null): StoredNotesSnapshot {
  assert.ok(raw, "expected a persisted snapshot in the mock storage");
  return JSON.parse(raw) as StoredNotesSnapshot;
}

function readDraftsSnapshot(raw: string | null): StoredDraftsSnapshot {
  assert.ok(raw, "expected a persisted snapshot in the mock storage");
  return JSON.parse(raw) as StoredDraftsSnapshot;
}

function installNotesMock(delayMs: number): { backend: MockBackend; restore: () => void } {
  const backend = createMockStorage(delayMs);
  const prev = useNotesStore.persist.getOptions().storage;
  useNotesStore.persist.setOptions({
    storage: createJSONStorage<ReturnType<typeof useNotesStore.getState>>(
      () => backend.storage
    ),
  });
  return {
    backend,
    restore: () => {
      if (prev) useNotesStore.persist.setOptions({ storage: prev });
    },
  };
}

function installWritingMock(delayMs: number): { backend: MockBackend; restore: () => void } {
  const backend = createMockStorage(delayMs);
  const prev = useWritingStore.persist.getOptions().storage;
  useWritingStore.persist.setOptions({
    storage: createJSONStorage<ReturnType<typeof useWritingStore.getState>>(
      () => backend.storage
    ),
  });
  return {
    backend,
    restore: () => {
      if (prev) useWritingStore.persist.setOptions({ storage: prev });
    },
  };
}

test("W-2: updateNote resolves only after the save is durable — fast type then immediate save", async () => {
  // Regresi D3: ketik cepat lalu klik Simpan segera, tanpa jeda buatan.
  // Nilai yang tersimpan harus sama dengan nilai yang diketik.
  const { backend, restore } = installNotesMock(25);
  try {
    useNotesStore.setState({ notes: [], folders: [], tags: [] });
    const id = useNotesStore.getState().addNote({
      title: "Zettel Test",
      content: "Refleksi awal.",
      type: "fleeting",
      status: "unprocessed",
      folderId: null,
      tags: [],
    });
    await sleep(60);

    await useNotesStore.getState().updateNote(id, {
      title: "Zettel Test Cepat 2",
      rawQuote: "Klorofil menyerap cahaya matahari dan mengubahnya menjadi energi kimia.",
      content: "Refleksi awal. KALIMAT-CEPAT-2",
    });

    // Segera setelah promise simpan resolve (tanpa sleep tambahan),
    // snapshot yang tersimpan harus sudah memuat ketikan terakhir.
    const saved = readNotesSnapshot(backend.read()).state.notes.find((n) => n.id === id);
    assert.ok(saved, "expected the note in the persisted snapshot");
    assert.equal(saved.title, "Zettel Test Cepat 2");
    assert.equal(
      saved.rawQuote,
      "Klorofil menyerap cahaya matahari dan mengubahnya menjadi energi kimia."
    );
    assert.equal(saved.content, "Refleksi awal. KALIMAT-CEPAT-2");
  } finally {
    restore();
  }
});

test("W-2: deleteNote resolves only after the delete is durable — immediate reload must not resurrect", async () => {
  // Keluarga race yang sama: hapus lalu reload segera sempat
  // menghidupkan kembali catatan dari snapshot lama.
  const { backend, restore } = installNotesMock(25);
  try {
    useNotesStore.setState({ notes: [], folders: [], tags: [] });
    const id = useNotesStore.getState().addNote({
      title: "L2 Orphan Tag",
      content: "Akan dihapus.",
      type: "fleeting",
      status: "unprocessed",
      folderId: null,
      tags: [],
    });
    await sleep(60);

    await useNotesStore.getState().deleteNote(id);

    const notes = readNotesSnapshot(backend.read()).state.notes;
    assert.equal(
      notes.some((n) => n.id === id),
      false
    );
  } finally {
    restore();
  }
});

test("W-2: updateDraft resolves only after the draft save is durable", async () => {
  // Pola simpan yang sama pada editor tulisan (WritingDetailPage).
  const { backend, restore } = installWritingMock(25);
  try {
    useWritingStore.setState({ drafts: [] });
    const id = useWritingStore.getState().addDraft({
      title: "Esai Fotosintesis",
      content: "Draf awal.",
    });
    await sleep(60);

    await useWritingStore.getState().updateDraft(id, {
      title: "Esai Fotosintesis Cepat",
      content: "Draf awal. Paragraf tambahan yang diketik cepat.",
    });

    const saved = readDraftsSnapshot(backend.read()).state.drafts.find((d) => d.id === id);
    assert.ok(saved, "expected the draft in the persisted snapshot");
    assert.equal(saved.title, "Esai Fotosintesis Cepat");
    assert.equal(saved.content, "Draf awal. Paragraf tambahan yang diketik cepat.");
  } finally {
    restore();
  }
});
