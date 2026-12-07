import type { Company, Item, MetalRate, Party, Voucher } from '../types/erp';

export const DRIVE_BACKUP_FILENAME = 'SwarnaLedger_Encrypted_Backup.swarna.json';
const PBKDF2_ITERATIONS = 250000;

export interface BackupSnapshotPayload {
  version: number;
  exportedAt: string;
  ownerEmail: string;
  company: Company;
  parties: Party[];
  items: Item[];
  rates: MetalRate[];
  vouchers: Voucher[];
}

export interface EncryptedBackupEnvelope {
  format: 'SWARNALEDGER_ENCRYPTED_BACKUP';
  version: 1;
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  cipher: 'AES-256-GCM';
  salt: string;
  iv: string;
  ciphertext: string;
  updatedAt: string;
  ownerEmail: string;
}

export interface DriveFileMeta {
  id: string;
  name: string;
  modifiedTime?: string;
  size?: string;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function deriveAesKey(
  password: string,
  salt: Uint8Array,
  iterations: number,
  usages: KeyUsage[]
): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    enc.encode(password),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as unknown as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    usages
  );
}

export async function encryptBackupPayload(
  payload: BackupSnapshotPayload,
  password: string
): Promise<EncryptedBackupEnvelope> {
  if (!password || password.length < 6) {
    throw new Error('Backup password must be at least 6 characters.');
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const aesKey = await deriveAesKey(password, salt, PBKDF2_ITERATIONS, ['encrypt']);
  const encoded = new TextEncoder().encode(JSON.stringify(payload));
  const cipherBuffer = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as unknown as BufferSource },
    aesKey,
    encoded
  );
  return {
    format: 'SWARNALEDGER_ENCRYPTED_BACKUP',
    version: 1,
    kdf: 'PBKDF2-SHA256',
    iterations: PBKDF2_ITERATIONS,
    cipher: 'AES-256-GCM',
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(cipherBuffer)),
    updatedAt: payload.exportedAt,
    ownerEmail: payload.ownerEmail,
  };
}

export async function decryptBackupEnvelope(
  envelope: EncryptedBackupEnvelope,
  password: string
): Promise<BackupSnapshotPayload> {
  if (
    !envelope ||
    envelope.format !== 'SWARNALEDGER_ENCRYPTED_BACKUP' ||
    !envelope.salt ||
    !envelope.iv ||
    !envelope.ciphertext
  ) {
    throw new Error('Invalid or corrupted SwarnaLedger backup file.');
  }
  const salt = base64ToBytes(envelope.salt);
  const iv = base64ToBytes(envelope.iv);
  const ciphertext = base64ToBytes(envelope.ciphertext);
  const iterations = Math.max(100000, Number(envelope.iterations) || PBKDF2_ITERATIONS);

  try {
    const aesKey = await deriveAesKey(password, salt, iterations, ['decrypt']);
    const plainBuffer = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as unknown as BufferSource },
      aesKey,
      ciphertext as unknown as BufferSource
    );
    const decoded = new TextDecoder().decode(plainBuffer);
    const parsed = JSON.parse(decoded) as BackupSnapshotPayload;
    if (!parsed || !parsed.company || !Array.isArray(parsed.vouchers)) {
      throw new Error('Backup content structure is invalid.');
    }
    return parsed;
  } catch {
    throw new Error('Incorrect backup password. Please enter the separate Drive backup password.');
  }
}

async function parseDriveError(res: Response): Promise<string> {
  if (res.status === 401) {
    return 'Google Drive session expired. Please reconnect Google Drive.';
  }
  if (res.status === 403) {
    return 'Google Drive permission denied. Please reconnect with Drive access.';
  }
  try {
    const data = await res.json();
    return data?.error?.message || `Google Drive API error (${res.status})`;
  } catch {
    return `Google Drive API error (${res.status})`;
  }
}

export async function findBackupFileOnDrive(accessToken: string): Promise<DriveFileMeta | null> {
  const q = encodeURIComponent(`name='${DRIVE_BACKUP_FILENAME}' and trashed=false`);
  const url = `https://www.googleapis.com/drive/v3/files?q=${q}&spaces=drive&fields=files(id,name,modifiedTime,size)&orderBy=modifiedTime desc&pageSize=5`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    throw new Error(await parseDriveError(res));
  }
  const data = (await res.json()) as { files?: DriveFileMeta[] };
  return data.files && data.files.length > 0 ? data.files[0] : null;
}

export async function uploadEncryptedBackupToDrive(
  accessToken: string,
  payload: BackupSnapshotPayload,
  password: string,
  knownFileId?: string | null
): Promise<DriveFileMeta> {
  const envelope = await encryptBackupPayload(payload, password);
  const bodyString = JSON.stringify(envelope);

  let targetFileId = knownFileId || null;
  if (!targetFileId) {
    const existing = await findBackupFileOnDrive(accessToken);
    targetFileId = existing?.id || null;
  }

  if (targetFileId) {
    const res = await fetch(
      `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(
        targetFileId
      )}?uploadType=media&fields=id,name,modifiedTime,size`,
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: bodyString,
      }
    );
    if (!res.ok) {
      throw new Error(await parseDriveError(res));
    }
    return (await res.json()) as DriveFileMeta;
  }

  // Create new file via multipart upload
  const boundary = `swarna_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const metadata = {
    name: DRIVE_BACKUP_FILENAME,
    mimeType: 'application/json',
    description: 'SwarnaLedger ERP AES-256 Password-Protected Backup',
  };
  const multipartBody = [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    JSON.stringify(metadata),
    `--${boundary}`,
    'Content-Type: application/json',
    '',
    bodyString,
    `--${boundary}--`,
  ].join('\r\n');

  const res = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,modifiedTime,size',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: multipartBody,
    }
  );
  if (!res.ok) {
    throw new Error(await parseDriveError(res));
  }
  return (await res.json()) as DriveFileMeta;
}

export async function downloadEncryptedBackupFromDrive(accessToken: string): Promise<{
  meta: DriveFileMeta;
  envelope: EncryptedBackupEnvelope;
} | null> {
  const meta = await findBackupFileOnDrive(accessToken);
  if (!meta) return null;

  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(meta.id)}?alt=media`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  if (!res.ok) {
    throw new Error(await parseDriveError(res));
  }
  const envelope = (await res.json()) as EncryptedBackupEnvelope;
  return { meta, envelope };
}

export async function deleteBackupFileFromDrive(
  accessToken: string,
  fileId: string
): Promise<void> {
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`,
    {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  if (!res.ok && res.status !== 404) {
    throw new Error(await parseDriveError(res));
  }
}

export async function uploadBillPdfToDrive(
  accessToken: string,
  pdfBlob: Blob,
  filename: string
): Promise<{ fileId: string; viewUrl: string }> {
  const metadata = {
    name: filename,
    mimeType: 'application/pdf',
    description: 'SwarnaLedger Customer Bill PDF',
  };

  const form = new FormData();
  form.append(
    'metadata',
    new Blob([JSON.stringify(metadata)], { type: 'application/json; charset=UTF-8' })
  );
  form.append('file', pdfBlob, filename);

  const uploadRes = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      body: form,
    }
  );
  if (!uploadRes.ok) {
    throw new Error(await parseDriveError(uploadRes));
  }
  const uploaded = (await uploadRes.json()) as { id: string; webViewLink?: string };

  // Grant view-only link access on this specific bill PDF so customer can open it directly from WhatsApp
  const permRes = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(uploaded.id)}/permissions`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ role: 'reader', type: 'anyone' }),
    }
  );
  if (!permRes.ok) {
    throw new Error(await parseDriveError(permRes));
  }

  return {
    fileId: uploaded.id,
    viewUrl: uploaded.webViewLink || `https://drive.google.com/file/d/${uploaded.id}/view`,
  };
}
