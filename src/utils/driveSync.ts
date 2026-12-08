import type { UnifiedBackupPayload } from '../store/indexedDbStorage';

/**
 * Sinkronisasi cloud Google Drive — logika murni (tanpa peramban, tanpa
 * jaringan) sehingga dapat diuji dengan `node:test`.
 *
 * Prinsip (lihat docs/12_drive_cloud_sync.md):
 * - Local-first: IndexedDB di perangkat tetap sumber kebenaran. Drive hanya
 *   salinan cloud dari backup terpadu JSON v2 (`exportUnifiedBackup`).
 * - Scope Drive seminimal mungkin: `drive.file` — aplikasi hanya dapat
 *   melihat berkas yang ia buat sendiri, bukan seluruh Drive pengguna.
 * - Tidak ada penimpaan diam-diam: bila lokal dan Drive sama-sama berubah
 *   sejak sinkronisasi terakhir, hasilnya `conflict` dan pengguna memilih
 *   secara eksplisit setelah cadangan lokal dibuat.
 * - Tidak ada rahasia di sini: client ID OAuth dibaca dari
 *   `VITE_GOOGLE_DRIVE_CLIENT_ID` di lapisan klien (`src/lib/driveClient.ts`),
 *   bukan dari berkas ini.
 */

export const DRIVE_SYNC_FORMAT = 'madrasah-drive-sync-v1';
export const DRIVE_SYNC_VERSION = 1;
export const DRIVE_FILE_NAME = 'madrasah-backup-v2.json';
export const DRIVE_FOLDER_NAME = '02 Madrasah';
export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
export const DRIVE_MIME_TYPE = 'application/json';
/** Jeda debounce unggah otomatis setelah tulis lokal (ms). */
export const DRIVE_DEBOUNCE_MS = 30_000;

export interface DriveSyncEnvelope {
  _madrasah_drive_sync: true;
  format: typeof DRIVE_SYNC_FORMAT;
  version: typeof DRIVE_SYNC_VERSION;
  timestamp: string;
  deviceId: string;
  deviceLabel?: string;
  backup: UnifiedBackupPayload;
}

export type SyncDecision = 'upload-first-time' | 'upload' | 'download' | 'up-to-date' | 'conflict';

export function isValidIsoTimestamp(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0) return false;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed);
}

function toTime(value: string | null): number | null {
  if (!value) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function buildDriveSyncEnvelope(
  backup: UnifiedBackupPayload,
  deviceId: string,
  deviceLabel?: string
): DriveSyncEnvelope {
  if (!deviceId || deviceId.trim().length === 0) {
    throw new Error('Device ID wajib diisi untuk amplop sinkronisasi Drive.');
  }
  if (!backup || backup._madrasah_backup !== true || backup.version !== 2) {
    throw new Error('Backup terpadu v2 yang valid wajib disertakan dalam amplop sinkronisasi Drive.');
  }
  return {
    _madrasah_drive_sync: true,
    format: DRIVE_SYNC_FORMAT,
    version: DRIVE_SYNC_VERSION,
    timestamp: backup.timestamp,
    deviceId,
    ...(deviceLabel ? { deviceLabel } : {}),
    backup,
  };
}

export function parseDriveSyncEnvelope(raw: unknown): DriveSyncEnvelope {
  const parsed: unknown = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Format berkas sinkronisasi Drive tidak dikenali.');
  }
  const obj = parsed as Record<string, unknown>;
  if (obj._madrasah_drive_sync !== true || obj.format !== DRIVE_SYNC_FORMAT) {
    throw new Error('Berkas ini bukan amplop sinkronisasi Drive Madrasah.');
  }
  if (obj.version !== DRIVE_SYNC_VERSION) {
    throw new Error('Versi amplop sinkronisasi Drive tidak didukung aplikasi ini.');
  }
  if (!isValidIsoTimestamp(obj.timestamp)) {
    throw new Error('Amplop sinkronisasi Drive tidak memiliki stempel waktu yang valid.');
  }
  if (typeof obj.deviceId !== 'string' || obj.deviceId.trim().length === 0) {
    throw new Error('Amplop sinkronisasi Drive tidak memiliki device ID.');
  }
  const backup = obj.backup as Record<string, unknown> | undefined;
  if (!backup || backup._madrasah_backup !== true || backup.version !== 2) {
    throw new Error('Amplop sinkronisasi Drive tidak memuat backup terpadu v2 yang valid.');
  }
  return parsed as DriveSyncEnvelope;
}

/**
 * Nama berkas berversi berdasarkan stempel waktu, contoh:
 * `madrasah-backup-v2-2026-12-09.json`.
 */
export function buildVersionedFileName(timestamp: string): string {
  const date = isValidIsoTimestamp(timestamp) ? timestamp.slice(0, 10) : 'tanpa-tanggal';
  return `madrasah-backup-v2-${date}.json`;
}

/**
 * Nama salinan konflik, contoh:
 * `madrasah-backup-v2-konflik-2026-12-09T06-05-00.json`.
 * Salinan konflik tidak pernah menimpa berkas utama.
 */
export function buildConflictFileName(timestamp: string): string {
  const safe = isValidIsoTimestamp(timestamp)
    ? timestamp.replace(/[:.]/g, '-').replace('Z', '')
    : 'tanpa-tanggal';
  return `madrasah-backup-v2-konflik-${safe}.json`;
}

export interface SyncDecisionInput {
  /** Apakah berkas sudah ada di Drive. */
  remoteExists: boolean;
  /** `modifiedTime` berkas di Drive (ISO), atau null bila tidak ada. */
  remoteModifiedTime: string | null;
  /** Stempel waktu backup lokal terakhir (ISO), atau null bila belum ada. */
  localBackupTimestamp: string | null;
  /** Stempel waktu sinkronisasi terakhir yang berhasil (ISO), atau null. */
  lastSyncAt: string | null;
}

export function decideSyncAction(input: SyncDecisionInput): SyncDecision {
  const { remoteExists, remoteModifiedTime, localBackupTimestamp, lastSyncAt } = input;
  if (!remoteExists) return 'upload-first-time';
  if (remoteModifiedTime !== null && !isValidIsoTimestamp(remoteModifiedTime)) {
    throw new Error('Waktu modifikasi berkas di Drive tidak valid.');
  }
  if (localBackupTimestamp !== null && !isValidIsoTimestamp(localBackupTimestamp)) {
    throw new Error('Stempel waktu backup lokal tidak valid.');
  }
  if (lastSyncAt !== null && !isValidIsoTimestamp(lastSyncAt)) {
    throw new Error('Stempel waktu sinkronisasi terakhir tidak valid.');
  }

  const remoteTime = toTime(remoteModifiedTime);
  const localTime = toTime(localBackupTimestamp);
  const lastSyncTime = toTime(lastSyncAt);

  if (lastSyncTime !== null) {
    const localChanged = localTime !== null && localTime > lastSyncTime;
    const remoteChanged = remoteTime !== null && remoteTime > lastSyncTime;
    if (localChanged && remoteChanged) return 'conflict';
    if (remoteChanged) return 'download';
    if (localChanged) return 'upload';
    return 'up-to-date';
  }

  // Belum pernah sinkron: bandingkan langsung stempel waktu kedua sisi.
  if (remoteTime !== null && localTime !== null) {
    if (localTime > remoteTime) return 'upload';
    if (remoteTime > localTime) return 'download';
    return 'up-to-date';
  }
  if (remoteTime !== null) return 'download';
  if (localTime !== null) return 'upload';
  return 'up-to-date';
}
