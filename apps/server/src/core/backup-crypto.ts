import crypto from 'node:crypto';
import {
  TunesyncBackupPayloadSchema,
  TunesyncEncryptedBackupSchema,
  type TunesyncBackupPayload,
  type TunesyncEncryptedBackup,
} from '@tunesync/shared';

function scryptAsync(
  password: string,
  salt: Buffer,
  keylen: number,
  options: crypto.ScryptOptions,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, keylen, options, (err, derivedKey) => {
      if (err) reject(err);
      else resolve(derivedKey);
    });
  });
}

const DEFAULT_SCRYPT_N = 16384;
const DEFAULT_SCRYPT_R = 8;
const DEFAULT_SCRYPT_P = 1;
const KEY_LEN = 32;
const SALT_BYTES = 16;
const IV_BYTES = 12;
const AUTH_TAG_BYTES = 16;
const MIN_PASSPHRASE_LENGTH = 6;
const MAX_SCRYPT_N = 65536;
const MIN_SCRYPT_N = 1024;
const MAX_SCRYPT_R = 16;
const MAX_SCRYPT_P = 8;
const MAX_SCRYPT_MEMORY_BYTES = 128 * 1024 * 1024;

function isPowerOfTwo(n: number): boolean {
  return n > 0 && (n & (n - 1)) === 0;
}

export function encryptBackupPayload(
  payload: TunesyncBackupPayload,
  passphrase: string,
): TunesyncEncryptedBackup {
  if (typeof passphrase !== 'string' || passphrase.length < MIN_PASSPHRASE_LENGTH) {
    throw new Error(`加密口令至少需要 ${MIN_PASSPHRASE_LENGTH} 位字符`);
  }

  const salt = crypto.randomBytes(SALT_BYTES);
  const iv = crypto.randomBytes(IV_BYTES);
  const key = crypto.scryptSync(passphrase, salt, KEY_LEN, {
    N: DEFAULT_SCRYPT_N,
    r: DEFAULT_SCRYPT_R,
    p: DEFAULT_SCRYPT_P,
    maxmem: MAX_SCRYPT_MEMORY_BYTES,
  });

  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = JSON.stringify(payload);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return {
    format: 'tunesync-backup-encrypted',
    version: 1,
    algorithm: 'aes-256-gcm',
    kdf: 'scrypt',
    kdfParams: {
      N: DEFAULT_SCRYPT_N,
      r: DEFAULT_SCRYPT_R,
      p: DEFAULT_SCRYPT_P,
      keyLen: KEY_LEN,
    },
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64'),
    ciphertext: ciphertext.toString('base64'),
    exportedAt: payload.exportedAt,
    includeCredentials: Boolean(payload.includeCredentials),
    summary: {
      accounts: payload.accounts.length,
      rules: payload.rules.length,
      mappings: payload.mappings.length,
      snapshots: payload.snapshots.length,
      reviews: payload.reviews.length,
      trackCache: payload.trackCatalogCache.length,
    },
  };
}

export function decryptBackupPayload(
  envelope: TunesyncEncryptedBackup,
  passphrase: string,
): TunesyncBackupPayload {
  if (typeof passphrase !== 'string' || passphrase.length === 0) {
    throw new Error('请输入备份解密口令');
  }

  const parsedEnvelope = TunesyncEncryptedBackupSchema.safeParse(envelope);
  if (!parsedEnvelope.success) {
    throw new Error('加密备份文件格式无效或版本不兼容');
  }

  const data = parsedEnvelope.data;
  const { N, r, p, keyLen } = data.kdfParams;

  if (
    keyLen !== KEY_LEN ||
    N < MIN_SCRYPT_N ||
    N > MAX_SCRYPT_N ||
    !isPowerOfTwo(N) ||
    r < 1 ||
    r > MAX_SCRYPT_R ||
    p < 1 ||
    p > MAX_SCRYPT_P ||
    128 * N * r > MAX_SCRYPT_MEMORY_BYTES / 2
  ) {
    throw new Error('加密备份参数超出安全范围，拒绝解密');
  }

  const salt = Buffer.from(data.salt, 'base64');
  const iv = Buffer.from(data.iv, 'base64');
  const authTag = Buffer.from(data.authTag, 'base64');
  const ciphertext = Buffer.from(data.ciphertext, 'base64');

  if (salt.length < 8 || iv.length !== IV_BYTES || authTag.length !== AUTH_TAG_BYTES) {
    throw new Error('备份口令错误或文件已损坏，无法解密');
  }

  let decryptedText: string;
  try {
    const key = crypto.scryptSync(passphrase, salt, keyLen, {
      N,
      r,
      p,
      maxmem: MAX_SCRYPT_MEMORY_BYTES,
    });
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv, {
      authTagLength: AUTH_TAG_BYTES,
    });
    decipher.setAuthTag(authTag);
    decryptedText = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  } catch {
    throw new Error('备份口令错误或文件已损坏，无法解密');
  }

  let rawPayload: unknown;
  try {
    rawPayload = JSON.parse(decryptedText);
  } catch {
    throw new Error('备份口令错误或文件已损坏，无法解密');
  }

  const validated = TunesyncBackupPayloadSchema.safeParse(rawPayload);
  if (!validated.success) {
    throw new Error('解密后的备份数据结构无效或版本不兼容');
  }

  return validated.data;
}

export async function encryptBackupPayloadAsync(
  payload: TunesyncBackupPayload,
  passphrase: string,
): Promise<TunesyncEncryptedBackup> {
  if (typeof passphrase !== 'string' || passphrase.length < MIN_PASSPHRASE_LENGTH) {
    throw new Error(`加密口令至少需要 ${MIN_PASSPHRASE_LENGTH} 位字符`);
  }

  const salt = crypto.randomBytes(SALT_BYTES);
  const iv = crypto.randomBytes(IV_BYTES);
  const key = await scryptAsync(passphrase, salt, KEY_LEN, {
    N: DEFAULT_SCRYPT_N,
    r: DEFAULT_SCRYPT_R,
    p: DEFAULT_SCRYPT_P,
    maxmem: MAX_SCRYPT_MEMORY_BYTES,
  });

  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = JSON.stringify(payload);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return {
    format: 'tunesync-backup-encrypted',
    version: 1,
    algorithm: 'aes-256-gcm',
    kdf: 'scrypt',
    kdfParams: {
      N: DEFAULT_SCRYPT_N,
      r: DEFAULT_SCRYPT_R,
      p: DEFAULT_SCRYPT_P,
      keyLen: KEY_LEN,
    },
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64'),
    ciphertext: ciphertext.toString('base64'),
    exportedAt: payload.exportedAt,
    includeCredentials: Boolean(payload.includeCredentials),
    summary: {
      accounts: payload.accounts.length,
      rules: payload.rules.length,
      mappings: payload.mappings.length,
      snapshots: payload.snapshots.length,
      reviews: payload.reviews.length,
      trackCache: payload.trackCatalogCache.length,
    },
  };
}

export async function decryptBackupPayloadAsync(
  envelope: TunesyncEncryptedBackup,
  passphrase: string,
): Promise<TunesyncBackupPayload> {
  if (typeof passphrase !== 'string' || passphrase.length === 0) {
    throw new Error('请输入备份解密口令');
  }

  const parsedEnvelope = TunesyncEncryptedBackupSchema.safeParse(envelope);
  if (!parsedEnvelope.success) {
    throw new Error('加密备份文件格式无效或版本不兼容');
  }

  const data = parsedEnvelope.data;
  const { N, r, p, keyLen } = data.kdfParams;

  if (
    keyLen !== KEY_LEN ||
    N < MIN_SCRYPT_N ||
    N > MAX_SCRYPT_N ||
    !isPowerOfTwo(N) ||
    r < 1 ||
    r > MAX_SCRYPT_R ||
    p < 1 ||
    p > MAX_SCRYPT_P ||
    128 * N * r > MAX_SCRYPT_MEMORY_BYTES / 2
  ) {
    throw new Error('加密备份参数超出安全范围，拒绝解密');
  }

  const salt = Buffer.from(data.salt, 'base64');
  const iv = Buffer.from(data.iv, 'base64');
  const authTag = Buffer.from(data.authTag, 'base64');
  const ciphertext = Buffer.from(data.ciphertext, 'base64');

  if (salt.length < 8 || iv.length !== IV_BYTES || authTag.length !== AUTH_TAG_BYTES) {
    throw new Error('备份口令错误或文件已损坏，无法解密');
  }

  let decryptedText: string;
  try {
    const key = await scryptAsync(passphrase, salt, keyLen, {
      N,
      r,
      p,
      maxmem: MAX_SCRYPT_MEMORY_BYTES,
    });
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv, {
      authTagLength: AUTH_TAG_BYTES,
    });
    decipher.setAuthTag(authTag);
    decryptedText = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  } catch {
    throw new Error('备份口令错误或文件已损坏，无法解密');
  }

  let rawPayload: unknown;
  try {
    rawPayload = JSON.parse(decryptedText);
  } catch {
    throw new Error('备份口令错误或文件已损坏，无法解密');
  }

  const validated = TunesyncBackupPayloadSchema.safeParse(rawPayload);
  if (!validated.success) {
    throw new Error('解密后的备份数据结构无效或版本不兼容');
  }

  return validated.data;
}

export function isEncryptedBackupEnvelope(data: unknown): data is TunesyncEncryptedBackup {
  if (typeof data !== 'object' || data === null) {
    return false;
  }
  if ((data as Record<string, unknown>).format !== 'tunesync-backup-encrypted') {
    return false;
  }
  return TunesyncEncryptedBackupSchema.safeParse(data).success;
}
