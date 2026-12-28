import crypto from 'crypto';

// Encryption at rest for secrets the server keeps: AI provider keys, the
// Jooble key and mailbox refresh tokens. AES-256-GCM with a key derived from
// SETTINGS_ENCRYPTION_KEY. Values written before encryption was turned on
// are still read as they are, and are encrypted the next time they are saved.

const PREFIX = 'enc:v1:';
let warned = false;

function key(): Buffer | null {
  const secret = process.env.SETTINGS_ENCRYPTION_KEY;
  if (!secret) {
    if (!warned) {
      console.warn('SETTINGS_ENCRYPTION_KEY is not set: secrets are stored without encryption.');
      warned = true;
    }
    return null;
  }
  return crypto.createHash('sha256').update(secret).digest();
}

export const isEncrypted = (value: unknown): value is string => typeof value === 'string' && value.startsWith(PREFIX);

export function encryptSecret(plain: string): string {
  const k = key();
  if (!k || !plain || isEncrypted(plain)) return plain;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', k, iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return `${PREFIX}${iv.toString('base64url')}:${cipher.getAuthTag().toString('base64url')}:${data.toString('base64url')}`;
}

/** Reads a value written by encryptSecret. Plain values come back unchanged. */
export function decryptSecret(value: string): string {
  if (!isEncrypted(value)) return value;
  const k = key();
  if (!k) throw new Error('SETTINGS_ENCRYPTION_KEY is needed to read a saved secret.');
  const [iv, tag, data] = value.slice(PREFIX.length).split(':');
  const decipher = crypto.createDecipheriv('aes-256-gcm', k, Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8');
}

// Which saved settings hold secrets, and where.
type Value = unknown;
const SECRET_SETTINGS: Record<string, { seal: (v: Value) => Value; open: (v: Value) => Value }> = {
  llm_config: {
    seal: (v) => (v && typeof v === 'object' && typeof (v as { apiKey?: unknown }).apiKey === 'string'
      ? { ...(v as object), apiKey: encryptSecret((v as { apiKey: string }).apiKey) }
      : v),
    open: (v) => (v && typeof v === 'object' && typeof (v as { apiKey?: unknown }).apiKey === 'string'
      ? { ...(v as object), apiKey: decryptSecret((v as { apiKey: string }).apiKey) }
      : v),
  },
  jooble_api_key: {
    seal: (v) => (typeof v === 'string' ? encryptSecret(v) : v),
    open: (v) => (typeof v === 'string' ? decryptSecret(v) : v),
  },
};

export const sealSetting = (name: string, value: Value): Value => SECRET_SETTINGS[name]?.seal(value) ?? value;
export const openSetting = (name: string, value: Value): Value => SECRET_SETTINGS[name]?.open(value) ?? value;
