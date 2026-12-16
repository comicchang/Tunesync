import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

let cachedKey: Buffer | null = null;

function deriveKey(secret: string): Buffer {
  return crypto.createHash('sha256').update(secret).digest();
}

export function initMasterKey(dataDir: string): Buffer {
  if (cachedKey) return cachedKey;

  const envKey = process.env.TUNESYNC_MASTER_KEY;
  if (envKey && envKey.trim().length > 0) {
    cachedKey = deriveKey(envKey.trim());
    return cachedKey;
  }

  fs.mkdirSync(dataDir, { recursive: true });
  const keyPath = path.join(dataDir, '.master.key');
  if (fs.existsSync(keyPath)) {
    const existing = fs.readFileSync(keyPath, 'utf8').trim();
    cachedKey = deriveKey(existing);
    return cachedKey;
  }

  const generated = crypto.randomBytes(32).toString('hex');
  // Restrict master key permissions strictly (0600 by default, at most 0640 when UMASK is configured for NAS group backups)
  const keyMode = process.env.UMASK && process.env.UMASK.trim().length > 0 ? 0o640 : 0o600;
  fs.writeFileSync(keyPath, generated, { mode: keyMode });
  try {
    fs.chmodSync(keyPath, keyMode);
  } catch {
    // Ignore chmod failures on filesystems that do not support POSIX permissions
  }
  cachedKey = deriveKey(generated);
  return cachedKey;
}

export function encryptJson(data: unknown, dataDir: string): string {
  const key = initMasterKey(dataDir);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = JSON.stringify(data);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]).toString('base64');
}

export function decryptJson<T>(payload: string, dataDir: string): T {
  const key = initMasterKey(dataDir);
  const raw = Buffer.from(payload, 'base64');
  if (raw.length < 28) {
    throw new Error('Invalid encrypted payload');
  }
  const iv = raw.subarray(0, 12);
  const tag = raw.subarray(12, 28);
  const ciphertext = raw.subarray(28);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv, { authTagLength: 16 });
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  return JSON.parse(decrypted) as T;
}
