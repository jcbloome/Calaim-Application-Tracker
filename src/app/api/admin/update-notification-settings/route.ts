import { NextRequest, NextResponse } from 'next/server';
import { requireAdminApiAuth } from '@/lib/admin-api-auth';
import { initializeApp, getApps } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';

let adminDb: any;
try {
  if (!getApps().length) {
    const app = initializeApp({
      projectId: process.env.FIREBASE_PROJECT_ID || 'studio-2881432245-f1d94',
    });
    adminDb = getFirestore(app);
  } else {
    adminDb = getFirestore();
  }
} catch (error) {
  console.error('Firebase Admin initialization error:', error);
}

export async function POST(request: NextRequest) {
  const authz = await requireAdminApiAuth(request, { requireTwoFactor: false });
  if (!authz.ok) {
    return NextResponse.json({ success: false, error: authz.error }, { status: authz.status });
  }
  try {
    const {
      applicationId,
      userId,
      emailRemindersEnabled,
      emailRemindersEnabledAt,
      statusRemindersEnabled,
      remindersOnHold,
      remindersOnHoldReason,
      adminProcessingStatus,
      adminProcessingReason,
      reviewNotificationSent,
      documentReminderFrequencyDays,
      statusReminderFrequencyDays,
      documentReminderNextAtMs,
      statusReminderNextAtMs,
      familyStatusProgress,
      familyStatusDeniedReason
    } = await request.json();

    if (!applicationId) {
      return NextResponse.json(
        { success: false, error: 'Application ID is required' },
        { status: 400 }
      );
    }

    if (!adminDb) {
      return NextResponse.json({
        success: false,
        error: 'Firebase Admin not configured'
      }, { status: 500 });
    }

    const updateData: Record<string, any> = {
      lastUpdated: FieldValue.serverTimestamp()
    };

    if (emailRemindersEnabled !== undefined) {
      updateData.emailRemindersEnabled = Boolean(emailRemindersEnabled);
      if (Boolean(emailRemindersEnabled)) {
        const enabledAt =
          String(emailRemindersEnabledAt || '').trim() || new Date().toISOString();
        updateData.emailRemindersEnabledAt = enabledAt;
      }
    }
    if (emailRemindersEnabledAt !== undefined && emailRemindersEnabled === undefined) {
      const enabledAt = String(emailRemindersEnabledAt || '').trim();
      if (enabledAt) updateData.emailRemindersEnabledAt = enabledAt;
    }
    if (statusRemindersEnabled !== undefined) {
      updateData.statusRemindersEnabled = Boolean(statusRemindersEnabled);
    }
    if (remindersOnHold !== undefined) {
      const onHold = Boolean(remindersOnHold);
      updateData.remindersOnHold = onHold;
      if (onHold) {
        updateData.remindersOnHoldAt = new Date().toISOString();
        updateData.remindersOnHoldBy = String(authz.email || authz.uid || 'Admin').trim() || 'Admin';
        updateData.remindersOnHoldReason =
          String(remindersOnHoldReason || '').trim() ||
          'Application placed on hold to pause repeated email reminders.';
        // Keep internal processing status aligned unless caller already set it.
        if (adminProcessingStatus === undefined) {
          updateData.adminProcessingStatus = 'On Hold';
          updateData.adminProcessingReason =
            String(adminProcessingReason || remindersOnHoldReason || '').trim() ||
            'Application placed on hold to pause repeated email reminders.';
          updateData.adminProcessingUpdatedAt = FieldValue.serverTimestamp();
          updateData.adminProcessingUpdatedBy =
            String(authz.email || authz.uid || 'Admin').trim() || 'Admin';
          updateData.adminProcessingUpdatedByUid = authz.uid || null;
          updateData.adminProcessingHistory = FieldValue.arrayUnion({
            status: 'On Hold',
            reason: updateData.adminProcessingReason,
            updatedBy: updateData.adminProcessingUpdatedBy,
            updatedByUid: authz.uid || null,
            updatedAtIso: new Date().toISOString(),
          });
        }
      } else {
        updateData.remindersOnHoldAt = null;
        updateData.remindersOnHoldBy = null;
        updateData.remindersOnHoldReason = null;
      }
    }
    if (adminProcessingStatus !== undefined) {
      const nextStatus = String(adminProcessingStatus || '').trim();
      if (nextStatus) {
        updateData.adminProcessingStatus = nextStatus;
        const reason =
          String(adminProcessingReason || remindersOnHoldReason || '').trim() ||
          (nextStatus.toLowerCase() === 'on hold'
            ? 'Application placed on hold to pause repeated email reminders.'
            : 'Internal processing status updated.');
        updateData.adminProcessingReason = reason;
        updateData.adminProcessingUpdatedAt = FieldValue.serverTimestamp();
        updateData.adminProcessingUpdatedBy =
          String(authz.email || authz.uid || 'Admin').trim() || 'Admin';
        updateData.adminProcessingUpdatedByUid = authz.uid || null;
        updateData.adminProcessingHistory = FieldValue.arrayUnion({
          status: nextStatus,
          reason,
          updatedBy: updateData.adminProcessingUpdatedBy,
          updatedByUid: authz.uid || null,
          updatedAtIso: new Date().toISOString(),
        });
        if (nextStatus.toLowerCase() === 'on hold') {
          updateData.remindersOnHold = true;
          updateData.remindersOnHoldAt = new Date().toISOString();
          updateData.remindersOnHoldBy = updateData.adminProcessingUpdatedBy;
          updateData.remindersOnHoldReason = reason;
        } else if (remindersOnHold === undefined) {
          updateData.remindersOnHold = false;
          updateData.remindersOnHoldAt = null;
          updateData.remindersOnHoldBy = null;
          updateData.remindersOnHoldReason = null;
        }
      }
    }
    if (reviewNotificationSent !== undefined) {
      updateData.reviewNotificationSent = Boolean(reviewNotificationSent);
    }
    if (documentReminderFrequencyDays !== undefined) {
      updateData.documentReminderFrequencyDays = 7;
    }
    if (statusReminderFrequencyDays !== undefined) {
      updateData.statusReminderFrequencyDays = 7;
    }
    if (documentReminderNextAtMs !== undefined) {
      const parsed = Number(documentReminderNextAtMs);
      updateData.documentReminderNextAtMs = Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : null;
    }
    if (statusReminderNextAtMs !== undefined) {
      const parsed = Number(statusReminderNextAtMs);
      updateData.statusReminderNextAtMs = Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : null;
    }
    if (familyStatusProgress !== undefined) {
      updateData.familyStatusProgress = String(familyStatusProgress || '').trim();
    }
    if (familyStatusDeniedReason !== undefined) {
      updateData.familyStatusDeniedReason = String(familyStatusDeniedReason || '').trim();
    }

    const isAdminApp = applicationId.startsWith('admin_app_') || !userId;
    const docRef = isAdminApp
      ? adminDb.collection('applications').doc(applicationId)
      : adminDb.collection('users').doc(userId).collection('applications').doc(applicationId);

    await docRef.set(updateData, { merge: true });

    return NextResponse.json({
      success: true,
      applicationId
    });
  } catch (error: any) {
    console.error('❌ Error updating notification settings:', error);
    return NextResponse.json(
      { success: false, error: error.message || 'Failed to update notification settings' },
      { status: 500 }
    );
  }
}