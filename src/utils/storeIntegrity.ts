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
  Task,
} from '../types';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuidLike(value: string): boolean {
  return UUID_REGEX.test(value.trim());
}

/**
 * Resolves a mixed list of Tag UUIDs and literal tag names into canonical Tag IDs.
 * - Valid existing Tag UUIDs are preserved.
 * - Unknown UUID-like strings (orphaned deleted tags) are pruned cleanly.
 * - Literal tag names (e.g. 'literatur', 'inbox') are registered via `registerTag`.
 */
export function resolveNoteTagIds(
  rawTags: string[] | undefined | null,
  existingTags: Pick<Tag, 'id' | 'name'>[],
  registerTag: (name: string) => string
): string[] {
  if (!Array.isArray(rawTags) || rawTags.length === 0) return [];

  const existingIds = new Set(existingTags.map((t) => t.id));
  const resolved: string[] = [];
  const seen = new Set<string>();

  for (const raw of rawTags) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed) continue;

    let canonicalId: string | null = null;
    if (existingIds.has(trimmed)) {
      canonicalId = trimmed;
    } else if (!isUuidLike(trimmed)) {
      const normalizedName = trimmed.replace(/^#+/, '').trim();
      if (!normalizedName) continue;
      canonicalId = registerTag(normalizedName);
      existingIds.add(canonicalId);
    }

    if (canonicalId && !seen.has(canonicalId)) {
      seen.add(canonicalId);
      resolved.push(canonicalId);
    }
  }

  return resolved;
}

export function collectLiteralTagMigrationUpdates(
  notes: Pick<Note, 'id' | 'tags'>[],
  existingTags: Pick<Tag, 'id' | 'name'>[],
  registerTag: (name: string) => string
): Array<{ id: string; tags: string[] }> {
  const updates: Array<{ id: string; tags: string[] }> = [];
  const workingTags = [...existingTags];

  const wrappedRegister = (name: string) => {
    const existing = workingTags.find(
      (t) => t.name.toLowerCase() === name.toLowerCase()
    );
    if (existing) return existing.id;
    const newId = registerTag(name);
    workingTags.push({ id: newId, name });
    return newId;
  };

  for (const note of notes) {
    const current = Array.isArray(note.tags) ? note.tags : [];
    const next = resolveNoteTagIds(current, workingTags, wrappedRegister);
    const isSame =
      current.length === next.length &&
      current.every((val, idx) => val === next[idx]);

    if (!isSame) {
      updates.push({ id: note.id, tags: next });
    }
  }

  return updates;
}

/**
 * Ensures Knowledge Graph nodes and edges satisfy strict referential integrity
 * before reaching D3 force simulation (`d3.forceLink` throws if an edge targets
 * a missing node ID).
 */
export function sanitizeGraphElements(
  nodes: Node[],
  edges: Edge[]
): { nodes: Node[]; edges: Edge[] } {
  const seenNodes = new Set<string>();
  const cleanNodes: Node[] = [];

  for (const node of nodes) {
    if (!node || !node.id || seenNodes.has(node.id)) continue;
    seenNodes.add(node.id);
    cleanNodes.push(node);
  }

  const seenEdges = new Set<string>();
  const cleanEdges: Edge[] = [];

  for (const edge of edges) {
    if (!edge || !edge.source || !edge.target) continue;
    if (edge.source === edge.target) continue;
    if (!seenNodes.has(edge.source) || !seenNodes.has(edge.target)) continue;

    const dedupeKey = edge.id || `${edge.source}-${edge.target}`;
    if (seenEdges.has(dedupeKey)) continue;
    seenEdges.add(dedupeKey);
    cleanEdges.push(edge);
  }

  return { nodes: cleanNodes, edges: cleanEdges };
}

/**
 * Identifies standalone / unattached tasks (including legacy `'inbox'` string
 * or tasks whose parent project no longer exists).
 */
export function isInboxTask(
  task: Pick<Task, 'projectId'>,
  validProjectIds?: Set<string>
): boolean {
  if (!task.projectId || task.projectId === 'inbox') return true;
  if (validProjectIds && !validProjectIds.has(task.projectId)) return true;
  return false;
}

export function planDeleteNoteCleanup(
  noteId: string,
  state: {
    relations: Relation[];
    competencies: Competency[];
    decks: Deck[];
    flashcards: Flashcard[];
  }
) {
  return {
    relations: state.relations.filter(
      (r) => r.sourceNodeId !== noteId && r.targetNodeId !== noteId
    ),
    competencyIdsUpdated: state.competencies
      .filter((c) => c.outputIds.includes(noteId))
      .map((c) => c.id),
    competencies: state.competencies.map((c) =>
      c.outputIds.includes(noteId)
        ? { ...c, outputIds: c.outputIds.filter((id) => id !== noteId) }
        : c
    ),
    decks: state.decks.map((d) =>
      d.noteId === noteId ? { ...d, noteId: null } : d
    ),
    flashcards: state.flashcards.map((f) =>
      f.noteId === noteId ? { ...f, noteId: null } : f
    ),
  };
}

export function planDeleteBookCleanup(
  bookId: string,
  state: {
    relations: Relation[];
    competencies: Competency[];
    notes: Note[];
    sourceFragments: SourceFragment[];
  }
) {
  return {
    relations: state.relations.filter(
      (r) => r.sourceNodeId !== bookId && r.targetNodeId !== bookId
    ),
    competencies: state.competencies.map((c) =>
      c.bookIds.includes(bookId)
        ? { ...c, bookIds: c.bookIds.filter((id) => id !== bookId) }
        : c
    ),
    notes: state.notes.map((n) =>
      n.sourceId === bookId ? { ...n, sourceId: null } : n
    ),
    sourceFragments: state.sourceFragments.map((f) =>
      f.sourceId === bookId ? { ...f, sourceId: null } : f
    ),
  };
}

export function planDeleteDraftCleanup(
  draftId: string,
  state: {
    relations: Relation[];
    competencies: Competency[];
  }
) {
  return {
    relations: state.relations.filter(
      (r) => r.sourceNodeId !== draftId && r.targetNodeId !== draftId
    ),
    competencies: state.competencies.map((c) =>
      c.outputIds.includes(draftId)
        ? { ...c, outputIds: c.outputIds.filter((id) => id !== draftId) }
        : c
    ),
  };
}

export function planDeleteProjectCleanup(
  projectId: string,
  state: {
    relations: Relation[];
  }
) {
  return {
    relations: state.relations.filter(
      (r) => r.sourceNodeId !== projectId && r.targetNodeId !== projectId
    ),
  };
}

export function planDeletePathCleanup(
  pathId: string,
  state: {
    paths: LearningPath[];
    phases: Phase[];
    competencies: Competency[];
    relations: Relation[];
  }
) {
  const removedPhaseIds = new Set(
    state.phases.filter((ph) => ph.pathId === pathId).map((ph) => ph.id)
  );
  const removedCompIds = new Set(
    state.competencies
      .filter((c) => removedPhaseIds.has(c.phaseId))
      .map((c) => c.id)
  );

  return {
    paths: state.paths.filter((p) => p.id !== pathId),
    phases: state.phases.filter((ph) => ph.pathId !== pathId),
    competencies: state.competencies.filter(
      (c) => !removedPhaseIds.has(c.phaseId)
    ),
    relations: state.relations.filter(
      (r) =>
        r.sourceNodeId !== pathId &&
        r.targetNodeId !== pathId &&
        !removedPhaseIds.has(r.sourceNodeId) &&
        !removedPhaseIds.has(r.targetNodeId) &&
        !removedCompIds.has(r.sourceNodeId) &&
        !removedCompIds.has(r.targetNodeId)
    ),
    removedCompIds: Array.from(removedCompIds),
  };
}

export function planDeletePhaseCleanup(
  phaseId: string,
  state: {
    phases: Phase[];
    competencies: Competency[];
    relations: Relation[];
  }
) {
  const removedCompIds = new Set(
    state.competencies.filter((c) => c.phaseId === phaseId).map((c) => c.id)
  );
  return {
    phases: state.phases.filter((ph) => ph.id !== phaseId),
    competencies: state.competencies.filter((c) => c.phaseId !== phaseId),
    relations: state.relations.filter(
      (r) =>
        r.sourceNodeId !== phaseId &&
        r.targetNodeId !== phaseId &&
        !removedCompIds.has(r.sourceNodeId) &&
        !removedCompIds.has(r.targetNodeId)
    ),
  };
}

export function planDeleteCompetencyCleanup(
  compId: string,
  state: {
    competencies: Competency[];
    relations: Relation[];
  }
) {
  return {
    competencies: state.competencies.filter((c) => c.id !== compId),
    relations: state.relations.filter(
      (r) => r.sourceNodeId !== compId && r.targetNodeId !== compId
    ),
  };
}

export function planDeleteConceptCleanup(
  conceptId: string,
  state: {
    relations: Relation[];
    decks: Deck[];
    flashcards: Flashcard[];
  }
) {
  return {
    relations: state.relations.filter(
      (r) => r.sourceNodeId !== conceptId && r.targetNodeId !== conceptId
    ),
    decks: state.decks.map((d) =>
      d.conceptId === conceptId ? { ...d, conceptId: null } : d
    ),
    flashcards: state.flashcards.map((f) =>
      f.conceptId === conceptId ? { ...f, conceptId: null } : f
    ),
  };
}

export function planDeleteDeckCleanup(
  deckId: string,
  state: {
    relations: Relation[];
  }
) {
  return {
    relations: state.relations.filter(
      (r) => r.sourceNodeId !== deckId && r.targetNodeId !== deckId
    ),
  };
}

export function getStoresToClearOnBackupRestore(
  allDomainStores: readonly string[],
  incomingStoreKeys: string[]
): string[] {
  return Array.from(new Set([...allDomainStores, ...incomingStoreKeys]));
}
