import { useEffect } from 'react';
import { create } from 'zustand';
import { DriveClient, getDriveClientId, requestDriveAccessToken } from '../lib/driveClient';
import {
  DRIVE_DEBOUNCE_MS,
  buildConflictFileName,
  buildDriveSyncEnvelope,
  buildVersionedFileName,
  decideSyncAction,
  parseDriveSyncEnvelope,
} from '../utils/driveSync';
import {
  exportUnifiedBackup,
  importUnifiedBackup,
  validateAndPreviewBackup,
} from './indexedDbStorage';
import { useSyncStateStore } from './syncStateStore';

export type DriveSyncStatus =
  | 'idle'
  | 'not-configured'
  | 'signed-out'
  | 'signed-in'
  | 'syncing'
  | 'up-to-date'
  | 'conflict'
  | 'error';

export interface DriveConflictInfo {
  localTimestamp: string;
  remoteTimestamp: string;
  remoteFileName: string;
}

interface DriveSyncState {
  status: DriveSyncStatus;
  accountEmail: string | null;
  lastSyncAt: string | null;
  lastLocalChangeAt: string | null;
  remoteModifiedTime: string | null;
  remoteFileName: string | null;
  folderName: string | null;
  usedAppFolder: boolean;
  conflict: DriveConflictInfo | null;
  errorMessage: string | null;
  autoSyncEnabled: boolean;
  initialize: () => void;
  signIn: () => Promise<void>;
  signOut: () => void;
  setAutoSyncEnabled: (enabled: boolean) => void;
  markLocalChange: () => void;
  syncNow: () => Promise<void>;
  resolveConflictKeepLocal: () => Promise<void>;
  resolveConflictKeepRemote: () => Promise<void>;
  clearError: () => void;
}

const LS_LAST_SYNC = 'madrasah_drive_last_sync_at';
const LS_FILE_ID = 'madrasah_drive_file_id';
const LS_FOLDER_ID = 'madrasah_drive_folder_id';
const LS_FOLDER_APP = 'madrasah_drive_folder_is_app';
const LS_DEVICE_ID = 'madrasah_drive_device_id';
const LS_EMAIL = 'madrasah_drive_account_email';
const LS_AUTO_SYNC = 'madrasah_drive_auto_sync';

let accessToken: string | null = null;
let debounceTimer: ReturnType<typeof setTimeout> | null = null;

function readLocal(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeLocal(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Abaikan bila storage terbatas; sinkronisasi tetap jalan di sesi ini.
  }
}

function removeLocal(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Abaikan.
  }
}

export function getOrCreateDeviceId(): string {
  const existing = readLocal(LS_DEVICE_ID);
  if (existing) return existing;
  const id =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `device-${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
  writeLocal(LS_DEVICE_ID, id);
  return id;
}

function errorMessageOf(err: unknown): string {
  return err instanceof Error ? err.message : 'Terjadi kesalahan saat sinkronisasi Drive.';
}

export const useDriveSyncStore = create<DriveSyncState>()((set, get) => ({
  status: 'idle',
  accountEmail: null,
  lastSyncAt: null,
  lastLocalChangeAt: null,
  remoteModifiedTime: null,
  remoteFileName: null,
  folderName: null,
  usedAppFolder: false,
  conflict: null,
  errorMessage: null,
  autoSyncEnabled: true,

  initialize: () => {
    if (typeof window === 'undefined') return;
    const clientId = getDriveClientId();
    set({
      status: clientId ? 'signed-out' : 'not-configured',
      lastSyncAt: readLocal(LS_LAST_SYNC),
      accountEmail: readLocal(LS_EMAIL),
      autoSyncEnabled: readLocal(LS_AUTO_SYNC) !== 'false',
    });
  },

  signIn: async () => {
    const clientId = getDriveClientId();
    if (!clientId) {
      set({ status: 'not-configured', errorMessage: 'Client ID Google Drive belum diatur. Lihat panduan di docs/12_drive_cloud_sync.md.' });
      return;
    }
    set({ status: 'syncing', errorMessage: null });
    try {
      const token = await requestDriveAccessToken(clientId);
      accessToken = token;
      const client = new DriveClient(token);
      const about = await client.getAbout();
      writeLocal(LS_EMAIL, about.emailAddress);
      set({ status: 'signed-in', accountEmail: about.emailAddress });
    } catch (err) {
      accessToken = null;
      set({ status: 'signed-out', errorMessage: errorMessageOf(err) });
      throw err;
    }
  },

  signOut: () => {
    accessToken = null;
    set({ status: 'signed-out', accountEmail: null, errorMessage: null });
    removeLocal(LS_EMAIL);
  },

  setAutoSyncEnabled: (enabled) => {
    writeLocal(LS_AUTO_SYNC, enabled ? 'true' : 'false');
    set({ autoSyncEnabled: enabled });
  },

  markLocalChange: () => {
    const now = new Date().toISOString();
    set({ lastLocalChangeAt: now });
    if (!get().autoSyncEnabled) return;
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      void get().syncNow().catch(() => {
        // Gagal unggah otomatis tidak boleh mengganggu tulis lokal.
        // Pesan galat sudah disimpan di state oleh syncNow.
      });
    }, DRIVE_DEBOUNCE_MS);
  },

  syncNow: async () => {
    const state = get();
    if (state.status === 'syncing') return;
    if (!accessToken) {
      await get().signIn();
    }
    if (!accessToken) {
      set({ status: 'signed-out', errorMessage: 'Hubungkan Google Drive terlebih dahulu.' });
      return;
    }
    set({ status: 'syncing', errorMessage: null, conflict: null });
    try {
      const client = new DriveClient(accessToken);
      const { folder, usedAppFolder } = await client.ensureSyncFolder();
      const remote = await client.findBackupFile(folder.id);
      const localBackup = await exportUnifiedBackup();
      const decision = decideSyncAction({
        remoteExists: remote !== null,
        remoteModifiedTime: remote?.modifiedTime ?? null,
        localBackupTimestamp: localBackup.timestamp,
        lastSyncAt: get().lastSyncAt,
      });

      if (decision === 'up-to-date') {
        set({
          status: 'up-to-date',
          remoteModifiedTime: remote?.modifiedTime ?? null,
          remoteFileName: remote?.name ?? null,
          folderName: folder.name,
          usedAppFolder,
        });
        return;
      }

      if (decision === 'conflict') {
        set({
          status: 'conflict',
          remoteModifiedTime: remote?.modifiedTime ?? null,
          remoteFileName: remote?.name ?? null,
          folderName: folder.name,
          usedAppFolder,
          conflict: {
            localTimestamp: localBackup.timestamp,
            remoteTimestamp: remote?.modifiedTime ?? '',
            remoteFileName: remote?.name ?? '',
          },
        });
        return;
      }

      if (decision === 'download' && remote) {
        // Cadangkan data lokal KE DRIVE dulu sebelum memulihkan versi Drive.
        // Salinan lokal tersimpan sebagai berkas berversi, bukan ditimpa.
        const safetyEnvelope = buildDriveSyncEnvelope(localBackup, getOrCreateDeviceId());
        await client.uploadNewFile(folder.id, buildVersionedFileName(localBackup.timestamp), JSON.stringify(safetyEnvelope, null, 2));
        const remoteText = await client.downloadFile(remote.id);
        const envelope = parseDriveSyncEnvelope(remoteText);
        validateAndPreviewBackup(JSON.stringify(envelope.backup));
        await importUnifiedBackup(JSON.stringify(envelope.backup));
        const now = new Date().toISOString();
        writeLocal(LS_LAST_SYNC, now);
        writeLocal(LS_FILE_ID, remote.id);
        writeLocal(LS_FOLDER_ID, folder.id);
        writeLocal(LS_FOLDER_APP, usedAppFolder ? 'true' : 'false');
        set({
          status: 'up-to-date',
          lastSyncAt: now,
          remoteModifiedTime: remote.modifiedTime,
          remoteFileName: remote.name,
          folderName: folder.name,
          usedAppFolder,
        });
        return;
      }

      // upload / upload-first-time
      const envelope = buildDriveSyncEnvelope(localBackup, getOrCreateDeviceId());
      const content = JSON.stringify(envelope, null, 2);
      let saved: { id: string; modifiedTime: string; name: string };
      const existingFileId = readLocal(LS_FILE_ID);
      if (remote) {
        saved = await client.updateFile(remote.id, content);
      } else if (existingFileId) {
        saved = await client.updateFile(existingFileId, content);
      } else {
        saved = await client.uploadNewFile(folder.id, 'madrasah-backup-v2.json', content);
      }
      const now = new Date().toISOString();
      writeLocal(LS_LAST_SYNC, now);
      writeLocal(LS_FILE_ID, saved.id);
      writeLocal(LS_FOLDER_ID, folder.id);
      writeLocal(LS_FOLDER_APP, usedAppFolder ? 'true' : 'false');
      set({
        status: 'up-to-date',
        lastSyncAt: now,
        remoteModifiedTime: saved.modifiedTime,
        remoteFileName: saved.name,
        folderName: folder.name,
        usedAppFolder,
      });
    } catch (err) {
      const message = errorMessageOf(err);
      set({ status: accessToken ? 'signed-in' : 'signed-out', errorMessage: message });
      throw err;
    }
  },

  resolveConflictKeepLocal: async () => {
    const state = get();
    if (!accessToken || !state.conflict) {
      set({ errorMessage: 'Tidak ada konflik yang perlu diselesaikan.' });
      return;
    }
    set({ status: 'syncing', errorMessage: null });
    try {
      const client = new DriveClient(accessToken);
      const { folder, usedAppFolder } = await client.ensureSyncFolder();
      const remote = await client.findBackupFile(folder.id);
      if (remote) {
        // Simpan versi Drive sebagai salinan konflik sebelum ditimpa.
        const remoteText = await client.downloadFile(remote.id);
        await client.uploadNewFile(folder.id, buildConflictFileName(state.conflict.remoteTimestamp), remoteText);
      }
      const localBackup = await exportUnifiedBackup();
      const envelope = buildDriveSyncEnvelope(localBackup, getOrCreateDeviceId());
      const content = JSON.stringify(envelope, null, 2);
      const saved = remote
        ? await client.updateFile(remote.id, content)
        : await client.uploadNewFile(folder.id, 'madrasah-backup-v2.json', content);
      const now = new Date().toISOString();
      writeLocal(LS_LAST_SYNC, now);
      writeLocal(LS_FILE_ID, saved.id);
      writeLocal(LS_FOLDER_ID, folder.id);
      writeLocal(LS_FOLDER_APP, usedAppFolder ? 'true' : 'false');
      set({ status: 'up-to-date', lastSyncAt: now, conflict: null, remoteModifiedTime: saved.modifiedTime, remoteFileName: saved.name, folderName: folder.name, usedAppFolder });
    } catch (err) {
      set({ status: 'conflict', errorMessage: errorMessageOf(err) });
      throw err;
    }
  },

  resolveConflictKeepRemote: async () => {
    const state = get();
    if (!accessToken || !state.conflict) {
      set({ errorMessage: 'Tidak ada konflik yang perlu diselesaikan.' });
      return;
    }
    set({ status: 'syncing', errorMessage: null });
    try {
      const client = new DriveClient(accessToken);
      const { folder, usedAppFolder } = await client.ensureSyncFolder();
      const remote = await client.findBackupFile(folder.id);
      if (!remote) {
        set({ status: 'signed-in', conflict: null, errorMessage: 'Berkas di Drive tidak ditemukan lagi.' });
        return;
      }
      // Simpan versi lokal sebagai salinan konflik sebelum memulihkan versi Drive.
      const localBackup = await exportUnifiedBackup();
      const localEnvelope = buildDriveSyncEnvelope(localBackup, getOrCreateDeviceId());
      await client.uploadNewFile(folder.id, buildConflictFileName(localBackup.timestamp), JSON.stringify(localEnvelope, null, 2));
      const remoteText = await client.downloadFile(remote.id);
      const envelope = parseDriveSyncEnvelope(remoteText);
      validateAndPreviewBackup(JSON.stringify(envelope.backup));
      await importUnifiedBackup(JSON.stringify(envelope.backup));
      const now = new Date().toISOString();
      writeLocal(LS_LAST_SYNC, now);
      writeLocal(LS_FILE_ID, remote.id);
      writeLocal(LS_FOLDER_ID, folder.id);
      writeLocal(LS_FOLDER_APP, usedAppFolder ? 'true' : 'false');
      set({ status: 'up-to-date', lastSyncAt: now, conflict: null, remoteModifiedTime: remote.modifiedTime, remoteFileName: remote.name, folderName: folder.name, usedAppFolder });
    } catch (err) {
      set({ status: 'conflict', errorMessage: errorMessageOf(err) });
      throw err;
    }
  },

  clearError: () => set({ errorMessage: null }),
}));

/**
 * Pengamat tulis lokal: setiap kali IndexedDB mencatat tulis baru,
 * beri tahu store Drive agar unggah otomatis terjadwal (debounce).
 * Dipanggil sekali dari App. Tidak pernah memblokir tulis lokal.
 */
export function useDriveSyncWatcher(): void {
  useEffect(() => {
    useDriveSyncStore.getState().initialize();
    const unsubscribe = useSyncStateStore.subscribe((state) => {
      if (state.status === 'saved') {
        useDriveSyncStore.getState().markLocalChange();
      }
    });
    return () => {
      unsubscribe();
      if (debounceTimer) clearTimeout(debounceTimer);
    };
  }, []);
}
