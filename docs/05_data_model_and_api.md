# 📊 05. Model Data dan Integrasi API Backend

Seluruh struktur data di dalam **Madrasah — Personal Knowledge Operating System** diketik secara ketat menggunakan TypeScript di sisi klien (`src/types/index.ts`) dan dipersistensikan ke dalam 8 *object store* IndexedDB (`madrasah_db`), sementara pemrosesan kecerdasan buatan serta resolusi metadata eksternal ditangani melalui rute Express di `server/app.ts`.

---

## 5.1 Spesifikasi Model Data (TypeScript Schemas)

Setiap entitas data mengadopsi metadata revisi lokal (`SyncMetadata`) untuk pelacakan pembaruan yang rapi di IndexedDB:

```typescript
export type UUID = string;
export type SyncStatus = 'local_only' | 'saved';

export interface SyncMetadata {
  revision: number;
  updatedAt: number;
  syncStatus: SyncStatus;
}
```

### 1. Entitas Literatur (Pustaka)
```typescript
export interface Author extends SyncMetadata {
  id: UUID;
  name: string;
  createdAt: number;
}

export interface Category extends SyncMetadata {
  id: UUID;
  name: string;
  createdAt: number;
}

export type BookStatus = 'wishlist' | 'owned' | 'reading' | 'finished' | 'summarized' | 'connected' | 'applied' | 'published';
export type MaterialType = 'book' | 'kitab' | 'article' | 'module';

export interface Book extends SyncMetadata {
  id: UUID;
  title: string;
  authorId: UUID | null;
  categoryId: UUID | null;
  materialType?: MaterialType;
  isbn?: string;
  sourceUrl?: string;
  status: BookStatus;
  progress: number;
  totalPages?: number;
  coverImage?: string;
  isEstimatedPages?: boolean;
  createdAt: number;
}

export interface ReadingLog extends SyncMetadata {
  id: UUID;
  bookId: UUID;
  date: number; // timestamp
  pagesRead: number;
  startPage: number;
  endPage: number;
  notes?: string;
  createdAt: number;
}

export type EditionLanguagePreference = 'all' | 'id' | 'original';

export type BookCatalogSource =
  | 'Open Library'
  | 'Digital Archive'
  | 'Google Books'
  | 'Crossref'
  | 'OpenAlex'
  | 'Wikidata'
  | 'Web Search (AI)';

export interface GroundingSourceLink {
  title?: string;
  uri: string;
}

export interface BookCandidate {
  id: string;
  title: string;
  author?: string;
  isbn?: string;
  totalPages: number;
  coverUrl: string;
  publisher?: string;
  publishedYear?: string;
  language?: string;
  source: BookCatalogSource;
  sourceUrl?: string;
  suggestedMaterialType?: MaterialType;
  groundingSources?: GroundingSourceLink[];
  isEstimated: boolean;
  matchScore?: number;
}

export interface BookInfoResponse {
  totalPages: number;
  coverUrl: string;
  isEstimated: boolean;
  author?: string;
  isbn?: string;
  title?: string;
  candidates?: BookCandidate[];
}

export interface UrlMetadataResponse {
  title: string;
  authorName?: string;
  publishedYear?: string;
  sourceUrl: string;
  coverUrl?: string;
  totalPages?: number;
  suggestedMaterialType: MaterialType;
}
```

### 2. Entitas Zettelkasten & Konsep (Otak Kedua)
```typescript
export type NoteType = 'fleeting' | 'literature' | 'permanent' | 'knowledge' | 'project' | 'writing' | 'personal' | 'research';
export type NoteStatus = 'unprocessed' | 'processed';
export type EpistemicDomain = 'umum' | 'akidah' | 'fiqih' | 'tasawuf' | 'sejarah';
export type ConceptEvolutionStatus = 'emerging' | 'defined' | 'mastered';

export interface SourceFragment extends SyncMetadata {
  id: UUID;
  sourceId: UUID | null;
  quote: string;
  location: string;
  context?: string;
  reliabilityScore: number;
  createdAt: number;
}

export interface Concept extends SyncMetadata {
  id: UUID;
  name: string;
  definition: string;
  aliases: string[];
  evolutionStatus: ConceptEvolutionStatus;
  epistemicDomain?: EpistemicDomain;
  createdAt: number;
}

export interface Note extends SyncMetadata {
  id: UUID;
  title: string;
  content: string;
  rawQuote?: string;
  referenceCitation?: string;
  type: NoteType;
  status: NoteStatus;
  sourceId?: UUID | null;
  folderId: UUID | null;
  tags: UUID[];
  embedding?: number[];
  icon?: string;
  epistemicDomain?: EpistemicDomain;
  createdAt: number;
}

export interface Folder extends SyncMetadata {
  id: UUID;
  name: string;
  parentId: UUID | null;
  createdAt: number;
}

export interface Tag extends SyncMetadata {
  id: UUID;
  name: string;
}
```

### 3. Entitas Kurikulum & Studi Mandiri
```typescript
export interface LearningPath extends SyncMetadata {
  id: UUID;
  title: string;
  description: string;
  createdAt: number;
}

export interface Phase extends SyncMetadata {
  id: UUID;
  pathId: UUID;
  title: string;
  order: number;
}

export type CompetencyStatus = 'not-started' | 'in-progress' | 'done';

export interface Competency extends SyncMetadata {
  id: UUID;
  phaseId: UUID;
  title: string;
  status: CompetencyStatus;
  order: number;
  bookIds: UUID[];
  outputIds: UUID[];
  assessmentStatus?: 'pending' | 'passed' | 'failed';
}
```

### 4. Entitas Proyek & Studio Menulis
```typescript
export type TaskStatus = 'todo' | 'in-progress' | 'done';
export type ProjectStatus = 'planned' | 'active' | 'review' | 'completed' | 'archived';

export interface Project extends SyncMetadata {
  id: UUID;
  title: string;
  description: string;
  status: ProjectStatus;
  dueDate?: number;
  createdAt: number;
}

export interface Task extends SyncMetadata {
  id: UUID;
  projectId: UUID | null;
  title: string;
  status: TaskStatus;
  priority?: 'normal' | 'high';
  dueDate?: number;
  order: number;
  createdAt: number;
}

export type WritingStatus = 'idea' | 'outline' | 'draft' | 'editing' | 'review' | 'published';

export interface Draft extends SyncMetadata {
  id: UUID;
  title: string;
  content: string;
  status: WritingStatus;
  embedding?: number[];
  icon?: string;
  tags?: string[];
  createdAt: number;
}
```

### 5. Entitas Graf Pengetahuan (Nodes, Edges & Relations)
```typescript
export type NodeType = 'note' | 'book' | 'author' | 'concept' | 'writing' | 'project' | 'source_fragment';

export interface Node {
  id: UUID;
  label: string;
  type: NodeType;
}

export type RelationType = 'supports' | 'contradicts' | 'expands_on' | 'defines' | 'is_a' | 'part_of' | 'references' | 'applies';
export type RelationCreator = 'user' | 'ai_agent';

export interface Edge {
  id: UUID;
  source: UUID;
  target: UUID;
  label?: string;
  verifiedBySystem?: boolean;
  confidenceScore?: number;
  createdBy?: RelationCreator;
  verifiedAt?: number;
}

export interface Relation extends SyncMetadata {
  id: UUID;
  sourceNodeId: UUID;
  targetNodeId: UUID;
  relationType: RelationType;
  confidenceScore: number;
  createdBy: RelationCreator;
  explanation?: string;
  verifiedBySystem: boolean;
  verifiedAt?: number;
  createdAt: number;
}
```

*Catatan Kaidah Ta'dib: Relasi buatan `ai_agent` di `src/utils/autoLinker.ts` dan `src/hooks/useKnowledgeGraph.ts` selalu menggunakan `confidenceScore` aktual dan `verifiedBySystem: false` sampai pengguna menekan konfirmasi eksplisit pada `ProvenanceBadge` (yang menyimpan `verifiedAt`).*

### 6. Entitas Spaced Repetition (Review)
```typescript
export interface Deck extends SyncMetadata {
  id: UUID;
  name: string;
  description: string;
  noteId?: UUID | null;
  conceptId?: UUID | null;
  createdAt: number;
}

export interface Flashcard extends SyncMetadata {
  id: UUID;
  front: string;
  back: string;
  deckId: UUID | null;
  noteId?: UUID | null;
  conceptId?: UUID | null;
  interval: number;
  repetition: number;
  efactor: number;
  dueDate: number;
  createdAt: number;
}
```

---

## 5.1a Format Pertukaran Space & Amplop Drive

Selain backup terpadu v2, Madrasah memakai dua format JSON tambahan
(didefinisikan di `src/utils/spaceInterchange.ts` dan
`src/utils/driveSync.ts`, spesifikasi lengkap di
`docs/12_drive_cloud_sync.md`):

- **Amplop Drive** `madrasah-drive-sync-v1` v1 — membungkus backup v2
  beserta stempel waktu dan device ID; dipakai untuk sinkronisasi cloud
  Google Drive. Keputusan upload/download/konflik ada di
  `decideSyncAction`.
- **Pertukaran Space** `madrasah-space-v1` v1 — buku, log baca, catatan,
  dan rencana harian antara Space "Madrasah dan NotebookLM" dan Madrasah
  PWA. Kunci pencocokan adalah judul yang dinormalisasi; impor bersifat
  add-only (hanya tambah, tidak pernah menimpa).

## 5.2 Antarmuka API Backend (Express Router)

Aplikasi Express (`server/app.ts`, dibungkus oleh `server.ts` untuk dev/Node.js dan `api/index.ts` untuk Vercel) mengekspos **12 endpoint** aktif di bawah prefiks `/api`:

| Endpoint | Metode | Parameter Payload (JSON) | Deskripsi Respons (JSON) | Peran Sistem & Model |
| :--- | :--- | :--- | :--- | :--- |
| `/api/health` | `GET` | — | `{ status: 'ok', service: 'madrasah-api', timestamp, environment }` | Pemeriksaan status operasional server lokal maupun *serverless* Vercel. |
| `/api/ai/zettelkasten` | `POST` | `{ prompt, notes, concepts, fragments, relations }` | `{ result: string }` | Analisis korpus pengetahuan, penelusuran *provenance*, dan sintesis Markdown (`gemini-4-hydrogen`). |
| `/api/ai/suggest-tags` | `POST` | `{ content, notes, concepts }` | `{ tags, icon, connections }` | Rekomendasi tag, nama ikon Lucide, dan tautan catatan relevan (`gemini-3.1-flash-lite`). |
| `/api/ai/generate-flashcards` | `POST` | `{ content }` | `{ flashcards: [{ front, back }] }` | Ekstraksi 5–7 kartu tanya-jawab atomik berprinsip MIP (`gemini-4-hydrogen`). |
| `/api/ai/grade-flashcard` | `POST` | `{ question, correctAnswer, userAnswer }` | `{ isCorrect, quality, feedback }` | Penilaian keselarasan konsep jawaban tertulis/lisan ke skala SuperMemo-2 0–5 (`gemini-3.1-flash-lite`). |
| `/api/ai/generate-syllabus` | `POST` | `{ topic }` | `{ title, description, phases: [...] }` | Penyusunan kurikulum 3 fase beserta daftar kompetensi terstruktur (`gemini-4-hydrogen`). |
| `/api/ai/summarize-literature` | `POST` | `{ content }` | `{ mainProblem, methodology, conclusion }` | Ringkasan literatur tiga pilar: masalah utama, metodologi, dan kesimpulan (`gemini-3.1-flash-lite`). |
| `/api/ai/transcribe-audio` | `POST` | `{ audioBase64, mimeType, language? }` | `{ transcript, language }` | Fallback Voice-to-Text berbasis `MediaRecorder` dengan validasi MIME dan batas 10 MB (generateContent multimodal, tier lite). |
| `/api/ai/book-info` | `POST` | `{ title?, author?, isbn?, languagePref?, forceRefresh? }` | `BookInfoResponse` (`candidates`, `totalPages`, `coverUrl`, `isEstimated`, ...) | Kaskade paralel **Open Library**, **Digital Archive**, **Crossref**, **OpenAlex**, **Wikidata**, dan Google Books server opsional (`GOOGLE_BOOKS_API_KEY`) + validasi `HEAD` sampul (0 token AI). |
| `/api/ai/book-info-web` | `POST` | `{ title?, author?, isbn?, languagePref? }` | `{ candidates, groundingSources }` | Cadangan *opt-in* pencarian web memakai `@google/genai` Search Grounding (`gemini-3.1-flash-lite` -> `gemini-4-hydrogen`) beserta tautan sumber rujukan. |
| `/api/ai/url-metadata` | `POST` | `{ urlOrDoi }` | `UrlMetadataResponse` | Ekstraktor metadata aman anti-SSRF (resolusi DOI Crossref & meta tag HTML halaman artikel/modul). |
| `/api/publishing/webhook` | `POST` | `{ targetUrl, secret?, payload }` | `{ success, status, statusText, response }` | Proxy penerbitan eksternal (*timeout* 15 detik, validasi `http/https`, header `Authorization: Bearer` & `X-Webhook-Secret` bila *secret* diisi). |

---

## 5.3 Keamanan, Kontrol Trafik, dan Optimasi

Server Express di Madrasah dilengkapi lima lapisan proteksi internal:

### 1. Mesin AI Tunggal Google Gemini (Hybrid Hemat Token)
Server berkomunikasi langsung dengan **Google Gemini API** melalui SDK resmi `@google/genai` (`User-Agent: 'aistudio-build'`) dengan perutean 3 lapis model:
1. **Jalur Ringan & Kuantitas Tinggi — `gemini-3.1-flash-lite` (`ThinkingLevel.MINIMAL`)**:
   - Tanpa konsumsi *thinking tokens*, latensi terendah, kapasitas kuota harian maksimal.
   - Dipakai untuk `/api/ai/suggest-tags`, `/api/ai/grade-flashcard`, `/api/ai/summarize-literature`, pencarian web `/api/ai/book-info-web`, dan model failover cepat.
2. **Jalur Sintesis & Struktur Kompleks — `gemini-4-hydrogen` (`ThinkingLevel.LOW`)**:
   - Penalaran terukur dengan anggaran *thinking* minimum agar skema JSON dan sintesis lintas-catatan tetap tajam.
   - Dipakai untuk `/api/ai/zettelkasten`, `/api/ai/generate-flashcards`, dan `/api/ai/generate-syllabus`.
3. **Jalur Transkripsi Suara — generateContent multimodal (tier lite)**:
   - Memakai router hybrid yang sama dengan endpoint AI lain (`executeAIRequest`: failover lite → synthesis, retry backoff, error bertipe 503/429/504).
   - Dikhususkan untuk `/api/ai/transcribe-audio` (`id-ID`, `en-US`, `ar-SA`) dengan batas payload audio 10 MB dan validasi daftar MIME (`audio/webm`, `audio/mp4`, `audio/ogg`, `audio/wav`).
   - Catatan: model khusus `gemini-3.5-transcribe` HANYA tersedia lewat Interactions API; pemanggilan lewat `generateContent` mengembalikan 404 NOT_FOUND (ditemukan pada pengujian Round 2, 4 Des 2026) — jangan dipakai di jalur ini.
4. **Ketahanan & Pengaman Kesalahan**:
   - *Exponential backoff* untuk lonjakan beban `503`/`UNAVAILABLE`, `abortSignal` ~20s untuk failover lintas model pada `429`/`404`/timeout, serta pesan diagnostik terstruktur bila `GEMINI_API_KEY` belum terpasang.

### 2. Kompresi Konteks & Pengaman Ekstraksi Tautan
- Pemangkasan input di klien (`src/lib/api.ts`) dan server (`compactText`, `headTailExcerpt`, `selectRelevantZettelkastenContext` — maks 6 catatan, 6 konsep, 5 fragmen, 8 relasi) menjaga konsumsi token tetap efisien.
- `/api/ai/url-metadata` menerapkan validasi skema HTTP/HTTPS, resolusi DNS anti-IP privat/loopback/link-local (anti-SSRF), batas baca 512 KB, maksimal 3 redirect, dan timeout 5 detik.

### 3. Pembatasan Frekuensi (Rate Limiting)
- **API Limiter Umum (`/api/*`)**: Maksimal 100 panggilan per IP dalam jendela 15 menit (berbasis `app.set('trust proxy', 1)`).
- **AI Limiter Khusus (`/api/ai/*`)**: Maksimal 30 panggilan per IP per menit.

### 4. Bounded LRU Caching Engine (TTL 2 Jam, Maks 500 Entri)
Cache LRU dalam memori (`BoundedAICache`) berkapasitas maksimal **500 entri** dan TTL **2 jam** menggunakan hash SHA-256 dari endpoint serta payload yang dinormalisasi (`book-info-v6`, `book-info-web-v1`, dll.), melayani permintaan berulang langsung tanpa memanggil Gemini maupun API katalog eksternal.

### 5. Pembersihan JSON Kokoh (Robust JSON Parsing)
Seluruh output AI terstruktur divalidasi dengan `responseSchema` dan dipulihkan otomatis lewat `cleanAndParseJson` serta `repairTruncatedJson` sebelum dikirim ke peramban.
