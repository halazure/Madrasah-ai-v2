import { DRIVE_FILE_NAME, DRIVE_FOLDER_NAME, DRIVE_MIME_TYPE, DRIVE_SCOPE } from '../utils/driveSync';

/**
 * Klien Google Drive — hanya `fetch` + Google Identity Services (GIS),
 * tanpa dependensi npm baru dan tanpa backend baru.
 *
 * - Scope: `drive.file` saja. Aplikasi hanya dapat melihat berkas/folder
 *   yang ia buat atau yang dibuka dengannya. Folder "02 Madrasah" yang
 *   dibuat tangan di Drive belum tentu terlihat; bila tidak ditemukan,
 *   aplikasi membuat folder sendiri bernama "Madrasah — Cloud Sync"
 *   dan memakainya (lihat `ensureSyncFolder`). Batasan ini didokumentasikan
 *   di docs/12_drive_cloud_sync.md dan ditampilkan di Pengaturan.
 * - Client ID OAuth dibaca dari `VITE_GOOGLE_DRIVE_CLIENT_ID` (env build,
 *   bukan rahasia yang di-commit). Tanpa client ID, sinkronisasi tidak
 *   dapat dimulai dan UI menampilkan panduan penyiapan.
 * - Access token hanya disimpan di memori (di store), tidak pernah
 *   ditulis ke localStorage/IndexedDB dan tidak pernah dikirim ke server
 *   Madrasah. Token diminta ulang lewat GIS bila kedaluwarsa (401).
 */

export const GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';
export const DRIVE_APP_FOLDER_NAME = 'Madrasah — Cloud Sync';

export interface DriveFileMetadata {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime: string;
  size?: string;
}

export interface DriveUser {
  emailAddress: string;
  displayName: string;
}

interface GoogleTokenResponse {
  access_token?: string;
  error?: string;
  error_description?: string;
}

interface GoogleTokenClient {
  requestAccessToken: (overrides?: { prompt?: string }) => void;
}

interface GoogleAccounts {
  oauth2: {
    initTokenClient: (config: {
      client_id: string;
      scope: string;
      callback: (response: GoogleTokenResponse) => void;
      error_callback?: (error: { type: string; message?: string }) => void;
    }) => GoogleTokenClient;
  };
}

interface WindowWithGoogle {
  google?: { accounts: GoogleAccounts };
}

export function getDriveClientId(): string {
  const raw = import.meta.env.VITE_GOOGLE_DRIVE_CLIENT_ID as string | undefined;
  return typeof raw === 'string' ? raw.trim() : '';
}

let gisLoadPromise: Promise<void> | null = null;

export function loadGisScript(): Promise<void> {
  if (gisLoadPromise) return gisLoadPromise;
  gisLoadPromise = new Promise<void>((resolve, reject) => {
    if (typeof window === 'undefined') {
      reject(new Error('Google Identity Services hanya tersedia di peramban.'));
      return;
    }
    const win = window as unknown as WindowWithGoogle;
    if (win.google?.accounts?.oauth2) {
      resolve();
      return;
    }
    const existing = document.querySelector(`script[src="${GIS_SCRIPT_URL}"]`);
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('Gagal memuat Google Identity Services. Periksa koneksi internet.')), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = GIS_SCRIPT_URL;
    script.async = true;
    script.defer = true;
    const timeout = window.setTimeout(() => {
      reject(new Error('Memuat Google Identity Services kehabisan waktu. Periksa koneksi internet.'));
    }, 15_000);
    script.onload = () => {
      window.clearTimeout(timeout);
      resolve();
    };
    script.onerror = () => {
      window.clearTimeout(timeout);
      reject(new Error('Gagal memuat Google Identity Services. Periksa koneksi internet.'));
    };
    document.head.appendChild(script);
  });
  gisLoadPromise.catch(() => {
    gisLoadPromise = null;
  });
  return gisLoadPromise;
}

export async function requestDriveAccessToken(clientId: string): Promise<string> {
  if (!clientId) {
    throw new Error('Client ID Google Drive belum diatur. Atur VITE_GOOGLE_DRIVE_CLIENT_ID di konfigurasi deployment (gratis, tanpa billing).');
  }
  await loadGisScript();
  const win = window as unknown as WindowWithGoogle;
  const accounts = win.google?.accounts;
  if (!accounts) {
    throw new Error('Google Identity Services tidak tersedia di peramban ini.');
  }
  return new Promise<string>((resolve, reject) => {
    let settled = false;
    const client = accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: DRIVE_SCOPE,
      callback: (response) => {
        if (settled) return;
        settled = true;
        if (response.access_token) {
          resolve(response.access_token);
        } else {
          reject(new Error(response.error_description || response.error || 'Google menolak permintaan akses Drive.'));
        }
      },
      error_callback: (error) => {
        if (settled) return;
        settled = true;
        reject(new Error(error.message || 'Gagal meminta akses Google Drive.'));
      },
    });
    client.requestAccessToken({ prompt: '' });
  });
}

function escapeDriveQuery(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

export class DriveClient {
  private readonly accessToken: string;

  constructor(accessToken: string) {
    if (!accessToken) throw new Error('Access token Google Drive wajib diisi.');
    this.accessToken = accessToken;
  }

  private async requestJson<T>(url: string, init: RequestInit): Promise<T> {
    const response = await fetch(url, {
      ...init,
      headers: {
        Authorization: `Bearer ${this.accessToken}`,
        ...(init.headers ?? {}),
      },
    });
    if (response.status === 401) {
      throw new Error('Akses Google Drive kedaluwarsa. Silakan hubungkan ulang Google Drive di Pengaturan.');
    }
    if (!response.ok) {
      const text = await response.text().catch(() => '');
      throw new Error(`Google Drive menolak permintaan (HTTP ${response.status}). ${text.slice(0, 200)}`.trim());
    }
    return (await response.json()) as T;
  }

  async getAbout(): Promise<DriveUser> {
    const data = await this.requestJson<{ user: DriveUser }>(
      'https://www.googleapis.com/drive/v3/about?fields=user',
      { method: 'GET' }
    );
    return data.user;
  }

  async listFiles(query: string): Promise<DriveFileMetadata[]> {
    const params = new URLSearchParams({
      q: query,
      fields: 'files(id,name,mimeType,modifiedTime,size)',
      pageSize: '10',
      spaces: 'drive',
    });
    const data = await this.requestJson<{ files?: DriveFileMetadata[] }>(
      `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
      { method: 'GET' }
    );
    return data.files ?? [];
  }

  async findFolderByName(name: string): Promise<DriveFileMetadata | null> {
    const files = await this.listFiles(
      `name = '${escapeDriveQuery(name)}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`
    );
    return files[0] ?? null;
  }

  async createFolder(name: string): Promise<DriveFileMetadata> {
    return this.requestJson<DriveFileMetadata>('https://www.googleapis.com/drive/v3/files?fields=id,name,mimeType,modifiedTime', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, mimeType: 'application/vnd.google-apps.folder' }),
    });
  }

  /**
   * Cari folder sinkronisasi: coba "02 Madrasah" dulu; bila tidak
   * ditemukan (wajar dengan scope `drive.file` — folder buatan tangan
   * belum tentu terlihat aplikasi), pakai/buat folder aplikasi
   * "Madrasah — Cloud Sync". Mengembalikan folder yang dipakai beserta
   * penanda apakah itu folder "02 Madrasah" atau folder aplikasi.
   */
  async ensureSyncFolder(): Promise<{ folder: DriveFileMetadata; usedAppFolder: boolean }> {
    const existing = await this.findFolderByName(DRIVE_FOLDER_NAME);
    if (existing) return { folder: existing, usedAppFolder: false };
    const appFolder = await this.findFolderByName(DRIVE_APP_FOLDER_NAME);
    if (appFolder) return { folder: appFolder, usedAppFolder: true };
    const created = await this.createFolder(DRIVE_APP_FOLDER_NAME);
    return { folder: created, usedAppFolder: true };
  }

  async findBackupFile(folderId: string): Promise<DriveFileMetadata | null> {
    const files = await this.listFiles(
      `name = '${escapeDriveQuery(DRIVE_FILE_NAME)}' and '${escapeDriveQuery(folderId)}' in parents and trashed = false`
    );
    return files[0] ?? null;
  }

  async downloadFile(fileId: string): Promise<string> {
    const response = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`, {
      headers: { Authorization: `Bearer ${this.accessToken}` },
    });
    if (response.status === 401) {
      throw new Error('Akses Google Drive kedaluwarsa. Silakan hubungkan ulang Google Drive di Pengaturan.');
    }
    if (!response.ok) {
      throw new Error(`Gagal mengunduh berkas dari Google Drive (HTTP ${response.status}).`);
    }
    return response.text();
  }

  async uploadNewFile(folderId: string, name: string, content: string): Promise<DriveFileMetadata> {
    const metadata = { name, mimeType: DRIVE_MIME_TYPE, parents: [folderId] };
    const form = new FormData();
    form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
    form.append('file', new Blob([content], { type: DRIVE_MIME_TYPE }));
    const response = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,modifiedTime', {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.accessToken}` },
      body: form,
    });
    if (response.status === 401) {
      throw new Error('Akses Google Drive kedaluwarsa. Silakan hubungkan ulang Google Drive di Pengaturan.');
    }
    if (!response.ok) {
      throw new Error(`Gagal mengunggah berkas ke Google Drive (HTTP ${response.status}).`);
    }
    return (await response.json()) as DriveFileMetadata;
  }

  async updateFile(fileId: string, content: string): Promise<DriveFileMetadata> {
    const response = await fetch(
      `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(fileId)}?uploadType=media&fields=id,name,mimeType,modifiedTime`,
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${this.accessToken}`,
          'Content-Type': DRIVE_MIME_TYPE,
        },
        body: content,
      }
    );
    if (response.status === 401) {
      throw new Error('Akses Google Drive kedaluwarsa. Silakan hubungkan ulang Google Drive di Pengaturan.');
    }
    if (!response.ok) {
      throw new Error(`Gagal memperbarui berkas di Google Drive (HTTP ${response.status}).`);
    }
    return (await response.json()) as DriveFileMetadata;
  }
}
