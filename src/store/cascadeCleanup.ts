import { useKnowledgeStore } from './knowledgeStore';
import { useCurriculumStore } from './curriculumStore';
import { useReviewStore } from './reviewStore';
import { useNotesStore } from './notesStore';
import { updateSyncMetadata } from './syncUtils';
import {
  planDeleteBookCleanup,
  planDeleteConceptCleanup,
  planDeleteDeckCleanup,
  planDeleteDraftCleanup,
  planDeleteNoteCleanup,
} from '../utils/storeIntegrity';

export function cleanupAfterNoteDelete(noteId: string) {
  const knowledge = useKnowledgeStore.getState();
  const curriculum = useCurriculumStore.getState();
  const review = useReviewStore.getState();

  const plan = planDeleteNoteCleanup(noteId, {
    relations: knowledge.relations,
    competencies: curriculum.competencies,
    decks: review.decks,
    flashcards: review.flashcards,
  });

  if (plan.relations.length !== knowledge.relations.length) {
    useKnowledgeStore.setState({ relations: plan.relations });
  }
  if (plan.competencyIdsUpdated.length > 0) {
    useCurriculumStore.setState({
      competencies: plan.competencies.map((c) =>
        plan.competencyIdsUpdated.includes(c.id)
          ? { ...c, ...updateSyncMetadata(c) }
          : c
      ),
    });
  }
  const decksChanged = plan.decks.some(
    (d, i) => d.noteId !== review.decks[i]?.noteId
  );
  const cardsChanged = plan.flashcards.some(
    (f, i) => f.noteId !== review.flashcards[i]?.noteId
  );
  if (decksChanged || cardsChanged) {
    useReviewStore.setState({
      decks: plan.decks.map((d, i) =>
        d.noteId !== review.decks[i]?.noteId
          ? { ...d, ...updateSyncMetadata(d) }
          : d
      ),
      flashcards: plan.flashcards.map((f, i) =>
        f.noteId !== review.flashcards[i]?.noteId
          ? { ...f, ...updateSyncMetadata(f) }
          : f
      ),
    });
  }
}

export function cleanupAfterBookDelete(bookId: string) {
  const knowledge = useKnowledgeStore.getState();
  const curriculum = useCurriculumStore.getState();
  const notesState = useNotesStore.getState();

  const plan = planDeleteBookCleanup(bookId, {
    relations: knowledge.relations,
    competencies: curriculum.competencies,
    notes: notesState.notes,
    sourceFragments: knowledge.sourceFragments,
  });

  const relsChanged = plan.relations.length !== knowledge.relations.length;
  const fragsChanged = plan.sourceFragments.some(
    (f, i) => f.sourceId !== knowledge.sourceFragments[i]?.sourceId
  );
  if (relsChanged || fragsChanged) {
    useKnowledgeStore.setState({
      relations: plan.relations,
      sourceFragments: plan.sourceFragments.map((f, i) =>
        f.sourceId !== knowledge.sourceFragments[i]?.sourceId
          ? { ...f, ...updateSyncMetadata(f) }
          : f
      ),
    });
  }

  const compsChanged = plan.competencies.some(
    (c, i) => c.bookIds.length !== curriculum.competencies[i]?.bookIds.length
  );
  if (compsChanged) {
    useCurriculumStore.setState({
      competencies: plan.competencies.map((c, i) =>
        c.bookIds.length !== curriculum.competencies[i]?.bookIds.length
          ? { ...c, ...updateSyncMetadata(c) }
          : c
      ),
    });
  }

  const notesChanged = plan.notes.some(
    (n, i) => n.sourceId !== notesState.notes[i]?.sourceId
  );
  if (notesChanged) {
    useNotesStore.setState({
      notes: plan.notes.map((n, i) =>
        n.sourceId !== notesState.notes[i]?.sourceId
          ? { ...n, ...updateSyncMetadata(n) }
          : n
      ),
    });
  }
}

export function cleanupAfterDraftDelete(draftId: string) {
  const knowledge = useKnowledgeStore.getState();
  const curriculum = useCurriculumStore.getState();

  const plan = planDeleteDraftCleanup(draftId, {
    relations: knowledge.relations,
    competencies: curriculum.competencies,
  });

  if (plan.relations.length !== knowledge.relations.length) {
    useKnowledgeStore.setState({ relations: plan.relations });
  }
  const compsChanged = plan.competencies.some(
    (c, i) =>
      c.outputIds.length !== curriculum.competencies[i]?.outputIds.length
  );
  if (compsChanged) {
    useCurriculumStore.setState({
      competencies: plan.competencies.map((c, i) =>
        c.outputIds.length !== curriculum.competencies[i]?.outputIds.length
          ? { ...c, ...updateSyncMetadata(c) }
          : c
      ),
    });
  }
}

export function cleanupAfterIdsDelete(removedIds: string[]) {
  if (removedIds.length === 0) return;
  const removedSet = new Set(removedIds);
  const knowledge = useKnowledgeStore.getState();
  const nextRelations = knowledge.relations.filter(
    (r) => !removedSet.has(r.sourceNodeId) && !removedSet.has(r.targetNodeId)
  );
  if (nextRelations.length !== knowledge.relations.length) {
    useKnowledgeStore.setState({ relations: nextRelations });
  }
}

export function cleanupAfterConceptDelete(conceptId: string) {
  const review = useReviewStore.getState();
  const plan = planDeleteConceptCleanup(conceptId, {
    relations: [],
    decks: review.decks,
    flashcards: review.flashcards,
  });

  const decksChanged = plan.decks.some(
    (d, i) => d.conceptId !== review.decks[i]?.conceptId
  );
  const cardsChanged = plan.flashcards.some(
    (f, i) => f.conceptId !== review.flashcards[i]?.conceptId
  );
  if (decksChanged || cardsChanged) {
    useReviewStore.setState({
      decks: plan.decks.map((d, i) =>
        d.conceptId !== review.decks[i]?.conceptId
          ? { ...d, ...updateSyncMetadata(d) }
          : d
      ),
      flashcards: plan.flashcards.map((f, i) =>
        f.conceptId !== review.flashcards[i]?.conceptId
          ? { ...f, ...updateSyncMetadata(f) }
          : f
      ),
    });
  }
}

export function cleanupAfterDeckDelete(deckId: string) {
  const knowledge = useKnowledgeStore.getState();
  const plan = planDeleteDeckCleanup(deckId, {
    relations: knowledge.relations,
  });
  if (plan.relations.length !== knowledge.relations.length) {
    useKnowledgeStore.setState({ relations: plan.relations });
  }
}
