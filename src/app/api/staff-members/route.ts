import { NextRequest, NextResponse } from 'next/server';
import { requireAdminApiAuth } from '@/lib/admin-api-auth';
import { fetchCaspioSocialWorkers, getCaspioCredentialsFromEnv } from '@/lib/caspio-api-utils';
import { isHardcodedAdminEmail } from '@/lib/admin-emails';
import { FieldPath } from 'firebase-admin/firestore';

export async function GET(request: NextRequest) {
  const authz = await requireAdminApiAuth(request, { requireTwoFactor: false });
  if (!authz.ok) {
    return NextResponse.json({ success: false, error: authz.error }, { status: authz.status });
  }
  try {
    const { searchParams } = new URL(request.url);
    const includeFirebaseAdmins = searchParams.get('includeFirebaseAdmins') === 'true';
    const includeCaspioStaff = searchParams.get('includeCaspioStaff') !== 'false'; // Default to true

    // Plan staff from Staff Management, excluding suspended accounts.
    // adminsOnly=true keeps only Admin / Super Admin (Assigned staff dropdown).
    const kaiserStaffOnly = searchParams.get('kaiserStaffOnly') === 'true';
    const healthNetStaffOnly = searchParams.get('healthNetStaffOnly') === 'true';
    const adminsOnly = searchParams.get('adminsOnly') === 'true';

    const allStaff: any[] = [];

    if (kaiserStaffOnly || healthNetStaffOnly) {
      const flagField = healthNetStaffOnly && !kaiserStaffOnly ? 'isHealthNetStaff' : 'isKaiserStaff';
      const planLabel = flagField === 'isHealthNetStaff' ? 'Health Net' : 'Kaiser';
      try {
        const { adminDb } = await import('@/firebase-admin');
        const [planUsersSnap, adminRolesSnap, superAdminRolesSnap] = await Promise.all([
          adminDb.collection('users').where(flagField, '==', true).get(),
          adminDb.collection('roles_admin').get(),
          adminDb.collection('roles_super_admin').get(),
        ]);
        // Staff Management lists roles_* in the browser, and Firestore rules deny that
        // list, so the page roster is users with isStaff or an admin role on the user doc.
        // A leftover roles_admin doc (former admin, e.g. Rosa) must not put them back
        // on the Assigned staff dropdown.
        const emailToUid = new Map<string, string>();
        for (const d of planUsersSnap.docs) {
          const mappedEmail = String((d.data() as Record<string, unknown>)?.email || '')
            .trim()
            .toLowerCase();
          if (mappedEmail) emailToUid.set(mappedEmail, d.id);
        }
        const toCanonicalRoleId = (id: string) => {
          const raw = String(id || '').trim();
          if (!raw.includes('@')) return raw;
          return emailToUid.get(raw.toLowerCase()) || raw;
        };
        const adminIds = new Set(adminRolesSnap.docs.map((d: { id: string }) => toCanonicalRoleId(d.id)));
        const superAdminIds = new Set(
          superAdminRolesSnap.docs.map((d: { id: string }) => toCanonicalRoleId(d.id))
        );
        for (const d of planUsersSnap.docs) {
          const userData = d.data() as Record<string, unknown>;
          if (Boolean(userData?.accessSuspended)) continue;
          const email = String(userData.email || '').trim();
          const fullName = `${String(userData.firstName || '').trim()} ${String(userData.lastName || '').trim()}`.trim();
          const name = fullName || String(userData.displayName || '').trim() || email;
          if (!name) continue;
          const roleRaw = String(userData.role || '').trim().toLowerCase();
          const roleFromUserDoc =
            roleRaw === 'super admin' || roleRaw === 'super_admin'
              ? 'Super Admin'
              : roleRaw === 'admin'
                ? 'Admin'
                : null;
          const activeStaffAccount = Boolean(userData.isStaff) || roleFromUserDoc !== null;
          if (adminsOnly && !activeStaffAccount) continue;
          const role =
            superAdminIds.has(d.id) || roleFromUserDoc === 'Super Admin'
              ? 'Super Admin'
              : adminIds.has(d.id) || roleFromUserDoc === 'Admin' || isHardcodedAdminEmail(email)
                ? 'Admin'
                : 'Staff';
          if (adminsOnly && role === 'Staff') continue;
          allStaff.push({
            id: d.id,
            name,
            email,
            role,
            source: 'firebase',
          });
        }
        allStaff.sort((a, b) => a.name.localeCompare(b.name));
        return NextResponse.json({
          success: true,
          staff: allStaff,
          counts: { total: allStaff.length, caspio: 0, firebase: allStaff.length },
        });
      } catch (error: any) {
        console.error(`❌ Error fetching ${planLabel} staff:`, error);
        return NextResponse.json(
          { success: false, error: `Failed to fetch ${planLabel} staff`, details: error.message },
          { status: 500 }
        );
      }
    }

    // Fetch Firebase admin users if requested
    if (includeFirebaseAdmins) {
      try {
        // Dynamically import Firebase Admin to handle cases where it might not be configured
        let adminDb;
        try {
          const { adminDb: db } = await import('@/firebase-admin');
          adminDb = db;
        } catch (importError: any) {
          console.warn('Firebase Admin not available, skipping Firebase staff fetch:', importError.message);
          adminDb = null;
        }

        if (adminDb) {
          try {
            const adminRolesSnap = await adminDb.collection('roles_admin').get();
            const superAdminRolesSnap = await adminDb.collection('roles_super_admin').get();

          const adminIds = new Set(adminRolesSnap.docs.map(d => d.id));
          const superAdminIds = new Set(superAdminRolesSnap.docs.map(d => d.id));
          const allAdminIds = Array.from(new Set([...adminIds, ...superAdminIds]));

          if (allAdminIds.length > 0) {
            const usersSnap = await adminDb.collection('users').where(FieldPath.documentId(), 'in', allAdminIds).get();
            const firebaseStaff = usersSnap.docs.map(d => {
              const userData = d.data();
              const role = superAdminIds.has(d.id) ? 'Super Admin' : 'Admin';
              return {
                id: d.id,
                name: userData.firstName && userData.lastName ? `${userData.firstName} ${userData.lastName}` : userData.email || 'Unknown Staff',
                email: userData.email,
                role: role,
                source: 'firebase'
              };
            });
            allStaff.push(...firebaseStaff);
          }
          } catch (firestoreError: any) {
            console.warn('Firebase Firestore query failed, skipping Firebase staff:', firestoreError.message);
          }
        }
      } catch (error) {
        console.error('❌ Error fetching Firebase admin staff:', error);
      }
    }

    // Fetch Caspio MSW staff if requested
    if (includeCaspioStaff) {
      try {
        const credentials = getCaspioCredentialsFromEnv();
        const caspioStaffData = await fetchCaspioSocialWorkers(credentials);
        if (caspioStaffData.length > 0) {
          const caspioStaff = caspioStaffData.map((staff: any) => ({
            id: staff.sw_id || staff.id,
            name: staff.name,
            email: staff.email,
            role: 'MSW',
            source: 'caspio',
            assignedMemberCount: staff.assignedMemberCount || 0,
            sw_id: staff.sw_id,
            phone: staff.phone,
            department: staff.department,
            isActive: staff.isActive
          }));
          allStaff.push(...caspioStaff);
        }
      } catch (error) {
        console.error('❌ Error fetching Caspio MSW staff:', error);
      }
    }

    // Sort with Super Admins first, then MSW staff, then regular admins
    const sortedStaff = allStaff.sort((a, b) => {
      if (a.role === 'Super Admin' && b.role !== 'Super Admin') return -1;
      if (b.role === 'Super Admin' && a.role !== 'Super Admin') return 1;
      if (a.role === 'MSW' && b.role !== 'MSW' && b.role !== 'Super Admin') return -1;
      if (b.role === 'MSW' && a.role !== 'MSW' && a.role !== 'Super Admin') return 1;
      if (a.role === 'Admin' && b.role !== 'Admin' && b.role !== 'Super Admin' && b.role !== 'MSW') return -1;
      if (b.role === 'Admin' && a.role !== 'Admin' && a.role !== 'Super Admin' && a.role !== 'MSW') return 1;
      return a.name.localeCompare(b.name);
    });

    console.log(`✅ Returning ${sortedStaff.length} staff members (${sortedStaff.filter(s => s.source === 'caspio').length} from Caspio, ${sortedStaff.filter(s => s.source === 'firebase').length} from Firebase)`);

    return NextResponse.json({
      success: true,
      staff: sortedStaff,
      counts: {
        total: sortedStaff.length,
        caspio: sortedStaff.filter(s => s.source === 'caspio').length,
        firebase: sortedStaff.filter(s => s.source === 'firebase').length,
        msw: sortedStaff.filter(s => s.role === 'MSW').length,
        admins: sortedStaff.filter(s => s.role === 'Admin').length,
        superAdmins: sortedStaff.filter(s => s.role === 'Super Admin').length
      }
    });

  } catch (error: any) {
    console.error('❌ Error fetching staff members:', error);
    return NextResponse.json(
      { 
        success: false, 
        error: 'Failed to fetch staff members',
        details: error.message 
      },
      { status: 500 }
    );
  }
}