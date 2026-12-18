// PHI-safe logging. Server logs are retained in Cloud Logging and readable by
// anyone with project log access, so member identifiers must never reach them
// in clear text. Usable from both server and client code.

const SECRET_KEY = /(password|passwd|token|secret|api_?key|authorization|cookie|otp|code_?hash)/i;
const EMAIL_KEY = /e_?mail/i;
const PHONE_KEY = /(phone|mobile|fax)/i;
const ID_KEY = /(mrn|medical_?record|medi_?cal|cin\b|ssn|social_?security|member_?id_?number)/i;
const DOB_KEY = /(dob|birth)/i;
const NAME_KEY = /(first_?name|last_?name|full_?name|member_?name|client_?name|display_?name|^name$|caregiver_?name|contact_?name|rep_?name)/i;
const ADDRESS_KEY = /(address|street|zip|postal)/i;
const FREE_TEXT_KEY = /(note_?(content|text|body)|^notes?$|comments?|narrative|diagnos|medication|message_?body)/i;

const MAX_DEPTH = 6;

export function maskEmail(value: unknown): string {
  const text = String(value ?? '').trim();
  if (!text) return '';
  const at = text.indexOf('@');
  if (at < 1) return '***';
  const local = text.slice(0, at);
  const domain = text.slice(at + 1);
  return `${local[0]}***@${domain}`;
}

export function maskPhone(value: unknown): string {
  const digits = String(value ?? '').replace(/\D/g, '');
  if (!digits) return '';
  return digits.length <= 4 ? '****' : `***-***-${digits.slice(-4)}`;
}

/** Keeps the last 4 characters so staff can still correlate a record. */
export function maskId(value: unknown): string {
  const text = String(value ?? '').trim();
  if (!text) return '';
  return text.length <= 4 ? '****' : `***${text.slice(-4)}`;
}

/** "Jane Q Doe" -> "J. D." */
export function maskName(...parts: unknown[]): string {
  const words = parts
    .flatMap((part) => String(part ?? '').trim().split(/\s+/))
    .filter(Boolean);
  if (!words.length) return '';
  const initials = words.length === 1 ? [words[0]] : [words[0], words[words.length - 1]];
  return initials.map((word) => `${word[0].toUpperCase()}.`).join(' ');
}

function maskByKey(key: string, value: unknown): unknown {
  if (value === null || value === undefined || value === '') return value;
  if (typeof value === 'object' || typeof value === 'boolean') return undefined;
  if (SECRET_KEY.test(key)) return '[redacted]';
  if (EMAIL_KEY.test(key)) return maskEmail(value);
  if (PHONE_KEY.test(key)) return maskPhone(value);
  if (ID_KEY.test(key)) return maskId(value);
  if (DOB_KEY.test(key)) return '[redacted]';
  if (NAME_KEY.test(key)) return maskName(value);
  if (ADDRESS_KEY.test(key)) return '[redacted]';
  if (FREE_TEXT_KEY.test(key)) return '[redacted]';
  return undefined;
}

/** Deep-copies `value`, masking fields whose key names look like PHI or secrets. */
export function redact(value: unknown, depth = 0): unknown {
  if (value === null || typeof value !== 'object') return value;
  if (value instanceof Error) return { name: value.name, message: value.message, stack: value.stack };
  if (value instanceof Date) return value;
  if (depth >= MAX_DEPTH) return '[truncated]';
  if (Array.isArray(value)) return value.map((item) => redact(item, depth + 1));

  const out: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(value as Record<string, unknown>)) {
    const masked = maskByKey(key, field);
    out[key] = masked !== undefined ? masked : redact(field, depth + 1);
  }
  return out;
}

const debugEnabled = (): boolean =>
  process.env.NODE_ENV !== 'production' ||
  process.env.LOG_DEBUG === '1' ||
  process.env.NEXT_PUBLIC_LOG_DEBUG === '1';

const prepare = (args: unknown[]) => args.map((arg) => redact(arg));

export const logger = {
  /** Dropped in production unless LOG_DEBUG=1 (server) or NEXT_PUBLIC_LOG_DEBUG=1 (client). */
  debug: (...args: unknown[]) => {
    if (debugEnabled()) console.log(...prepare(args));
  },
  info: (...args: unknown[]) => console.info(...prepare(args)),
  warn: (...args: unknown[]) => console.warn(...prepare(args)),
  error: (...args: unknown[]) => console.error(...prepare(args)),
};
