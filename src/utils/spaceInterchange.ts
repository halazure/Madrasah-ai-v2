import type { Author, Book, BookStatus, Note, ReadingLog } from '../types';

/**
 * Format pertukaran Space "Madrasah dan NotebookLM" <-> Madrasah PWA.
 *
 * Format: `madrasah-space-v1` (JSON). Kunci pencocokan antar sistem adalah
 * judul yang dinormalisasi (+ penulis bila ada), BUKAN id — Space memakai id
 * numerik, Madrasah memakai UUID. Dengan begitu, impor tidak pernah
 * menimpa data Madrasah hanya karena id berbeda; yang sudah ada dilewati,
 * yang baru ditambahkan.
 *
 * Aturan impor (lihat docs/12_drive_cloud_sync.md):
 * - Hanya tambah (add-only). Tidak ada penghapusan, tidak ada penimpaan
 *   catatan/buku/log yang sudah ada di Madrasah.
 * - Catatan Space jenis `pertanyaan` masuk ke Madrasah sebagai catatan
 *   berjudul `[Pertanyaan untuk guru] ...` agar tetap masuk Daftar
 *   Pertanyaan dan dibawa ke guru, bukan diputuskan sendiri.
 * - Status Space `selesai` -> `finished`, `berjalan` -> `reading`,
 *   lainnya -> `wishlist`.
 */

export const SPACE_INTERCHANGE_FORMAT = 'madrasah-space-v1';
export const SPACE_INTERCHANGE_VERSION = 1;

export type SpaceBookStatus = 'berjalan' | 'belum' | 'selesai';
export type SpaceNoteKind = 'catatan' | 'istilah' | 'pertanyaan';
export type SpaceReportStatus = 'sudah' | 'belum';

export interface SpaceInterchangeBook {
  spaceBookId: number;
  title: string;
  author: string;
  totalPages: number;
  currentPage: number;
  status: SpaceBookStatus;
  monthLabel: string;
  phase: number;
  dailyTarget: number;
}

export interface SpaceInterchangeReadingLog {
  id: string;
  spaceBookId: number;
  bookTitle: string;
  date: string;
  pageFrom: number;
  pageTo: number;
  pagesRead: number;
  status: SpaceReportStatus;
}

export interface SpaceInterchangeNote {
  id: string;
  spaceBookId: number | null;
  bookTitle: string | null;
  kind: SpaceNoteKind;
  title: string;
  content: string;
  createdAt: string;
  resolved: boolean;
}

export interface SpaceInterchangeDailyPlan {
  date: string;
  spaceBookId: number;
  pageFrom: number;
  pageTo: number;
  status: 'menunggu' | 'sudah' | 'belum';
}

export interface SpaceInterchange {
  _madrasah_space_interchange: true;
  format: typeof SPACE_INTERCHANGE_FORMAT;
  version: typeof SPACE_INTERCHANGE_VERSION;
  exportedAt: string;
  source: 'space-madrasah-dan-notebooklm' | 'madrasah-pwa';
  books: SpaceInterchangeBook[];
  readingLogs: SpaceInterchangeReadingLog[];
  notes: SpaceInterchangeNote[];
  dailyPlan: SpaceInterchangeDailyPlan[];
}

export function normalizeTitle(title: string): string {
  return title.trim().toLowerCase().replace(/\s+/g, ' ');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireStringArray(value: unknown, label: string): void {
  if (!Array.isArray(value)) throw new Error(`Format pertukaran Space tidak valid: ${label} harus berupa daftar.`);
}

export function validateSpaceInterchange(raw: unknown): SpaceInterchange {
  const parsed: unknown = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (!isRecord(parsed)) {
    throw new Error('Format pertukaran Space tidak dikenali.');
  }
  if (parsed._madrasah_space_interchange !== true || parsed.format !== SPACE_INTERCHANGE_FORMAT) {
    throw new Error('Berkas ini bukan format pertukaran Space Madrasah.');
  }
  if (parsed.version !== SPACE_INTERCHANGE_VERSION) {
    throw new Error('Versi format pertukaran Space tidak didukung aplikasi ini.');
  }
  if (typeof parsed.exportedAt !== 'string' || !Number.isFinite(Date.parse(parsed.exportedAt))) {
    throw new Error('Format pertukaran Space tidak memiliki stempel waktu ekspor yang valid.');
  }
  requireStringArray(parsed.books, 'books');
  requireStringArray(parsed.readingLogs, 'readingLogs');
  requireStringArray(parsed.notes, 'notes');
  requireStringArray(parsed.dailyPlan, 'dailyPlan');
  for (const book of parsed.books as unknown[]) {
    if (!isRecord(book) || typeof book.title !== 'string' || book.title.trim().length === 0) {
      throw new Error('Format pertukaran Space tidak valid: setiap buku wajib memiliki judul.');
    }
  }
  for (const note of parsed.notes as unknown[]) {
    if (!isRecord(note) || typeof note.title !== 'string' || typeof note.content !== 'string') {
      throw new Error('Format pertukaran Space tidak valid: setiap catatan wajib memiliki judul dan isi.');
    }
  }
  return parsed as unknown as SpaceInterchange;
}

export function mapMadrasahBookStatus(status: BookStatus): SpaceBookStatus {
  if (status === 'finished' || status === 'summarized' || status === 'connected' || status === 'applied' || status === 'published') {
    return 'selesai';
  }
  if (status === 'reading') return 'berjalan';
  return 'belum';
}

export function mapSpaceBookStatus(status: SpaceBookStatus): BookStatus {
  if (status === 'selesai') return 'finished';
  if (status === 'berjalan') return 'reading';
  return 'wishlist';
}

export interface MadrasahExportInput {
  books: Book[];
  notes: Note[];
  readingLogs: ReadingLog[];
  authors: Author[];
}

export function buildSpaceInterchangeFromMadrasah(input: MadrasahExportInput): SpaceInterchange {
  const authorById = new Map(input.authors.map((author) => [author.id, author.name]));
  const bookById = new Map(input.books.map((book) => [book.id, book]));
  return {
    _madrasah_space_interchange: true,
    format: SPACE_INTERCHANGE_FORMAT,
    version: SPACE_INTERCHANGE_VERSION,
    exportedAt: new Date().toISOString(),
    source: 'madrasah-pwa',
    books: input.books.map((book, index) => ({
      // Madrasah memakai UUID; Space mencocokkan lewat judul, jadi id
      // numerik di sini hanya urutan ekspor, bukan identitas.
      spaceBookId: index + 1,
      title: book.title,
      author: book.authorId ? authorById.get(book.authorId) ?? '' : '',
      totalPages: book.totalPages ?? 0,
      currentPage: book.totalPages ? Math.round((book.progress / 100) * book.totalPages) : 0,
      status: mapMadrasahBookStatus(book.status),
      monthLabel: '',
      phase: 0,
      dailyTarget: 0,
    })),
    readingLogs: input.readingLogs.map((log) => ({
      id: log.id,
      spaceBookId: 0,
      bookTitle: bookById.get(log.bookId)?.title ?? '',
      date: new Date(log.date).toISOString(),
      pageFrom: log.startPage,
      pageTo: log.endPage,
      pagesRead: log.pagesRead,
      status: 'sudah',
    })),
    notes: input.notes.map((note) => ({
      id: note.id,
      spaceBookId: 0,
      bookTitle: note.sourceId ? bookById.get(note.sourceId)?.title ?? null : null,
      kind: 'catatan',
      title: note.title,
      content: note.content,
      createdAt: new Date(note.createdAt).toISOString(),
      resolved: note.status === 'processed',
    })),
    dailyPlan: [],
  };
}

export interface BookToAdd {
  title: string;
  author: string;
  totalPages: number;
  currentPage: number;
  status: BookStatus;
}

export interface NoteToAdd {
  title: string;
  content: string;
  kind: SpaceNoteKind;
  bookTitle: string | null;
}

export interface ReadingLogToAdd {
  bookTitle: string;
  date: string;
  pageFrom: number;
  pageTo: number;
  pagesRead: number;
}

export interface MergePreview {
  booksToAdd: BookToAdd[];
  notesToAdd: NoteToAdd[];
  readingLogsToAdd: ReadingLogToAdd[];
  skippedBooks: number;
  skippedNotes: number;
  skippedReadingLogs: number;
}

/**
 * Pratinjau gabungan add-only: kembalikan hanya yang belum ada.
 * Pencocokan buku lewat judul+penulis, catatan lewat judul+isi,
 * log baca lewat buku+tanggal+halaman.
 */
export function mergeSpaceInterchangeIntoMadrasahPreview(
  interchange: SpaceInterchange,
  existingBooks: Book[],
  existingNotes: Note[],
  existingLogs: ReadingLog[]
): MergePreview {
  const existingBookTitles = new Set(existingBooks.map((book) => normalizeTitle(book.title)));
  const existingNoteKeys = new Set(
    existingNotes.map((note) => `${normalizeTitle(note.title)}|${note.content.trim()}`)
  );
  const bookTitleById = new Map(existingBooks.map((book) => [book.id, book.title]));
  const existingLogKeys = new Set(
    existingLogs.map(
      (log) => `${normalizeTitle(bookTitleById.get(log.bookId) ?? '')}|${new Date(log.date).toISOString().slice(0, 10)}|${log.startPage}|${log.endPage}`
    )
  );

  const booksToAdd: BookToAdd[] = [];
  let skippedBooks = 0;
  for (const book of interchange.books) {
    if (existingBookTitles.has(normalizeTitle(book.title))) {
      skippedBooks += 1;
      continue;
    }
    booksToAdd.push({
      title: book.title,
      author: book.author,
      totalPages: book.totalPages,
      currentPage: book.currentPage,
      status: mapSpaceBookStatus(book.status),
    });
    existingBookTitles.add(normalizeTitle(book.title));
  }

  const notesToAdd: NoteToAdd[] = [];
  let skippedNotes = 0;
  for (const note of interchange.notes) {
    const key = `${normalizeTitle(note.title)}|${note.content.trim()}`;
    if (existingNoteKeys.has(key)) {
      skippedNotes += 1;
      continue;
    }
    notesToAdd.push({
      title: note.kind === 'pertanyaan' ? `[Pertanyaan untuk guru] ${note.title}` : note.title,
      content: note.content,
      kind: note.kind,
      bookTitle: note.bookTitle,
    });
    existingNoteKeys.add(key);
  }

  const readingLogsToAdd: ReadingLogToAdd[] = [];
  let skippedReadingLogs = 0;
  for (const log of interchange.readingLogs) {
    const key = `${normalizeTitle(log.bookTitle)}|${log.date.slice(0, 10)}|${log.pageFrom}|${log.pageTo}`;
    if (existingLogKeys.has(key)) {
      skippedReadingLogs += 1;
      continue;
    }
    readingLogsToAdd.push({
      bookTitle: log.bookTitle,
      date: log.date,
      pageFrom: log.pageFrom,
      pageTo: log.pageTo,
      pagesRead: log.pagesRead,
    });
    existingLogKeys.add(key);
  }

  return { booksToAdd, notesToAdd, readingLogsToAdd, skippedBooks, skippedNotes, skippedReadingLogs };
}

export const NOTEBOOK_INSTRUCTION =
  'Jawab hanya dari sumber yang diunggah. Sebutkan sumber dan halaman untuk setiap klaim. ' +
  'Gunakan istilah Arab asli dan bedakan matn, syarh, pendapat penulis, dan pendapat yang dinukil. ' +
  'Jangan menambah dalil, nomor hadis, atau rujukan dari luar sumber. Jangan berfatwa. ' +
  'Kalau sumber tidak menyebutkannya, katakan tidak ada di sumber. ' +
  'Kalau dua sumber muktabar bertentangan, tampilkan keduanya dengan nama dan dalilnya, jangan pilih berdasarkan selera.';

export const FIVE_SHIELDS_PROMPTS: string[] = [
  'Tabayyun: "Dari sumber yang diunggah, siapa yang berkata, dari mana, halaman berapa, dalam konteks apa? Tandai klaim yang belum terverifikasi."',
  'Ta\'rif: "Buatkan daftar definisi istilah kunci menurut penulis buku ini, dengan halaman. Mana istilah yang maknanya berbeda dengan pemakaian sehari-hari?"',
  'Muqaranah: "Bandingkan pendapat buku ini dengan buku pembanding di fase yang sama. Tampilkan keduanya dengan nama dan dalil, jangan pilih salah satu."',
  'Qat\'i vs zhanni: "Dari argumen di atas, mana yang qat\'i dan mana yang zhanni menurut sumber itu? Mana yang wajib disampaikan sebagai pendapat, bukan vonis?"',
  'Mantiq: "Periksa ringkasan saya: apakah ada strawman, false dichotomy, cherry-picking dalil, equivocation, atau hasty generalization? Tunjukkan kalimatnya dan perbaikannya."',
];

/**
 * Paket sumber NotebookLM untuk satu fase — dihasilkan dari data Madrasah
 * saat ini. Strukturnya mengikuti paket Fase 1 yang sudah ada
 * (`workspace/goals/madrasah-pwa-audit-fix/files/paket-notebooklm-fase-1.md`):
 * instruksi yang sama, template catatan per buku yang sama, dan 5 prompt
 * perisai yang sama. Berkas paket itu tetap sumber acuannya; fungsi ini
 * hanya mengisi template tersebut dengan buku dan catatan yang sedang
 * berjalan, bukan menduplikasi paket itu sebagai salinan baru.
 */
export function buildNotebookSourcePack(input: {
  phaseName: string;
  books: Book[];
  notes: Note[];
  authors: Author[];
}): string {
  const authorById = new Map(input.authors.map((author) => [author.id, author.name]));
  const lines: string[] = [];
  lines.push(`# Paket NotebookLM — ${input.phaseName}`);
  lines.push('');
  lines.push('Dihasilkan dari Madrasah PWA. Unggah berkas ini sebagai sumber pertama di notebook fase ini, lalu unggah teks/PDF buku yang dimiliki.');
  lines.push('');
  lines.push('## Instruksi notebook — salin persis');
  lines.push('');
  lines.push(NOTEBOOK_INSTRUCTION);
  lines.push('');
  lines.push('## Buku fase ini');
  lines.push('');
  for (const book of input.books) {
    const author = book.authorId ? authorById.get(book.authorId) ?? '' : '';
    lines.push(`- ${book.title}${author ? ` — ${author}` : ''} (${book.totalPages ?? 0} hal, progres ${book.progress}%)`);
  }
  lines.push('');
  lines.push('## Template catatan per buku');
  lines.push('');
  lines.push('# [Judul Buku] — [Penulis]');
  lines.push('');
  lines.push('## 3 pertanyaan awal');
  lines.push('1. ...');
  lines.push('2. ...');
  lines.push('3. ...');
  lines.push('');
  lines.push('## Gagasan utama (dengan kata sendiri)');
  lines.push('...');
  lines.push('');
  lines.push('## Dalil / argumen terkuat');
  lines.push('- ...');
  lines.push('');
  lines.push('## Yang saya ragukan / belum saya pahami');
  lines.push('- ...');
  lines.push('');
  lines.push('## 1 amal nyata');
  lines.push('- ...');
  lines.push('');
  lines.push('## Pertanyaan untuk guru');
  lines.push('- ...');
  lines.push('');
  lines.push('## Catatan yang sudah ada (dari Madrasah)');
  lines.push('');
  if (input.notes.length === 0) {
    lines.push('Belum ada catatan.');
  } else {
    for (const note of input.notes) {
      lines.push(`### ${note.title}`);
      lines.push('');
      lines.push(note.content);
      lines.push('');
    }
  }
  lines.push('## Prompt 5 perisai');
  lines.push('');
  FIVE_SHIELDS_PROMPTS.forEach((prompt, index) => {
    lines.push(`${index + 1}. ${prompt}`);
  });
  lines.push('');
  lines.push('## Garis merah');
  lines.push('');
  lines.push('Jangan berfatwa dari bacaan sendiri. Jangan menghukumi orang lain dari bacaan mandiri. Pertanyaan yang belum terjawab masuk Daftar Pertanyaan untuk guru.');
  return lines.join('\n');
}
