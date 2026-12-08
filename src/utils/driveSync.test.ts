import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DRIVE_FILE_NAME,
  DRIVE_FOLDER_NAME,
  DRIVE_MIME_TYPE,
  DRIVE_SCOPE,
  buildConflictFileName,
  buildDriveSyncEnvelope,
  buildVersionedFileName,
  decideSyncAction,
  parseDriveSyncEnvelope,
} from './driveSync';
import type { UnifiedBackupPayload } from '../store/indexedDbStorage';

function makeBackup(timestamp: string): UnifiedBackupPayload {
  return {
    _madrasah_backup: true,
    format: 'madrasah-local-v2',
    version: 2,
    timestamp,
    summary: { notes: 0, books: 0, drafts: 0, concepts: 0, projects: 0, paths: 0, flashcards: 0, relations: 0 },
    stores: {},
    preferences: {},
  };
}

test('Drive sync constants use the least-privilege scope and the agreed file/folder names', () => {
  assert.equal(DRIVE_SCOPE, 'https://www.googleapis.com/auth/drive.file');
  assert.equal(DRIVE_FILE_NAME, 'madrasah-backup-v2.json');
  assert.equal(DRIVE_FOLDER_NAME, '02 Madrasah');
  assert.equal(DRIVE_MIME_TYPE, 'application/json');
});

test('envelope round-trips through JSON and rejects non-Madrasah payloads', () => {
  const envelope = buildDriveSyncEnvelope(makeBackup('2026-12-09T06:05:00.000Z'), 'device-1', 'HP Egi');
  const parsed = parseDriveSyncEnvelope(JSON.stringify(envelope));
  assert.equal(parsed.format, 'madrasah-drive-sync-v1');
  assert.equal(parsed.version, 1);
  assert.equal(parsed.deviceId, 'device-1');
  assert.equal(parsed.backup.version, 2);
  assert.throws(() => parseDriveSyncEnvelope('not json'), /not valid JSON/);
  assert.throws(
    () => parseDriveSyncEnvelope(JSON.stringify({ format: 'other', version: 1 })),
    /bukan amplop sinkronisasi Drive/
  );
  assert.throws(
    () => buildDriveSyncEnvelope(makeBackup('2026-12-09T06:05:00.000Z'), ''),
    /Device ID wajib/
  );
});

test('versioned and conflict file names never overwrite the main backup file', () => {
  assert.equal(buildVersionedFileName('2026-12-09T06:05:00.000Z'), 'madrasah-backup-v2-2026-12-09.json');
  const conflict = buildConflictFileName('2026-12-09T06:05:00.000Z');
  assert.equal(conflict, 'madrasah-backup-v2-konflik-2026-12-09T06-05-00-000.json');
  assert.notEqual(conflict, DRIVE_FILE_NAME);
  assert.ok(!conflict.includes(':'));
});

test('decideSyncAction: first upload when Drive has no file', () => {
  assert.equal(
    decideSyncAction({ remoteExists: false, remoteModifiedTime: null, localBackupTimestamp: '2026-12-09T06:00:00.000Z', lastSyncAt: null }),
    'upload-first-time'
  );
});

test('decideSyncAction: conflict when both sides changed since last sync', () => {
  assert.equal(
    decideSyncAction({
      remoteExists: true,
      remoteModifiedTime: '2026-12-09T07:00:00.000Z',
      localBackupTimestamp: '2026-12-09T08:00:00.000Z',
      lastSyncAt: '2026-12-09T06:00:00.000Z',
    }),
    'conflict'
  );
  // Only remote changed -> download; only local changed -> upload.
  assert.equal(
    decideSyncAction({
      remoteExists: true,
      remoteModifiedTime: '2026-12-09T07:00:00.000Z',
      localBackupTimestamp: '2026-12-09T05:00:00.000Z',
      lastSyncAt: '2026-12-09T06:00:00.000Z',
    }),
    'download'
  );
  assert.equal(
    decideSyncAction({
      remoteExists: true,
      remoteModifiedTime: '2026-12-09T05:00:00.000Z',
      localBackupTimestamp: '2026-12-09T08:00:00.000Z',
      lastSyncAt: '2026-12-09T06:00:00.000Z',
    }),
    'upload'
  );
  // Neither changed since last sync -> up-to-date, never a silent overwrite.
  assert.equal(
    decideSyncAction({
      remoteExists: true,
      remoteModifiedTime: '2026-12-09T05:00:00.000Z',
      localBackupTimestamp: '2026-12-09T05:00:00.000Z',
      lastSyncAt: '2026-12-09T06:00:00.000Z',
    }),
    'up-to-date'
  );
});

test('decideSyncAction: without a last sync, the newer side wins', () => {
  assert.equal(
    decideSyncAction({
      remoteExists: true,
      remoteModifiedTime: '2026-12-09T05:00:00.000Z',
      localBackupTimestamp: '2026-12-09T08:00:00.000Z',
      lastSyncAt: null,
    }),
    'upload'
  );
  assert.equal(
    decideSyncAction({
      remoteExists: true,
      remoteModifiedTime: '2026-12-09T09:00:00.000Z',
      localBackupTimestamp: '2026-12-09T08:00:00.000Z',
      lastSyncAt: null,
    }),
    'download'
  );
  assert.throws(
    () =>
      decideSyncAction({
        remoteExists: true,
        remoteModifiedTime: 'bukan-tanggal',
        localBackupTimestamp: null,
        lastSyncAt: null,
      }),
    /Waktu modifikasi berkas di Drive tidak valid/
  );
});
