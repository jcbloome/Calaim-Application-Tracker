/**
 * Applications placed On Hold should not receive repeated auto reminder emails
 * (missing documents, family status, CS summary reminders, etc.).
 */

export function normalizeAdminProcessingStatus(value: unknown): string {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ');
}

export function isAdminProcessingOnHold(app: unknown): boolean {
  const status = normalizeAdminProcessingStatus(
    (app as { adminProcessingStatus?: unknown } | null | undefined)?.adminProcessingStatus
  );
  return status === 'on hold';
}

export function isApplicationRemindersOnHold(app: unknown): boolean {
  const data = (app || {}) as {
    remindersOnHold?: unknown;
    adminProcessingStatus?: unknown;
  };
  if (data.remindersOnHold === true) return true;
  return isAdminProcessingOnHold(data);
}

export const REMINDERS_ON_HOLD_DEFAULT_REASON =
  'Application placed on hold to pause repeated email reminders.';
