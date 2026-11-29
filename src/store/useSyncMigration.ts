import { useEffect } from 'react';
import { useNotesStore } from './notesStore';
import { useKnowledgeStore } from './knowledgeStore';
import { useLibraryStore } from './libraryStore';
import { useProjectsStore } from './projectsStore';
import { useWritingStore } from './writingStore';
import { useCurriculumStore } from './curriculumStore';
import { useReviewStore } from './reviewStore';
import { useGraphStore } from './graphStore';
import { createSyncMetadata } from './syncUtils';
import { backfillUnverifiedAiRelations } from '../utils/dataMigration';
import { collectLiteralTagMigrationUpdates } from '../utils/storeIntegrity';

function ensureSyncMeta<T extends { syncStatus?: string }>(
  items: T[]
): { items: T[]; changed: boolean } {
  let changed = false;
  const next = items.map((item) => {
    if (!item.syncStatus) {
      changed = true;
      return { ...item, ...createSyncMetadata() };
    }
    return item;
  });
  return { items: next, changed };
}

export function useSyncMigration() {
  useEffect(() => {
    let cancelled = false;

    const persistHandles = [
      useNotesStore.persist,
      useKnowledgeStore.persist,
      useLibraryStore.persist,
      useProjectsStore.persist,
      useWritingStore.persist,
      useCurriculumStore.persist,
      useReviewStore.persist,
      useGraphStore.persist,
    ];

    const runPostHydrationMigrations = () => {
      if (cancelled) return;

      // 1. Notes, folders, tags sync metadata + literal tag -> Tag.id UUID normalization
      {
        const notesState = useNotesStore.getState();
        const notesSync = ensureSyncMeta(notesState.notes);
        const foldersSync = ensureSyncMeta(notesState.folders);
        const tagsSync = ensureSyncMeta(notesState.tags);

        if (notesSync.changed || foldersSync.changed || tagsSync.changed) {
          useNotesStore.setState({
            notes: notesSync.items,
            folders: foldersSync.items,
            tags: tagsSync.items,
          });
        }

        const refreshedNotesState = useNotesStore.getState();
        const tagMigrationUpdates = collectLiteralTagMigrationUpdates(
          refreshedNotesState.notes,
          refreshedNotesState.tags,
          (name) => useNotesStore.getState().addTag(name)
        );
        if (tagMigrationUpdates.length > 0) {
          const updateMap = new Map(
            tagMigrationUpdates.map((u) => [u.id, u.tags])
          );
          useNotesStore.setState((state) => ({
            notes: state.notes.map((n) =>
              updateMap.has(n.id) ? { ...n, tags: updateMap.get(n.id)! } : n
            ),
          }));
        }
      }

      // 2. Knowledge store sync metadata
      {
        const knowledge = useKnowledgeStore.getState();
        const c = ensureSyncMeta(knowledge.concepts);
        const f = ensureSyncMeta(knowledge.sourceFragments);
        const r = ensureSyncMeta(knowledge.relations);
        if (c.changed || f.changed || r.changed) {
          useKnowledgeStore.setState({
            concepts: c.items,
            sourceFragments: f.items,
            relations: r.items,
          });
        }
      }

      // 3. Library store sync metadata
      {
        const lib = useLibraryStore.getState();
        const b = ensureSyncMeta(lib.books);
        const a = ensureSyncMeta(lib.authors);
        const cat = ensureSyncMeta(lib.categories);
        const logs = ensureSyncMeta(lib.readingLogs || []);
        if (b.changed || a.changed || cat.changed || logs.changed) {
          useLibraryStore.setState({
            books: b.items,
            authors: a.items,
            categories: cat.items,
            readingLogs: logs.items,
          });
        }
      }

      // 4. Writing, Projects (+ legacy 'inbox' projectId -> null), Curriculum, Review
      {
        const w = useWritingStore.getState();
        const d = ensureSyncMeta(w.drafts);
        if (d.changed) useWritingStore.setState({ drafts: d.items });

        const p = useProjectsStore.getState();
        const proj = ensureSyncMeta(p.projects);
        const tSync = ensureSyncMeta(p.tasks);
        let taskInboxNormalized = false;
        const normalizedTasks = tSync.items.map((task) => {
          if (task.projectId === 'inbox') {
            taskInboxNormalized = true;
            return { ...task, projectId: null };
          }
          return task;
        });
        if (proj.changed || tSync.changed || taskInboxNormalized) {
          useProjectsStore.setState({
            projects: proj.items,
            tasks: normalizedTasks,
          });
        }

        const cur = useCurriculumStore.getState();
        const paths = ensureSyncMeta(cur.paths);
        const phases = ensureSyncMeta(cur.phases);
        const comps = ensureSyncMeta(cur.competencies);
        if (paths.changed || phases.changed || comps.changed) {
          useCurriculumStore.setState({
            paths: paths.items,
            phases: phases.items,
            competencies: comps.items,
          });
        }

        const rev = useReviewStore.getState();
        const decks = ensureSyncMeta(rev.decks);
        const cards = ensureSyncMeta(rev.flashcards);
        if (decks.changed || cards.changed) {
          useReviewStore.setState({
            decks: decks.items,
            flashcards: cards.items,
          });
        }
      }

      // 5. Ta'dib backfill migration for unverified AI relations (after real IndexedDB hydration!)
      try {
        const backfillKey = 'madrasah_ai_relation_backfill_v1';
        if (!localStorage.getItem(backfillKey)) {
          backfillUnverifiedAiRelations();
          localStorage.setItem(backfillKey, 'true');
        }
      } catch (e) {
        console.warn('Failed to run AI relation backfill', e);
      }
    };

    const allHydrated = () => persistHandles.every((p) => p.hasHydrated());

    if (allHydrated()) {
      runPostHydrationMigrations();
      return;
    }

    const unsubscribers = persistHandles.map((persistApi) =>
      persistApi.onFinishHydration(() => {
        if (allHydrated()) {
          runPostHydrationMigrations();
        }
      })
    );

    return () => {
      cancelled = true;
      unsubscribers.forEach((unsub) => unsub());
    };
  }, []);
}
