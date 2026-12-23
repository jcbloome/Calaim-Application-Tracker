/**
 * Client-side preview of who the MIF consolidator will email on a Caspio update
 * (the staff member named in Caspio Kaiser_User_Assignment). Mirrors the server-side lookup
 * in `resolveStaffContactByAssignmentName`, using the staff list already loaded in the page.
 */

import { realStaffAssignmentName } from '@/lib/kaiser-staff-unassigned';

export type MifStaffEmailOption = { name: string; email: string };

const key = (value: unknown) =>
  String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export function resolveMifStaffEmailPreview(
  assignment: unknown,
  options: MifStaffEmailOption[]
): { name: string; email: string } | null {
  const raw = String(assignment ?? '').trim();
  const target = key(raw);
  if (!target) return null;
  if (raw.includes('@')) return { name: raw.split('@')[0] || raw, email: raw.toLowerCase() };
  const exact = options.find((o) => key(o.name) === target);
  if (exact) return { name: exact.name, email: exact.email };
  const loose = options.find((o) => {
    const k = key(o.name);
    return k && (k.includes(target) || target.includes(k));
  });
  return loose ? { name: loose.name, email: loose.email } : null;
}

/** One-line notice for the Update Caspio confirmation. */
export function describeMifStaffEmailNotice(
  assignment: unknown,
  options: MifStaffEmailOption[]
): string {
  const raw = realStaffAssignmentName(assignment);
  if (!raw) {
    return 'No staff assigned (Kaiser_User_Assignment is blank) — no staff email will be sent.';
  }
  const match = resolveMifStaffEmailPreview(raw, options);
  if (match?.email) {
    return `Email will be sent to ${match.name} (${match.email}).`;
  }
  return `Email will be sent to ${raw} — their email wasn't found in the staff list; if none is found in Staff Management, no email is sent.`;
}
