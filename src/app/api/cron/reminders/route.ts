
import { NextResponse } from 'next/server';
import { sendReminderEmails } from '@/ai/flows/manage-reminders';
import * as admin from 'firebase-admin';
import { Application } from '@/lib/definitions';
import { FormValues } from '@/app/forms/cs-summary-form/schema';
import { buildMemberActionLogEntry, MEMBER_ACTION_KEYS } from '@/lib/member-action-log';
import { isApplicationRemindersOnHold } from '@/lib/application-reminders-hold';

// DO NOT MOVE THIS IMPORT. It must be the first line to initialize Firebase Admin.
import '@/ai/firebase';

const isAdminDevelopingAsUser = (appData: any): boolean => {
  if (!Boolean(appData?.createdByAdmin)) return false;
  return !Boolean(appData?.linkedToFamilyAt) && !Boolean(appData?.linkedToFamilyEmail);
};


/**
 * This is a secure API route designed to be called by a cron job (e.g., Google Cloud Scheduler).
 * It fetches all applications, filters for those needing reminders, and triggers the email sending logic.
 */
export async function GET(request: Request) {
  // 1. Security Check: Ensure only an authorized scheduler can call this endpoint.
  const authHeader = request.headers.get('authorization');
  if (process.env.CRON_SECRET && authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return new Response('Unauthorized', { status: 401 });
  }

  // 2. Fetch all application data from Firestore.
  try {
    const firestore = admin.firestore();
    const applicationsSnapshot = await firestore.collectionGroup('applications').get();
    
    if (applicationsSnapshot.empty) {
      return NextResponse.json({ success: true, message: 'No applications found to process.' });
    }

    const allApplications = applicationsSnapshot.docs.map(doc => ({
      id: doc.id,
      ref: doc.ref,
      data: doc.data() as Application & FormValues
    }));

    const now = Date.now();
    const getCadenceMs = (_appData: any) => {
      return 7 * 24 * 60 * 60 * 1000;
    };
    const getNextReminderMs = (appData: any) => {
      const raw = Number(appData?.documentReminderNextAtMs ?? appData?.documentReminderNextAt);
      return Number.isFinite(raw) && raw > 0 ? raw : 0;
    };
    const isDueForReminder = (appData: any, lastSent: any, cadenceMs: number) => {
      const nextReminderMs = getNextReminderMs(appData);
      if (nextReminderMs > now && now < nextReminderMs) return false;
      if (!lastSent) return true;
      const lastDate = typeof lastSent?.toDate === 'function'
        ? lastSent.toDate()
        : new Date(lastSent);
      if (Number.isNaN(lastDate.getTime())) return true;
      return now - lastDate.getTime() >= cadenceMs;
    };

    const appsToRemind = allApplications.filter(({ data }) =>
      !isAdminDevelopingAsUser(data) &&
      !isApplicationRemindersOnHold(data) &&
      data.emailRemindersEnabled === true &&
      (data.status === 'In Progress' || data.status === 'Requires Revision') &&
      data.forms?.some(form => form.status === 'Pending') &&
      isDueForReminder(data, (data as any).emailReminderLastSentAt, getCadenceMs(data))
    );
    
    if (appsToRemind.length === 0) {
        return NextResponse.json({ success: true, sentCount: 0, message: 'No applications currently need reminders.' });
    }

    // 3. Call your existing email logic with the fetched data.
    // The data is stringified and parsed to handle non-serializable Firestore Timestamps.
    const result = await sendReminderEmails(
      JSON.parse(JSON.stringify(appsToRemind.map(({ data }) => data)))
    );

    if (!result.success) {
      // If the email sending failed, return a 500 error to make the cron job status reflect the failure.
      return NextResponse.json(result, { status: 500 });
    }

    if (result.sentApplicationIds?.length) {
      const batch = firestore.batch();
      const sentAtIso = new Date(now).toISOString();
      appsToRemind.forEach(({ id, ref, data }) => {
        if (!result.sentApplicationIds?.includes(id)) return;
        const to =
          String((data as any)?.bestContactEmail || (data as any)?.referrerEmail || '').trim() ||
          undefined;
        batch.update(ref, {
          emailReminderLastSentAt: admin.firestore.FieldValue.serverTimestamp(),
          documentReminderNextAtMs: now + getCadenceMs(data),
          memberActionLog: admin.firestore.FieldValue.arrayUnion(
            buildMemberActionLogEntry({
              actionKey: MEMBER_ACTION_KEYS.autoDocumentReminder,
              label: 'Auto reminder: pending documents email sent',
              atIso: sentAtIso,
              byName: 'System',
              details: to ? `To ${to}` : undefined,
            })
          ),
        });
      });
      await batch.commit();
    }

    return NextResponse.json(result);

  } catch (error: any) {
    console.error('[CRON JOB ERROR]', error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
