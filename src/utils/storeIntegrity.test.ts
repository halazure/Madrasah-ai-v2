import test from 'node:test';
import assert from 'node:assert/strict';
import {
  collectLiteralTagMigrationUpdates,
  getStoresToClearOnBackupRestore,
  isInboxTask,
  planDeleteBookCleanup,
  planDeleteCompetencyCleanup,
  planDeleteConceptCleanup,
  planDeleteDeckCleanup,
  planDeleteDraftCleanup,
  planDeleteNoteCleanup,
  planDeletePathCleanup,
  planDeletePhaseCleanup,
  planDeleteProjectCleanup,
  resolveNoteTagIds,
  sanitizeGraphElements,
} from './storeIntegrity';
import type {
  Competency,
  Deck,
  Edge,
  Flashcard,
  LearningPath,
  Node,
  Note,
  Phase,
  Relation,
  SourceFragment,
  Tag,
} from '../types';

const meta = {
  revision: 1,
  updatedAt: 1000,
  syncStatus: 'local_only' as const,
};

test('resolveNoteTagIds converts literal tag names into Tag IDs, preserves existing IDs, and prunes dead UUIDs', () => {
  const existingId = '11111111-1111-4111-8111-111111111111';
  const deadId = '22222222-2222-4222-8222-222222222222';
  const tags: Tag[] = [{ id: existingId, name: 'Filsafat', ...meta }];

  let counter = 3;
  const registerTag = (name: string) => {
    const existing = tags.find((t) => t.name.toLowerCase() === name.toLowerCase());
    if (existing) return existing.id;
    const id = `00000000-0000-4000-8000-00000000000${counter++}`;
    tags.push({ id, name, ...meta });
    return id;
  };

  const resolved = resolveNoteTagIds(
    [existingId, 'filsafat', 'literatur', '#kutipan', deadId, 'literatur'],
    tags,
    registerTag
  );

  assert.equal(resolved.length, 3);
  assert.equal(resolved[0], existingId);
  assert.equal(tags.find((t) => t.id === resolved[1])?.name, 'literatur');
  assert.equal(tags.find((t) => t.id === resolved[2])?.name, 'kutipan');
  assert.ok(!resolved.includes(deadId));
});

test('collectLiteralTagMigrationUpdates migrates legacy literal tags cleanly without modifying already-canonical notes', () => {
  const validTagId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const tags: Tag[] = [{ id: validTagId, name: 'Adab', ...meta }];
  let counter = 1;
  const registerTag = (name: string) =>
    `bbbbbbbb-bbbb-4bbb-8bbb-00000000000${counter++}`;

  const notes: Pick<Note, 'id' | 'tags'>[] = [
    { id: 'n1', tags: [validTagId] },
    { id: 'n2', tags: ['inbox', 'adab', 'inbox'] },
  ];

  const updates = collectLiteralTagMigrationUpdates(notes, tags, registerTag);
  assert.equal(updates.length, 1);
  assert.equal(updates[0].id, 'n2');
  assert.equal(updates[0].tags.length, 2);
  assert.ok(updates[0].tags.includes(validTagId));
});

test('sanitizeGraphElements drops edges referencing missing nodes and self-loops so D3 forceLink cannot throw', () => {
  const nodes: Node[] = [
    { id: 'n1', label: 'Catatan 1', type: 'note' },
    { id: 'b1', label: 'Kitab A', type: 'book' },
    { id: 'n1', label: 'Duplikat', type: 'note' },
  ];
  const edges: Edge[] = [
    { id: 'e-valid', source: 'n1', target: 'b1', label: 'source' },
    { id: 'e-dangling', source: 'missing-comp', target: 'b1', label: 'studies_book' },
    { id: 'e-dangling-target', source: 'n1', target: 'deleted-book', label: 'source' },
    { id: 'e-self', source: 'n1', target: 'n1', label: 'self' },
  ];

  const clean = sanitizeGraphElements(nodes, edges);
  assert.equal(clean.nodes.length, 2);
  assert.equal(clean.edges.length, 1);
  assert.equal(clean.edges[0].id, 'e-valid');
});

test('deletePath cascade removes phases, phase competencies, and orphaned relations', () => {
  const paths: LearningPath[] = [
    { id: 'p1', title: 'Path 1', description: '', createdAt: 1, ...meta },
    { id: 'p2', title: 'Path 2', description: '', createdAt: 1, ...meta },
  ];
  const phases: Phase[] = [
    { id: 'ph1', pathId: 'p1', title: 'Phase 1', order: 0, ...meta },
    { id: 'ph2', pathId: 'p2', title: 'Phase 2', order: 0, ...meta },
  ];
  const competencies: Competency[] = [
    { id: 'c1', phaseId: 'ph1', title: 'Comp 1', status: 'done', order: 0, bookIds: ['b1'], outputIds: [], ...meta },
    { id: 'c2', phaseId: 'ph2', title: 'Comp 2', status: 'todo' as never, order: 0, bookIds: [], outputIds: [], ...meta },
  ];
  const relations: Relation[] = [
    { id: 'r1', sourceNodeId: 'c1', targetNodeId: 'b1', relationType: 'references', confidenceScore: 1, createdBy: 'user', verifiedBySystem: true, createdAt: 1, ...meta },
    { id: 'r2', sourceNodeId: 'c2', targetNodeId: 'b1', relationType: 'references', confidenceScore: 1, createdBy: 'user', verifiedBySystem: true, createdAt: 1, ...meta },
  ];

  const afterPath = planDeletePathCleanup('p1', { paths, phases, competencies, relations });
  assert.deepEqual(afterPath.paths.map((p) => p.id), ['p2']);
  assert.deepEqual(afterPath.phases.map((p) => p.id), ['ph2']);
  assert.deepEqual(afterPath.competencies.map((c) => c.id), ['c2']);
  assert.deepEqual(afterPath.relations.map((r) => r.id), ['r2']);

  const afterPhase = planDeletePhaseCleanup('ph2', { phases: afterPath.phases, competencies: afterPath.competencies, relations: afterPath.relations });
  assert.equal(afterPhase.competencies.length, 0);
  assert.equal(afterPhase.relations.length, 0);

  const afterComp = planDeleteCompetencyCleanup('c1', { competencies, relations });
  assert.deepEqual(afterComp.competencies.map((c) => c.id), ['c2']);
  assert.deepEqual(afterComp.relations.map((r) => r.id), ['r2']);
});

test('cross-store entity delete planners clean all dangling references across notes, books, drafts, projects, concepts, and decks', () => {
  const relNoteBook: Relation = { id: 'rnb', sourceNodeId: 'n1', targetNodeId: 'b1', relationType: 'references', confidenceScore: 1, createdBy: 'user', verifiedBySystem: true, createdAt: 1, ...meta };
  const relDraftConcept: Relation = { id: 'rdc', sourceNodeId: 'd1', targetNodeId: 'con1', relationType: 'supports', confidenceScore: 1, createdBy: 'user', verifiedBySystem: true, createdAt: 1, ...meta };
  const relProjDeck: Relation = { id: 'rpd', sourceNodeId: 'proj1', targetNodeId: 'deck1', relationType: 'applies', confidenceScore: 1, createdBy: 'user', verifiedBySystem: true, createdAt: 1, ...meta };

  const comp: Competency = { id: 'c1', phaseId: 'ph1', title: 'Comp', status: 'in-progress', order: 0, bookIds: ['b1'], outputIds: ['n1', 'd1'], ...meta };
  const deck: Deck = { id: 'deck1', name: 'Deck', description: '', noteId: 'n1', conceptId: 'con1', createdAt: 1, ...meta };
  const card: Flashcard = { id: 'fc1', front: 'Q', back: 'A', deckId: 'deck1', noteId: 'n1', conceptId: 'con1', interval: 0, repetition: 0, efactor: 2.5, dueDate: 1, createdAt: 1, ...meta };
  const note: Note = { id: 'n1', title: 'N', content: '', type: 'literature', status: 'unprocessed', sourceId: 'b1', folderId: null, tags: [], createdAt: 1, ...meta };
  const frag: SourceFragment = { id: 'f1', sourceId: 'b1', quote: 'Q', location: 'p1', reliabilityScore: 0.9, createdAt: 1, ...meta };

  const noteCleaned = planDeleteNoteCleanup('n1', {
    relations: [relNoteBook, relDraftConcept],
    competencies: [comp],
    decks: [deck],
    flashcards: [card],
  });
  assert.deepEqual(noteCleaned.relations.map((r) => r.id), ['rdc']);
  assert.deepEqual(noteCleaned.competencies[0].outputIds, ['d1']);
  assert.equal(noteCleaned.decks[0].noteId, null);
  assert.equal(noteCleaned.flashcards[0].noteId, null);

  const bookCleaned = planDeleteBookCleanup('b1', {
    relations: [relNoteBook],
    competencies: [comp],
    notes: [note],
    sourceFragments: [frag],
  });
  assert.equal(bookCleaned.relations.length, 0);
  assert.equal(bookCleaned.competencies[0].bookIds.length, 0);
  assert.equal(bookCleaned.notes[0].sourceId, null);
  assert.equal(bookCleaned.sourceFragments[0].sourceId, null);

  const draftCleaned = planDeleteDraftCleanup('d1', {
    relations: [relDraftConcept],
    competencies: [comp],
  });
  assert.equal(draftCleaned.relations.length, 0);
  assert.deepEqual(draftCleaned.competencies[0].outputIds, ['n1']);

  const conceptCleaned = planDeleteConceptCleanup('con1', {
    relations: [relDraftConcept],
    decks: [deck],
    flashcards: [card],
  });
  assert.equal(conceptCleaned.relations.length, 0);
  assert.equal(conceptCleaned.decks[0].conceptId, null);
  assert.equal(conceptCleaned.flashcards[0].conceptId, null);

  assert.equal(planDeleteProjectCleanup('proj1', { relations: [relProjDeck] }).relations.length, 0);
  assert.equal(planDeleteDeckCleanup('deck1', { relations: [relProjDeck] }).relations.length, 0);
});

test('isInboxTask identifies null, legacy inbox, and orphaned-project tasks', () => {
  const activeProjects = new Set(['proj-a']);
  assert.equal(isInboxTask({ projectId: null }, activeProjects), true);
  assert.equal(isInboxTask({ projectId: 'inbox' }, activeProjects), true);
  assert.equal(isInboxTask({ projectId: 'deleted-proj' }, activeProjects), true);
  assert.equal(isInboxTask({ projectId: 'proj-a' }, activeProjects), false);
});

test('getStoresToClearOnBackupRestore always clears every registered domain store even if absent from payload', () => {
  const all = ['notes_store', 'projects_store', 'library_store'] as const;
  const stores = getStoresToClearOnBackupRestore(all, ['notes_store']);
  assert.deepEqual(stores.sort(), ['library_store', 'notes_store', 'projects_store']);
});
