import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { Project, Task, TaskStatus } from '../types';
import { createSyncMetadata, updateSyncMetadata } from './syncUtils';
import { SyncMetadata } from '../types';
import { createIndexedDbStorage } from './indexedDbStorage';
import { cleanupAfterIdsDelete } from './cascadeCleanup';

interface ProjectsState {
  projects: Project[];
  tasks: Task[];
  
  addProject: (project: Omit<Project, 'id' | 'createdAt' | keyof SyncMetadata> & { id?: string }) => string;
  updateProject: (id: string, project: Partial<Project>) => void;
  deleteProject: (id: string) => void;
  
  addTask: (task: Omit<Task, 'id' | 'createdAt' | keyof SyncMetadata>) => string;
  updateTask: (id: string, updates: Partial<Task>) => void;
  updateTaskStatus: (id: string, status: TaskStatus) => void;
  updateTaskTitle: (id: string, title: string) => void;
  deleteTask: (id: string) => void;
}

export const useProjectsStore = create<ProjectsState>()(
  persist(
    (set, get) => ({
      projects: [],
      tasks: [],
      
      addProject: (projectData) => {
        const id = projectData.id || crypto.randomUUID();
        const newProject: Project = {
          ...projectData,
          id,
          createdAt: Date.now(),
          ...createSyncMetadata(),
        };
        set((state) => ({
          projects: [newProject, ...state.projects]
        }));
        return id;
      },
      
      updateProject: (id, projectData) => {
        set((state) => ({
          projects: state.projects.map(p =>
            p.id === id ? { ...p, ...projectData, ...updateSyncMetadata(p) } : p
          )
        }));
      },
      
      deleteProject: (id) => {
        set((state) => ({
          projects: state.projects.filter(p => p.id !== id),
          tasks: state.tasks.filter(t => t.projectId !== id),
        }));
        cleanupAfterIdsDelete([id]);
      },

      addTask: (taskData) => {
        const id = crypto.randomUUID();
        set((state) => ({
          tasks: [
            ...state.tasks,
            {
              ...taskData,
              id,
              createdAt: Date.now(),
              ...createSyncMetadata(),
            }
          ]
        }));
        return id;
      },

      updateTask: (id, updates) => set((state) => ({
        tasks: state.tasks.map(t =>
          t.id === id
            ? { ...t, ...updates, ...updateSyncMetadata(t) }
            : t
        )
      })),

      updateTaskStatus: (id, status) => set((state) => ({
        tasks: state.tasks.map(t => 
          t.id === id 
            ? { ...t, status, ...updateSyncMetadata(t) } 
            : t
        )
      })),

      updateTaskTitle: (id, title) => set((state) => ({
        tasks: state.tasks.map(t => 
          t.id === id 
            ? { ...t, title, ...updateSyncMetadata(t) } 
            : t
        )
      })),

      deleteTask: (id) => set((state) => ({
        tasks: state.tasks.filter(t => t.id !== id)
      })),
    }),
    {
      name: 'madrasah-projects-storage-v2',
      storage: createJSONStorage(() => createIndexedDbStorage('projects_store')),
    }
  )
);

