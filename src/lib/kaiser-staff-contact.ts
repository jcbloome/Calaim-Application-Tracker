import { FieldPath } from 'firebase-admin/firestore';

/** Server-only: turn a Caspio `Kaiser_User_Assignment` value (a display name or an email) into an app staff contact. */

const clean = (value: unknown) => String(value ?? '').trim();

export const normalizeNameKey = (value: unknown) =>
  clean(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export type StaffContact = { email: string; name: string; uid?: string };

export async function resolveStaffContactByAssignmentName(
  adminDb: any,
  assignmentName: string
): Promise<StaffContact | null> {
  const targetKey = normalizeNameKey(assignmentName);
  if (!targetKey) return null;

  const emailDirect = clean(assignmentName);
  if (emailDirect.includes('@')) {
    return { email: emailDirect.toLowerCase(), name: emailDirect.split('@')[0] || emailDirect };
  }

  const matchUserDoc = (docSnap: { id: string; data: () => unknown }): StaffContact | null => {
    const data = docSnap.data() as Record<string, unknown>;
    const email = clean(data.email).toLowerCase();
    if (!email) return null;
    const fullName = [clean(data.firstName), clean(data.lastName)].filter(Boolean).join(' ');
    const displayName = clean(data.displayName) || fullName || email;
    const candidates = [displayName, fullName, email, clean(data.firstName), clean(data.lastName)]
      .map(normalizeNameKey)
      .filter(Boolean);
    if (candidates.includes(targetKey) || candidates.some((c) => c.includes(targetKey) || targetKey.includes(c))) {
      return { email, name: displayName || fullName || email, uid: docSnap.id };
    }
    return null;
  };

  try {
    // Users marked Kaiser Staff in Staff Management (may not hold an admin role).
    const kaiserUsersSnap = await adminDb.collection('users').where('isKaiserStaff', '==', true).get();
    for (const docSnap of kaiserUsersSnap.docs) {
      if (Boolean((docSnap.data() as Record<string, unknown>)?.accessSuspended)) continue;
      const hit = matchUserDoc(docSnap);
      if (hit) return hit;
    }
  } catch (error) {
    console.warn('[kaiser-staff-contact] Kaiser staff lookup failed:', error);
  }

  try {
    const [adminRolesSnap, superAdminRolesSnap] = await Promise.all([
      adminDb.collection('roles_admin').get(),
      adminDb.collection('roles_super_admin').get(),
    ]);
    const allAdminIds = Array.from(
      new Set([
        ...adminRolesSnap.docs.map((d: { id: string }) => d.id),
        ...superAdminRolesSnap.docs.map((d: { id: string }) => d.id),
      ])
    );
    for (let i = 0; i < allAdminIds.length; i += 30) {
      const chunk = allAdminIds.slice(i, i + 30);
      if (!chunk.length) continue;
      const usersSnap = await adminDb
        .collection('users')
        .where(FieldPath.documentId(), 'in', chunk)
        .get();
      for (const docSnap of usersSnap.docs) {
        const data = docSnap.data() as Record<string, unknown>;
        const email = clean(data.email).toLowerCase();
        if (!email) continue;
        const fullName = [clean(data.firstName), clean(data.lastName)].filter(Boolean).join(' ');
        const displayName = clean(data.displayName) || fullName || email;
        const candidates = [displayName, fullName, email, clean(data.firstName), clean(data.lastName)]
          .map(normalizeNameKey)
          .filter(Boolean);
        if (candidates.includes(targetKey) || candidates.some((c) => c.includes(targetKey) || targetKey.includes(c))) {
          return { email, name: displayName || fullName || email, uid: docSnap.id };
        }
      }
    }
  } catch (error) {
    console.warn('[kaiser-staff-contact] staff lookup failed:', error);
  }
  return null;
}
