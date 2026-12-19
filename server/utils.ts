import crypto from 'node:crypto';

/** Hash a password with scrypt. Format: scrypt:<saltHex>:<hashHex> */
export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  try {
    const parts = stored.split(':');
    if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
    const [, salt, expectedHex] = parts;
    const actual = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (actual.length !== expected.length) return false;
    return crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export function randomToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('hex');
}

export function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function isInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value);
}

export function asString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export function parseJson<T>(value: unknown, fallback: T): T {
  if (typeof value !== 'string' || value.length === 0) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

/** Mask a UPI id or 10-digit mobile for display: ab***@okhdfc / ******1234 */
export function maskUpi(upiId: string | null | undefined): string | null {
  if (!upiId) return null;
  const v = upiId.trim();
  if (/^\d{10}$/.test(v)) return `******${v.slice(-4)}`;
  const at = v.indexOf('@');
  if (at > 0) {
    const local = v.slice(0, at);
    const domain = v.slice(at + 1);
    const head = local.slice(0, Math.min(2, local.length));
    return `${head}***@${domain}`;
  }
  return '***';
}

export function maskAccount(accountNumber: string | null | undefined): string | null {
  if (!accountNumber) return null;
  return `******${accountNumber.slice(-4)}`;
}
