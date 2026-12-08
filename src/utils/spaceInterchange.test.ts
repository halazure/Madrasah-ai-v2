import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FIVE_SHIELDS_PROMPTS,
  NOTEBOOK_INSTRUCTION,
  buildNotebookSourcePack,
  buildSpaceInterchangeFromMadrasah,
  mergeSpaceInterchangeIntoMadrasahPreview,
  normalizeTitle,
  validateSpaceInterchange,
  type SpaceInterchange,
} from './spaceInterchange';
import type { Author, Book, Note, ReadingLog } from '../types';

function makeBook(overrides: Partial<Book> = {}): Book {
  return {
    id: 'book-1',
    title: 'How to Master Your Habits',
    authorId: 'author-1',
    categoryId: null,
    status: 'reading',
    progress: 50,
    totalPages: 171,
    createdAt: 1765240000000,
    revision: 1,
    updatedAt: 1765240000000,
    syncStatus: 'local_only',
    ...overrides,
  };
}

function makeNote(overrides: Partial<Note> = {}): Note {
  return {
    id: 'note-1',
    title: 'Gagasan utama',
    content: 'Kebiasaan kecil yang konsisten.',
    type: 'literature',
    status: 'unprocessed',
    sourceId: 'book-1',
    folderId: null,
    tags: [],
    createdAt: 1765240000000,
    revision: 1,
    updatedAt: 1765240000000,
    syncStatus: 'local_only',
    ...overrides,
  };
}

function makeAuthor(): Author {
  return { id: 'author-1', name: 'Felix Y. Siauw', createdAt: 1765240000000, revision: 1, updatedAt: 1765240000000, syncStatus: 'local_only' };
}

function makeSpaceInterchange(): SpaceInterchange {
  return {
    _madrasah_space_interchange: true,
    format: 'madrasah-space-v1',
    version: 1,
    exportedAt: '2026-12-09T06:05:00.000Z',
    source: 'space-madrasah-dan-notebooklm',
    books: [
      { spaceBookId: 1, title: 'How to Master Your Habits', author: 'Felix Y. Siauw', totalPages: 171, currentPage: 10, status: 'berjalan', monthLabel: 'Des 2026', phase: 1, dailyTarget: 10 },
      { spaceBookId: 2, title: 'Taqrirat Bad\'il Amali', author: 'KH. Maimoen Zubair', totalPages: 40, currentPage: 0, status: 'belum', monthLabel: 'Des 2026', phase: 1, dailyTarget: 8 },
    ],
    readingLogs: [
      { id: 'log-1', spaceBookId: 1, bookTitle: 'How to Master Your Habits', date: '2026-12-10T00:00:00.000Z', pageFrom: 1, pageTo: 10, pagesRead: 10, status: 'sudah' },
    ],
    notes: [
      { id: 'n-1', spaceBookId: 1, bookTitle: 'How to Master Your Habits', kind: 'catatan', title: 'Gagasan utama', content: 'Kebiasaan kecil yang konsisten.', createdAt: '2026-12-10T00:00:00.000Z', resolved: false },
      { id: 'n-2', spaceBookId: 1, bookTitle: 'How to Master Your Habits', kind: 'pertanyaan', title: 'Apakah kebiasaan ini wajib?', content: 'Tanyakan ke guru.', createdAt: '2026-12-10T00:00:00.000Z', resolved: false },
    ],
    dailyPlan: [
      { date: '2026-12-10', spaceBookId: 1, pageFrom: 1, pageTo: 10, status: 'menunggu' },
    ],
  };
}

test('normalizeTitle matches books across systems despite case and spacing', () => {
  assert.equal(normalizeTitle('  How to Master   Your Habits '), 'how to master your habits');
});

test('validateSpaceInterchange accepts v1 and rejects other formats', () => {
  const parsed = validateSpaceInterchange(JSON.stringify(makeSpaceInterchange()));
  assert.equal(parsed.format, 'madrasah-space-v1');
  assert.equal(parsed.books.length, 2);
  assert.throws(() => validateSpaceInterchange(JSON.stringify({ format: 'other', version: 1 })), /bukan format pertukaran Space/);
  assert.throws(() => validateSpaceInterchange('not json'), /not valid JSON/);
});

test('Madrasah export maps book progress to current page and reading status', () => {
  const interchange = buildSpaceInterchangeFromMadrasah({
    books: [makeBook()],
    notes: [makeNote()],
    readingLogs: [],
    authors: [makeAuthor()],
  });
  assert.equal(interchange.source, 'madrasah-pwa');
  assert.equal(interchange.books[0].author, 'Felix Y. Siauw');
  assert.equal(interchange.books[0].currentPage, 86);
  assert.equal(interchange.books[0].status, 'berjalan');
  assert.equal(interchange.notes[0].kind, 'catatan');
});

test('merge is add-only: existing books/notes/logs are skipped, new ones are added', () => {
  const existingBook = makeBook();
  const existingNote = makeNote();
  const existingLogs: ReadingLog[] = [];
  const preview = mergeSpaceInterchangeIntoMadrasahPreview(
    makeSpaceInterchange(),
    [existingBook],
    [existingNote],
    existingLogs
  );
  // Book 1 and note 1 already exist (same title/content) -> skipped.
  assert.equal(preview.booksToAdd.length, 1);
  assert.equal(preview.booksToAdd[0].title, "Taqrirat Bad'il Amali");
  assert.equal(preview.booksToAdd[0].status, 'wishlist');
  assert.equal(preview.skippedBooks, 1);
  assert.equal(preview.notesToAdd.length, 1);
  assert.equal(preview.notesToAdd[0].kind, 'pertanyaan');
  assert.ok(preview.notesToAdd[0].title.startsWith('[Pertanyaan untuk guru]'));
  assert.equal(preview.skippedNotes, 1);
  assert.equal(preview.readingLogsToAdd.length, 1);
  assert.equal(preview.readingLogsToAdd[0].pagesRead, 10);
});

test('NotebookLM pack reuses the Fase 1 instruction, template, and five shields', () => {
  const pack = buildNotebookSourcePack({
    phaseName: 'Fase 1 — Pondasi',
    books: [makeBook()],
    notes: [makeNote()],
    authors: [makeAuthor()],
  });
  assert.ok(pack.includes(NOTEBOOK_INSTRUCTION));
  assert.ok(pack.includes('Template catatan per buku'));
  assert.ok(pack.includes('How to Master Your Habits'));
  assert.ok(pack.includes('Kebiasaan kecil yang konsisten.'));
  assert.equal(FIVE_SHIELDS_PROMPTS.length, 5);
  for (const prompt of FIVE_SHIELDS_PROMPTS) {
    assert.ok(pack.includes(prompt), `pack must include shield prompt: ${prompt.slice(0, 20)}`);
  }
  assert.ok(pack.includes('Jangan berfatwa dari bacaan sendiri.'));
});
