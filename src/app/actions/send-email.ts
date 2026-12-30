
'use server';

// DO NOT MOVE THIS IMPORT. It must be the first line to initialize Firebase Admin.
import '@/ai/firebase';

import { Resend } from 'resend';
import { renderAsync } from '@react-email/render';
import type { ReactElement } from 'react';
import ApplicationStatusEmail from '@/components/emails/ApplicationStatusEmail';
import ReminderEmail from '@/components/emails/ReminderEmail';
import StaffAssignmentEmail from '@/components/emails/StaffAssignmentEmail';
import NoteAssignmentEmail from '@/components/emails/NoteAssignmentEmail';
import { CsSummaryReminderEmail, getCsSummaryReminderEmailText } from '@/components/emails/CsSummaryReminderEmail';
import EligibilityCheckConfirmationEmail from '@/components/emails/EligibilityCheckConfirmationEmail';
import EligibilityCheckResultEmail from '@/components/emails/EligibilityCheckResultEmail';
import AlftUploadEmail from '@/components/emails/AlftUploadEmail';
import AlftSignatureRequestEmail from '@/components/emails/AlftSignatureRequestEmail';
import * as admin from 'firebase-admin';
import { mirrorLegacyLog } from '@/lib/global-change-log-server';
import { logger, maskEmail, maskName } from '@/lib/logger';
import { mapEmailLog } from '@/lib/global-change-log-mappers';
import { formatIspAssessmentTypeLabel, formatIspContactBlockForSwEmail, formatIspVisitTypeForSwEmail } from '@/lib/isp-visit-location';
import {
  DEFAULT_APP_BASE_URL,
  linkifyAppPathsInPlainText,
  resolveAppBaseUrl as resolveAppBaseUrlFromLib,
  resolveAppPathUrl,
} from '@/lib/app-urls';

// Note: Firebase Admin is initialized in a central file (e.g., src/ai/dev.ts).
// No need to initialize it here.

if (!process.env.RESEND_API_KEY) {
  console.warn("RESEND_API_KEY is not set. Email functionality will be disabled.");
}

let resendClient: Resend | null = null;
function getResendClient(): Resend | null {
  if (resendClient) return resendClient;
  const key = String(process.env.RESEND_API_KEY || '').trim();
  if (!key) return null;
  resendClient = new Resend(key);
  return resendClient;
}

const DEFAULT_APP_BASE_URL_LEGACY = DEFAULT_APP_BASE_URL;
const DEFAULT_PORTAL_LOGIN_URL = `${DEFAULT_APP_BASE_URL_LEGACY}/login`;
const DEFAULT_SIGNATURE_PHONE = '800-330-5993';
const DEFAULT_ALFT_REVIEWER_NAME = 'John';
const DEFAULT_ALFT_REVIEWER_EMAIL = 'john@carehomefinders.com';
const REQUIREMENT_TITLE_TO_ID: Record<string, string> = {
    'cs member summary': 'cs-summary',
    'cs summary': 'cs-summary',
    'waivers & authorizations': 'waivers',
    'proof of income': 'proof-of-income',
    "lic 602a - physician's report": 'lic-602a',
    'medicine list': 'medicine-list',
    'declaration of eligibility': 'declaration-of-eligibility',
    'change in condition documentation': 'change-in-condition',
    'snf facesheet': 'snf-facesheet',
};

function resolvePortalLoginUrl(rawPortalUrl?: string): string {
    const raw = String(rawPortalUrl || '').trim();
    if (!raw) return DEFAULT_PORTAL_LOGIN_URL;

    try {
        const parsed = new URL(raw);
        const host = parsed.hostname.toLowerCase();
        if (host === 'localhost' || host === '127.0.0.1' || host.endsWith('.local')) {
            return DEFAULT_PORTAL_LOGIN_URL;
        }
        const path = parsed.pathname || '';
        if (/\/login\/?$/i.test(path)) {
            return parsed.toString();
        }
        parsed.pathname = `${path.replace(/\/$/, '')}/login`;
        parsed.search = '';
        parsed.hash = '';
        return parsed.toString();
    } catch {
        return DEFAULT_PORTAL_LOGIN_URL;
    }
}

function resolveAppBaseUrl(rawBaseUrl?: string): string {
    return resolveAppBaseUrlFromLib(rawBaseUrl || process.env.NEXT_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_BASE_URL);
}

const escapeHtml = (value: string) =>
  String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const formatSwEmailBodyHtml = (value: string, baseUrl?: string) =>
  escapeHtml(linkifyAppPathsInPlainText(String(value || '').trim(), baseUrl))
    .replace(/\r?\n/g, '<br/>')
    .replace(/((?:^|<br\/>)\s*)(Client:|ISP Location:|ISP Contact:)/gi, (_, lead, label) => `${lead}<strong>${label}</strong>`);

function getRequirementFocusId(incompleteItems: string[] = []): string {
    for (const item of incompleteItems) {
        const key = String(item || '').trim().toLowerCase();
        if (REQUIREMENT_TITLE_TO_ID[key]) return REQUIREMENT_TITLE_TO_ID[key];
    }
    return '';
}

interface ApplicationStatusPayload {
  to: string;
  subject: string;
  memberName: string;
  staffName: string;
  staffTitle?: string;
  staffEmail?: string;
  message: string;
  status: 'Deleted' | 'Approved' | 'Submitted' | 'Requires Revision' | 'In Progress' | 'Completed & Submitted';
  includeBcc?: boolean;
  cc?: string[];
  portalUrl?: string;
  surveyUrl?: string;
  healthPlan?: string;
  hideMessageFromLabel?: boolean;
  screenshotLinks?: Array<{ fileName: string; url: string }>;
}

interface ReminderPayload {
    to: string;
    subject: string;
    referrerName: string;
    memberName: string;
    applicationId: string;
    incompleteItems: string[];
    baseUrl?: string;
    focusRequirementId?: string;
    cc?: string[];
}

interface StaffAssignmentPayload {
    to: string;
    staffName: string;
    memberName: string;
    memberMrn: string;
    memberCounty: string;
    serviceDeliveryFormUrl?: string;
    serviceDeliveryFormFileName?: string;
    serviceDeliveryFormFilePath?: string;
    kaiserStatus: string;
    calaimStatus: string;
    assignedBy: string;
    nextStepsDate?: string;
    dashboardUrl?: string;
    alreadyPushedToCaspio?: boolean;
}

interface NoteAssignmentPayload {
    to: string;
    staffName: string;
    memberName: string;
    noteContent: string;
    priority: 'low' | 'medium' | 'high';
    assignedBy: string;
    noteType?: string;
    source?: 'portal' | 'caspio';
    clientId2?: string;
}

interface CsSummaryReminderPayload {
    to: string;
    userName: string;
    memberName: string;
    applicationId: string;
    confirmationUrl: string;
    supportEmail: string;
}

interface EligibilityCheckConfirmationPayload {
    to: string;
    requesterName: string;
    requesterEmail: string;
    memberName: string;
    healthPlan: string;
    county: string;
    checkId: string;
}

interface EligibilityCheckResultPayload {
    to: string;
    requesterName: string;
    memberName: string;
    healthPlan: string;
    county: string;
    checkId: string;
    result: 'eligible' | 'not-eligible' | 'undetermined';
    resultMessage: string;
}

interface AlftUploadPayload {
    to: string;
    memberName: string;
    uploadDate: string;
    kaiserMrn?: string;
    uploaderName: string;
    uploaderEmail?: string;
    intakeUrl: string;
}

interface AlftSignatureRequestPayload {
    to: string;
    recipientName: string;
    recipientRoleLabel: 'RN' | 'MSW';
    memberName: string;
    mrn?: string;
    reviewedDateLabel?: string;
    signUrl: string;
    trackerUrl?: string;
    staffNote?: string;
}

interface AlftCompletedWorkflowPayload {
    to: string;
    memberName: string;
    mrn?: string;
    intakeId: string;
    summary?: string;
    packetUrl?: string;
    signaturePageUrl?: string;
    originalFiles?: Array<{ fileName?: string; downloadURL?: string }>;
    revisionFiles?: Array<{ fileName?: string; downloadURL?: string }>;
}

interface AlftFinalApprovalSwClaimPayload {
    to: string;
    socialWorkerName?: string;
    memberName: string;
    mrn?: string;
}

interface AlftWorkflowStartPayload {
    to: string;
    socialWorkerName: string;
    memberName: string;
    mrn?: string;
    portalUrl?: string;
    assignedBy?: string;
    assignedByEmail?: string;
    assignedByPhone?: string;
    senderCopyEmail?: string;
    customEmailBody?: string;
    ispContactName?: string;
    ispContactRelationship?: string;
    ispAddress?: string;
    facilityName?: string;
    facilityType?: string;
    ispLocation?: string;
    ispContactPhone?: string;
    ispContactEmail?: string;
    ispContact2First?: string;
    ispContact2Last?: string;
    ispContact2Relationship?: string;
    ispContact2Phone?: string;
    ispContact2Email?: string;
    ispLastVerified?: string;
    assessmentPurpose?: string;
    visitLocationSource?: string;
    askCaregiverOnArrival?: boolean;
}

interface AlftManagerWorkflowStagePayload {
    to: string;
    managerName?: string;
    memberName: string;
    mrn?: string;
    stageLabel: string;
    nextAction: string;
    actionUrl: string;
    triggeredBy?: string;
    assessmentPurpose?: string;
}

interface AlftReturnToSwPayload {
    to: string;
    socialWorkerName?: string;
    memberName: string;
    mrn?: string;
    reason: string;
    actionUrl?: string;
    returnedBy?: string;
}

interface AlftSwInviteCancelledPayload {
    to: string;
    socialWorkerName?: string;
    memberName: string;
    mrn?: string;
    reason?: string;
    cancelledBy?: string;
}

interface IspDailyActionReminderPayload {
    to: string;
    recipientName?: string;
    recipientRole: 'msw' | 'admin' | 'rn';
    memberName: string;
    mrn?: string;
    stageLabel: string;
    nextAction: string;
    actionUrl: string;
    /** Manual send from ISP Tracker (vs scheduled daily cron). */
    isManual?: boolean;
    /** Optional overrides from ISP Tracker preview/customize. */
    customSubject?: string;
    additionalNote?: string;
}

interface SwClinicalFilesUpdatedPayload {
    to: string;
    socialWorkerName?: string;
    memberName: string;
    mrn?: string;
    fileLabels?: string[];
    uploadedBy?: string;
    portalUrl?: string;
}

interface SwRosterAssignmentPayload {
    to: string;
    socialWorkerName?: string;
    memberName: string;
    memberId?: string;
    mrn?: string;
    county?: string;
    assignedBy?: string;
    reason?: string;
    portalUrl?: string;
}

interface RoomBoardTierAgreementInvitePayload {
    to: string;
    recipientName: string;
    recipientRoleLabel: 'Member/Authorized Representative' | 'RCFE';
    memberName: string;
    mrn?: string;
    rcfeName?: string;
    mcoAndTier?: string;
    assistedLivingDailyRate?: string;
    assistedLivingMonthlyRate?: string;
    agreedRoomBoardAmount?: string;
    signUrl: string;
}

interface RoomBoardIlsSubmissionPayload {
    to: string;
    memberName: string;
    mrn?: string;
    rcfeName?: string;
    mcoAndTier?: string;
    agreedRoomBoardAmount?: string;
    agreementDownloadUrl: string;
    proofIncomeDownloadUrl: string;
}

type EmailLogStatus = 'success' | 'failure';

const APPLICATION_STATUS_REPLY_TO = 'calaim@carehomefinders.com';
const HEALTH_NET_MANAGER_REPLY_TO = 'leidy@carehomefinders.com';

function deriveMemberCaseName(subject: string, fallback: string): string {
    const safeSubject = String(subject || '').trim();
    const safeFallback = String(fallback || '').trim();
    const match = safeSubject.match(/\bfor\s+(.+)$/i);
    const fromSubject = String(match?.[1] || '').trim();
    return fromSubject || safeFallback || 'Member';
}

async function logEmailDelivery(params: {
    status: EmailLogStatus;
    template: string;
    source: string;
    to: string[];
    cc?: string[];
    bcc?: string[];
    subject: string;
    providerMessageId?: string;
    errorMessage?: string;
    metadata?: Record<string, unknown>;
}) {
    try {
        const payload = {
            createdAt: admin.firestore.FieldValue.serverTimestamp(),
            status: params.status,
            template: params.template,
            source: params.source,
            to: params.to,
            cc: params.cc || [],
            bcc: params.bcc || [],
            subject: params.subject,
            provider: 'resend',
            providerMessageId: params.providerMessageId || null,
            errorMessage: params.errorMessage || null,
            metadata: params.metadata || {},
        };
        const db = admin.firestore();
        const ref = await db.collection('emailLogs').add(payload);
        await mirrorLegacyLog(mapEmailLog(ref.id, payload), { adminDb: db as any });
    } catch (error) {
        console.error('Failed to write email log:', error);
    }
}

async function sendViaResendWithLog(params: {
    resend: Resend | null;
    from: string;
    to: string[];
    subject: string;
    html: string;
    text?: string;
    cc?: string[];
    bcc?: string[];
    template: string;
    source: string;
    metadata?: Record<string, unknown>;
    replyTo?: string[];
    attachments?: Array<{ filename: string; content: Buffer | string }>;
}) {
    const { resend, from, to, cc = [], bcc = [], subject, html, text, template, source, metadata, replyTo = [], attachments = [] } = params;
    if (!resend) {
        await logEmailDelivery({
            status: 'failure',
            template,
            source,
            to,
            cc,
            bcc,
            subject,
            errorMessage: 'Resend API key is not configured.',
            metadata,
        });
        throw new Error('Resend API key is not configured.');
    }

    let alreadyLoggedFailure = false;
    try {
        const { data, error } = await resend.emails.send({
            from,
            to,
            ...(cc.length ? { cc } : {}),
            bcc,
            ...(replyTo.length ? { replyTo } : {}),
            subject,
            html,
            ...(text ? { text } : {}),
            ...(attachments.length ? { attachments } : {}),
        });

        if (error) {
            const message = String(error.message || 'Unknown Resend error');
            await logEmailDelivery({
                status: 'failure',
                template,
                source,
                to,
                cc,
                bcc,
                subject,
                errorMessage: message,
                metadata,
            });
            alreadyLoggedFailure = true;
            throw new Error(message);
        }

        await logEmailDelivery({
            status: 'success',
            template,
            source,
            to,
            cc,
            bcc,
            subject,
            providerMessageId: (data as any)?.id ? String((data as any).id) : undefined,
            metadata,
        });
        return data;
    } catch (error: any) {
        if (!alreadyLoggedFailure) {
            await logEmailDelivery({
                status: 'failure',
                template,
                source,
                to,
                cc,
                bcc,
                subject,
                errorMessage: String(error?.message || 'Unknown send error'),
                metadata,
            });
        }
        throw error;
    }
}

async function getBccRecipients(): Promise<string[]> {
    try {
        const firestore = admin.firestore();
        const settingsDoc = await firestore.collection('system_settings').doc('notifications').get();
        if (!settingsDoc.exists) return [];

        const recipientUids = settingsDoc.data()?.recipientUids || [];
        if (recipientUids.length === 0) return [];
        
        const userRecords = await admin.auth().getUsers(recipientUids.map((uid: string) => ({ uid })));
        
        return userRecords.users
            .map(user => user.email)
            .filter((email): email is string => !!email);

    } catch (error) {
        console.error("Error fetching BCC recipients:", error);
        return [];
    }
}


export const sendApplicationStatusEmail = async (payload: ApplicationStatusPayload) => {
    const { to, subject, memberName, staffName, staffTitle, staffEmail, message, status, includeBcc = true, cc, portalUrl, surveyUrl, healthPlan, hideMessageFromLabel, screenshotLinks } = payload;

    const resend = getResendClient();
    if (!resend) throw new Error('Resend API key is not configured.');

    const bccList = includeBcc ? await getBccRecipients() : [];
    const toLower = String(to || '').trim().toLowerCase();
    const ccList = Array.from(
      new Map(
        (Array.isArray(cc) ? cc : [])
          .map((value) => String(value || '').trim())
          .filter((email) => Boolean(email) && email.toLowerCase() !== toLower)
          .map((email) => [email.toLowerCase(), email])
      ).values()
    );
    const memberCaseName = deriveMemberCaseName(subject, memberName);
    const supportSubject = `CalAIM Question Regarding ${memberCaseName}`;
    const normalizedPlan = String(healthPlan || '').trim().toLowerCase();
    const isKaiser = normalizedPlan.includes('kaiser');
    const isHealthNet = normalizedPlan.includes('health net') || normalizedPlan.includes('healthnet');
    const supportEmail = isHealthNet ? HEALTH_NET_MANAGER_REPLY_TO : APPLICATION_STATUS_REPLY_TO;
    const resolvedStaffTitle =
      String(staffTitle || '').trim() ||
      (isHealthNet ? 'Health Net Care Coordinator' : isKaiser ? 'Kaiser Care Coordinator' : 'Care Coordinator');
    const resolvedStaffEmail = String(staffEmail || '').trim() || supportEmail;
    const resolvedPortalUrl = resolvePortalLoginUrl(
        portalUrl ||
        process.env.NEXT_PUBLIC_APP_URL ||
        process.env.NEXT_PUBLIC_BASE_URL ||
        DEFAULT_PORTAL_LOGIN_URL
    );

    try {
        const emailHtml = await renderAsync(ApplicationStatusEmail({
            memberName,
            staffName,
            message,
            status,
            surveyUrl,
            portalUrl: resolvedPortalUrl,
            supportEmail,
            supportSubject,
            staffTitle: resolvedStaffTitle,
            staffEmail: resolvedStaffEmail,
            hideMessageFromLabel,
            screenshotLinks,
        }) as ReactElement);

        return await sendViaResendWithLog({
            resend,
            from: 'CalAIM Pathfinder <noreply@carehomefinders.com>',
            to: [to],
            cc: ccList,
            bcc: bccList,
            subject,
            html: emailHtml,
            template: 'application_status',
            source: 'sendApplicationStatusEmail',
            metadata: { status, includeBcc, healthPlan: healthPlan || '', ccCount: ccList.length },
            replyTo: [supportEmail],
        });
    } catch (error) {
        console.error('Failed to send email:', error);
        throw error;
    }
};

export const sendReminderEmail = async (payload: ReminderPayload) => {
    const { to, subject, referrerName, memberName, applicationId, incompleteItems, baseUrl, focusRequirementId, cc } = payload;

    const resend = getResendClient();
    if (!resend) throw new Error('Resend API key is not configured.');

    try {
        const toLower = String(to || '').trim().toLowerCase();
        const ccList = Array.from(
          new Map(
            (Array.isArray(cc) ? cc : [])
              .map((value) => String(value || '').trim())
              .filter((email) => Boolean(email) && email.toLowerCase() !== toLower)
              .map((email) => [email.toLowerCase(), email])
          ).values()
        );
        const resolvedFocusRequirementId = String(focusRequirementId || '').trim() || getRequirementFocusId(incompleteItems);
        const emailHtml = await renderAsync(ReminderEmail({
            referrerName,
            memberName,
            applicationId,
            incompleteItems,
            baseUrl,
            focusRequirementId: resolvedFocusRequirementId || undefined,
        }) as ReactElement);

        return await sendViaResendWithLog({
            resend,
            from: 'CalAIM Pathfinder <noreply@carehomefinders.com>',
            to: [to],
            cc: ccList,
            subject,
            html: emailHtml,
            template: 'missing_docs_reminder',
            source: 'sendReminderEmail',
            metadata: { applicationId, ccCount: ccList.length },
        });
    } catch (error) {
        console.error('Failed to send reminder email:', error);
        throw error;
    }
};

export const sendStaffAssignmentEmail = async (payload: StaffAssignmentPayload) => {
    const { to, staffName, memberName, memberMrn, memberCounty, serviceDeliveryFormUrl, serviceDeliveryFormFileName, serviceDeliveryFormFilePath, kaiserStatus, calaimStatus, assignedBy, nextStepsDate, dashboardUrl, alreadyPushedToCaspio } = payload;

    const resend = getResendClient();
    if (!resend) throw new Error('Resend API key is not configured.');
    const resolvedDashboardUrl = resolveAppPathUrl(
      String(dashboardUrl || '').trim() || '/admin/kaiser-tracker'
    );

    const attachments: Array<{ filename: string; content: Buffer }> = [];
    const formUrl = String(serviceDeliveryFormUrl || '').trim();
    const formPath = String(serviceDeliveryFormFilePath || '').trim();
    try {
      let bytes: Buffer | null = null;
      if (formPath) {
        try {
          const { getAdminBucket } = await import('@/firebase-admin');
          const [fileBytes] = await getAdminBucket().file(formPath).download();
          if (fileBytes?.length) bytes = Buffer.from(fileBytes);
        } catch (storageError) {
          console.warn('Could not load Service Request Form from Storage path:', storageError);
        }
      }
      if (!bytes && formUrl) {
        const fileRes = await fetch(formUrl);
        if (fileRes.ok) {
          const fetched = Buffer.from(await fileRes.arrayBuffer());
          if (fetched.length > 0) bytes = fetched;
        }
      }
      if (bytes) {
        attachments.push({
          filename: String(serviceDeliveryFormFileName || '').trim() || 'Service Request Form.pdf',
          content: bytes,
        });
      }
    } catch (attachError) {
      console.warn('Could not attach Service Request Form PDF to assignment email:', attachError);
    }

    try {
        const emailHtml = await renderAsync(StaffAssignmentEmail({
            staffName,
            memberName,
            memberMrn,
            memberCounty,
            serviceDeliveryFormUrl,
            kaiserStatus,
            calaimStatus,
            assignedBy,
            nextStepsDate,
            dashboardUrl: resolvedDashboardUrl,
            alreadyPushedToCaspio: Boolean(alreadyPushedToCaspio),
        }));

        return await sendViaResendWithLog({
            resend,
            from: 'CalAIM Pathfinder <noreply@carehomefinders.com>',
            to: [to],
            subject: `New CalAIM Member Assignment: ${memberName}`,
            html: emailHtml,
            template: 'staff_assignment',
            source: 'sendStaffAssignmentEmail',
            metadata: { memberMrn, memberCounty, attachedServiceDeliveryForm: attachments.length > 0 },
            attachments,
        });
    } catch (error) {
        console.error('Failed to send staff assignment email:', error);
        throw error;
    }
};

export const sendNoteAssignmentEmail = async (payload: NoteAssignmentPayload) => {
    const resend = getResendClient();
    if (!resend) {
        console.warn("RESEND_API_KEY is not set. Skipping note assignment email.");
        return null;
    }

    try {
        const { 
            to, 
            staffName, 
            memberName, 
            noteContent, 
            priority, 
            assignedBy, 
            noteType = 'General',
            source = 'portal',
            clientId2 
        } = payload;

        logger.debug(`📧 Sending note assignment email to ${maskName(staffName)} (${maskEmail(to)})`);

        const emailHtml = await renderAsync(
            NoteAssignmentEmail({
                staffName,
                memberName,
                noteContent,
                priority,
                assignedBy,
                noteType,
                source,
                clientId2
            })
        );

        // BCC admin emails for tracking
        const bccList = [
            'jason@carehomefinders.com'
        ].filter(email => email !== to); // Don't BCC if it's the same as TO

        const data = await sendViaResendWithLog({
            resend,
            from: 'CalAIM Notes <noreply@carehomefinders.com>',
            to: [to],
            bcc: bccList,
            subject: `📝 New ${priority.toUpperCase()} Priority Note Assignment: ${memberName}`,
            html: emailHtml,
            template: 'note_assignment',
            source: 'sendNoteAssignmentEmail',
            metadata: { priority, noteType, source, clientId2 },
        });

        logger.debug(`✅ Note assignment email sent successfully to ${maskEmail(to)}`);
        return data;
    } catch (error) {
        console.error('Failed to send note assignment email:', error);
        throw error;
    }
};

export const sendCsSummaryReminderEmail = async (payload: CsSummaryReminderPayload) => {
    const { to, userName, memberName, applicationId, confirmationUrl, supportEmail } = payload;
    const resend = getResendClient();

    if (!resend) {
        throw new Error('Resend API key is not configured.');
    }

    try {
        const emailHtml = await renderAsync(CsSummaryReminderEmail({
            userName,
            memberName,
            applicationId,
            confirmationUrl,
            supportEmail,
        }));

        const emailText = getCsSummaryReminderEmailText({
            userName,
            memberName,
            applicationId,
            confirmationUrl,
            supportEmail,
        });

        const data = await sendViaResendWithLog({
            resend,
            from: 'CalAIM Pathfinder <noreply@carehomefinders.com>',
            to: [to],
            subject: `Action Required: Complete Your CalAIM Application for ${memberName}`,
            html: emailHtml,
            text: emailText,
            template: 'cs_summary_reminder',
            source: 'sendCsSummaryReminderEmail',
            metadata: { applicationId },
        });

        logger.debug(`✅ CS Summary reminder email sent successfully to ${maskEmail(to)}`);
        return data;
    } catch (error) {
        console.error('Failed to send CS Summary reminder email:', error);
        throw error;
    }
};

export const sendEligibilityCheckConfirmationEmail = async (payload: EligibilityCheckConfirmationPayload) => {
    const resend = getResendClient();
    if (!resend) {
        console.warn("RESEND_API_KEY is not set. Skipping eligibility confirmation email.");
        return null;
    }

    const { to, requesterName, requesterEmail, memberName, healthPlan, county, checkId } = payload;

    try {
        const emailHtml = await renderAsync(
            EligibilityCheckConfirmationEmail({
                requesterName,
                requesterEmail,
                memberName,
                healthPlan,
                county,
                checkId,
            }) as ReactElement
        );

        return await sendViaResendWithLog({
            resend,
            from: 'CalAIM Pathfinder <noreply@carehomefinders.com>',
            to: [to],
            subject: `CalAIM Eligibility Check Confirmation (ID: ${checkId})`,
            html: emailHtml,
            template: 'eligibility_check_confirmation',
            source: 'sendEligibilityCheckConfirmationEmail',
            metadata: { checkId, healthPlan, county },
        });
    } catch (error) {
        console.error('Failed to send eligibility confirmation email:', error);
        throw error;
    }
};

export const sendEligibilityCheckResultEmail = async (payload: EligibilityCheckResultPayload) => {
    const resend = getResendClient();
    if (!resend) {
        console.warn("RESEND_API_KEY is not set. Skipping eligibility result email.");
        return null;
    }

    const { to, requesterName, memberName, healthPlan, county, checkId, result, resultMessage } = payload;

    try {
        const emailHtml = await renderAsync(
            EligibilityCheckResultEmail({
                requesterName,
                memberName,
                healthPlan,
                county,
                checkId,
                result,
                resultMessage,
            }) as ReactElement
        );

        return await sendViaResendWithLog({
            resend,
            from: 'CalAIM Pathfinder <noreply@carehomefinders.com>',
            to: [to],
            subject: `CalAIM Eligibility Check Results (ID: ${checkId})`,
            html: emailHtml,
            template: 'eligibility_check_result',
            source: 'sendEligibilityCheckResultEmail',
            metadata: { checkId, result, healthPlan, county },
        });
    } catch (error) {
        console.error('Failed to send eligibility result email:', error);
        throw error;
    }
};

export const sendAlftUploadEmail = async (payload: AlftUploadPayload) => {
    const resend = getResendClient();
    if (!resend) throw new Error('Resend API key is not configured.');

    const to = String(payload.to || '').trim();
    if (!to) throw new Error('Email recipient is required.');

    const intakeUrl = resolveAppPathUrl(String(payload.intakeUrl || '').trim() || '/admin/alft-tracker');

    const memberName = String(payload.memberName || '').trim() || 'Member';
    const uploaderName = String(payload.uploaderName || '').trim() || 'Social Worker';

    const emailHtml = await renderAsync(
        AlftUploadEmail({
            memberName,
            uploadDate: String(payload.uploadDate || '').trim(),
            kaiserMrn: String(payload.kaiserMrn || '').trim() || undefined,
            uploaderName,
            uploaderEmail: String(payload.uploaderEmail || '').trim() || undefined,
            intakeUrl,
        })
    );

    return await sendViaResendWithLog({
        resend,
        from: 'CalAIM Tracker <noreply@carehomefinders.com>',
        to: [to],
        subject: `ALFT Tool uploaded: ${memberName}`,
        html: emailHtml,
        template: 'alft_upload',
        source: 'sendAlftUploadEmail',
        metadata: { memberName },
    });
};

export const sendAlftWorkflowStartEmail = async (payload: AlftWorkflowStartPayload) => {
    const resend = getResendClient();
    if (!resend) throw new Error('Resend API key is not configured.');

    const to = String(payload.to || '').trim();
    if (!to) throw new Error('Email recipient is required.');

    const baseUrl = resolveAppBaseUrl();
    const loginUrl = resolveAppPathUrl('/sw-login');
    const invoicesUrl = resolveAppPathUrl('/sw-portal/invoices');
    const tierDefinitionsUrl = resolveAppPathUrl('/sw-portal/tier-level-definitions');

    const socialWorkerName = String(payload.socialWorkerName || '').trim() || 'Social Worker';
    const socialWorkerFirstName = String(
      socialWorkerName.includes(',')
        ? socialWorkerName.split(',', 2)[1]
        : socialWorkerName.split(/\s+/, 2)[0]
    )
      .trim()
      .split(/\s+/, 2)[0] || 'Social Worker';
    const memberName = String(payload.memberName || '').trim() || 'Member';
    const mrn = String(payload.mrn || '').trim();
    const assignedBy = String(payload.assignedBy || '').trim();
    const assignedByEmail = String(payload.assignedByEmail || '').trim();
    const assignedByPhone = String(payload.assignedByPhone || '').trim();
    const senderCopyEmail = String(payload.senderCopyEmail || '').trim().toLowerCase();
    const customEmailBody = String(payload.customEmailBody || '').trim();
    const customEmailBodyHtml = customEmailBody ? formatSwEmailBodyHtml(customEmailBody, baseUrl) : '';
    const signaturePhone = DEFAULT_SIGNATURE_PHONE || assignedByPhone;
    const ispContactName = String(payload.ispContactName || '').trim();
    const ispContactRelationship = String(payload.ispContactRelationship || '').trim();
    const ispAddress = String(payload.ispAddress || '').trim();
    const facilityName = String(payload.facilityName || '').trim();
    const facilityType = String(payload.facilityType || '').trim();
    const ispLocation = String(payload.ispLocation || '').trim();
    const ispContactPhone = String(payload.ispContactPhone || '').trim();
    const ispContactEmail = String(payload.ispContactEmail || '').trim();
    const ispContact2First = String(payload.ispContact2First || '').trim();
    const ispContact2Last = String(payload.ispContact2Last || '').trim();
    const ispContact2Relationship = String(payload.ispContact2Relationship || '').trim();
    const ispContact2Phone = String(payload.ispContact2Phone || '').trim();
    const ispContact2Email = String(payload.ispContact2Email || '').trim();
    const assessmentPurpose = String(payload.assessmentPurpose || '').trim();
    const visitLocationSource = String(payload.visitLocationSource || '').trim();
    const askCaregiverOnArrival = Boolean(payload.askCaregiverOnArrival);
    const visitType = formatIspVisitTypeForSwEmail({
      purpose: assessmentPurpose,
      visitLocationSource,
      facilityType,
      facilityName: facilityName || ispLocation,
      askCaregiverOnArrival,
    });
    const visitTypeDetailsHtml = visitType.detailLines.length
      ? `<ul style="margin: 0 0 16px 20px; padding: 0;">${visitType.detailLines
          .map((line) => `<li style="margin: 0 0 6px;">${line}</li>`)
          .join('')}</ul>`
      : '';
    const ispContact2Name = [ispContact2First, ispContact2Last].filter(Boolean).join(' ').trim();
    const formattedAddress = ispAddress || 'Address not provided';
    const secondaryRelationship = ispContact2Relationship || 'Relationship not provided';
    const secondaryContactName = ispContact2Name || 'Not provided';
    const logoUrl = `${baseUrl}/calaimlogopdf.png`;
    const hasSecondaryIspContact = Boolean(ispContact2Name || ispContact2Relationship || ispContact2Phone || ispContact2Email);
    const signatureName = assignedBy || DEFAULT_ALFT_REVIEWER_NAME;
    const signatureEmail = assignedByEmail || DEFAULT_ALFT_REVIEWER_EMAIL;
    const ispContactBlock = formatIspContactBlockForSwEmail({
      contactName: ispContactName,
      relationship: ispContactRelationship,
      phone: ispContactPhone,
      email: ispContactEmail,
      locationType: facilityType,
      facilityName: facilityName || ispLocation,
      visitLocationSource,
      askCaregiverOnArrival,
    });
    const ispContactBlockHtml = ispContactBlock.html;

    const defaultHtml = `
      <div style="font-family: Arial, Helvetica, sans-serif; color: #111827; line-height: 1.5; max-width: 720px; margin: 0 auto; background: #ffffff;">
        <p style="margin: 0 0 16px;">Hi ${socialWorkerFirstName},</p>
        <p style="margin: 0 0 16px;">We have a client who needs a Kaiser ALFT Care Assessment.</p>

        <p style="margin: 0; font-weight: 700;">${visitType.headline}</p>
        ${visitTypeDetailsHtml}

        <p style="margin: 0; font-weight: 700;">Client:</p>
        <p style="margin: 0;"><strong>${memberName}</strong></p>

        <p style="margin: 0 0 16px;"><strong>Medical Record Number:</strong> ${mrn || 'Not provided'}</p>

        <p style="margin: 0; font-weight: 700;">ISP Location:</p>
        <p style="margin: 0;">${facilityName || ispLocation || 'Not provided'}</p>
        <p style="margin: 0;">Type: ${facilityType || 'Not provided'}</p>
        <p style="margin: 0 0 16px;">Address: ${formattedAddress}</p>

        ${ispContactBlockHtml}
        ${hasSecondaryIspContact ? `
        <p style="margin: 0; font-weight: 700;">Secondary ISP Contact:</p>
        <p style="margin: 0;">${secondaryContactName} (${secondaryRelationship})</p>
        <p style="margin: 0;">Tel: ${ispContact2Phone || 'Not provided'}</p>
        <p style="margin: 0 0 16px;">Email: ${ispContact2Email || 'Not provided'}</p>
        ` : ''}

        <p style="margin: 0 0 12px;">
          Please call the ISP contact to confirm the member is still at the RCFE before you visit.
        </p>

        <p style="margin: 0 0 12px;">
          After you log into the Social Worker Portal and open this member, please enter the
          <strong>Expected visit date</strong> (required) for the scheduled assessment. That date is shared with Connections
          staff on the ISP Tracker so we know the visit is scheduled.
        </p>
        <ul style="margin: 0 0 16px 20px; padding: 0;">
          <li style="margin: 0 0 6px;">Log in → open this member → enter Expected visit date (you can Save Draft right away)</li>
          <li style="margin: 0 0 6px;">Complete and submit the ALFT after the visit</li>
        </ul>

        <p style="margin: 0 0 16px;">
          After you submit the ALFT in the portal, it goes to Connections admin for review.
          It may be returned to you for additional edits. If approved, it goes to the RN at Connections
          for final sign-off and final approval.
        </p>

        <p style="margin: 0 0 16px; padding: 10px 12px; background: #eff6ff; border: 1px solid #bfdbfe; border-radius: 8px; color: #1e3a8a;">
          <strong>Who to ask:</strong> you are required to <strong>visit the member in person</strong>. However, the
          member may not be a reliable source for their own care needs, so <strong>most of the questions should be
          answered by the caregiver, facility staff, family</strong>, or other person who knows the member's daily care.
          Please note on the form when someone besides the member answered.
        </p>

        <p style="margin: 0 0 16px; padding: 10px 12px; background: #fffbeb; border: 1px solid #fcd34d; border-radius: 8px; color: #78350f;">
          <strong>Please give the last-page commentary the most attention.</strong> Each ALFT requires
          <strong>extensive commentary on the last page</strong> of the tool (Additional Details / Commentary), and it
          should <strong>summarize the entire form</strong>. The MSW commentary is <strong>reviewed by the RN</strong>, and
          Kaiser gives this commentary heavy weight when deciding
          whether our suggested tier level (reviewed by an RN) is correct, so it must support the tier you suggest.
          Include only information that is <strong>directly relevant to care needs</strong> and tier-level
          decisions — not general or non-clinical remarks. You must confirm this before you can submit.
        </p>

        <p style="margin: 0 0 16px; padding: 10px 12px; background: #f5f3ff; border: 1px solid #ddd6fe; border-radius: 8px; color: #4c1d95;">
          <strong>Tier level wording:</strong> before you write the CS Summary / commentary, please review the
          <a href="${tierDefinitionsUrl}" style="color: #1d4ed8; font-weight: 600;">Tier Level Descriptions</a>
          for the wording that should be used for each tier. It has plain-language summaries, words to use and avoid,
          example sentences, a search box, and a PDF download.
        </p>

        <p style="margin: 0 0 16px; padding: 10px 12px; background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 8px; color: #14532d;">
          <strong>Invoicing:</strong> after you complete the assessment and submit it in the portal, you will submit an
          invoice to Connections for the member visit: <strong>$45/hour for a two-hour visit ($90)</strong>, plus
          <strong>$20 for gas per day</strong> (gas is paid once per day, even if you complete more than one ISP that day).
          You can track the progress of your invoices anytime through the
          <a href="${invoicesUrl}" style="color: #1d4ed8; font-weight: 600;">My Invoices</a> link at the top of the
          Social Worker Portal. You can submit your invoice as soon as you complete the ISP; you do not need to wait for
          admin review. The invoice only becomes payable after Connections admin approves your ISP (if it is returned
          for revisions, the invoice stays on hold until you resubmit and it is approved).
          <strong>All invoices paid within a month are paid at the beginning of the next month.</strong>
        </p>

        <p style="margin: 0 0 8px;">
          To complete the ALFT and signature workflow, sign in here:
          <a href="${loginUrl}" style="margin-left: 6px; color: #1d4ed8;">${loginUrl}</a>
        </p>
        <p style="margin: 0 0 16px; padding: 10px 12px; background: #eff6ff; border: 1px solid #bfdbfe; border-radius: 8px; color: #1e3a8a;">
          <strong>First time using the Social Worker Portal?</strong>
          On the login page, choose <strong>Forgot password</strong> with this email address to set your password and activate your account. Then sign in and open the ALFT queue.
        </p>

        <p style="margin: 0 0 10px;">If you have any questions, please feel free to contact me.</p>
        <p style="margin: 0;">Regards,</p>
        <p style="margin: 0;">—</p>
        <p style="margin: 0;">${signatureName}</p>
        <p style="margin: 0;">${signatureEmail}</p>
        <p style="margin: 0;">${signaturePhone || 'No sender phone listed'}</p>
        <p style="margin: 0;">Connections Care Home Consultants</p>
        <div style="margin: 10px 0 0;">
          <img src="${logoUrl}" alt="Connections CalAIM" style="height: 44px; width: auto; display: block;" />
        </div>
      </div>
    `;
    const html = customEmailBodyHtml
      ? `
      <div style="font-family: Arial, Helvetica, sans-serif; color: #111827; line-height: 1.5; max-width: 720px; margin: 0 auto; background: #ffffff;">
        <div style="white-space: normal; font-size: 14px; line-height: 1.5; margin-bottom: 12px;">${customEmailBodyHtml}</div>
        <p style="margin: 0 0 8px;">
          To complete the ALFT and signature workflow, sign in here:
          <a href="${loginUrl}" style="margin-left: 6px; color: #1d4ed8; font-weight: 600;">${loginUrl}</a>
        </p>
        <p style="margin: 0 0 16px; padding: 10px 12px; background: #eff6ff; border: 1px solid #bfdbfe; border-radius: 8px; color: #1e3a8a;">
          <strong>First time using the Social Worker Portal?</strong>
          On the login page, choose <strong>Forgot password</strong> with this email address to set your password and activate your account. Then sign in and open the ALFT queue.
        </p>
        <p style="margin: 0 0 10px;">If you have any questions, please feel free to contact me.</p>
        <p style="margin: 0;">Regards,</p>
        <p style="margin: 0;">—</p>
        <p style="margin: 0;">${signatureName}</p>
        <p style="margin: 0;">${signatureEmail}</p>
        <p style="margin: 0;">${signaturePhone || 'No sender phone listed'}</p>
        <p style="margin: 0;">Connections Care Home Consultants</p>
        <div style="margin: 10px 0 0;">
          <img src="${logoUrl}" alt="Connections CalAIM" style="height: 44px; width: auto; display: block;" />
        </div>
      </div>
    `
      : defaultHtml;

    const bccList = senderCopyEmail && senderCopyEmail !== to.toLowerCase() ? [senderCopyEmail] : [];

    return await sendViaResendWithLog({
        resend,
        from: 'CalAIM Tracker <noreply@carehomefinders.com>',
        to: [to],
        bcc: bccList,
        subject: `ALFT assigned (${visitType.subjectTag}): ${memberName}`,
        html,
        template: 'alft_workflow_start',
        source: 'sendAlftWorkflowStartEmail',
        metadata: {
          memberName,
          mrn,
          assessmentPurpose: assessmentPurpose || null,
          visitLocationSource: visitLocationSource || null,
          visitSubjectTag: visitType.subjectTag,
        },
    });
};

export const sendAlftManagerWorkflowStageEmail = async (payload: AlftManagerWorkflowStagePayload) => {
    const resend = getResendClient();
    if (!resend) throw new Error('Resend API key is not configured.');

    const to = String(payload.to || '').trim();
    if (!to) throw new Error('Email recipient is required.');

    const actionUrl = resolveAppPathUrl(String(payload.actionUrl || '').trim() || '/admin/alft-tracker');
    const memberName = String(payload.memberName || '').trim() || 'Member';
    const mrn = String(payload.mrn || '').trim();
    const stageLabel = String(payload.stageLabel || '').trim() || 'Workflow update';
    const nextAction = String(payload.nextAction || '').trim() || 'Please review and continue workflow.';
    const triggeredBy = String(payload.triggeredBy || '').trim();
    const managerName = String(payload.managerName || '').trim() || 'there';
    const assessmentTypeLabel = formatIspAssessmentTypeLabel(payload.assessmentPurpose);
    const assessmentTypeHtml = assessmentTypeLabel
      ? `<p style="margin: 0 0 14px; color: #334155;"><strong>Assessment type:</strong> ${assessmentTypeLabel}</p>`
      : '';

    const html = `
      <div style="font-family: Arial, Helvetica, sans-serif; color: #0f172a; line-height: 1.5; max-width: 620px;">
        <div style="background: linear-gradient(135deg, #f0f9ff 0%, #ede9fe 100%); border-radius: 12px 12px 0 0; border: 1px solid #c4b5fd; border-bottom: none; padding: 20px 24px;">
          <p style="margin: 0; color: #6d28d9; font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; font-weight: 700;">CalAIM ALFT Workflow</p>
          <h2 style="margin: 6px 0 0; color: #0f172a; font-size: 20px;">Manager workflow update</h2>
        </div>
        <div style="border: 1px solid #c4b5fd; border-top: none; border-radius: 0 0 12px 12px; padding: 24px; background: #ffffff;">
          <p style="margin: 0 0 10px;">Hi ${managerName},</p>
          <p style="margin: 0 0 14px;">
            <strong>${memberName}</strong>${mrn ? ` (MRN: ${mrn})` : ''} reached:
            <strong> ${stageLabel}</strong>
          </p>
          ${assessmentTypeHtml}
          <p style="margin: 0 0 14px; color: #334155;">
            <strong>Next action:</strong> ${nextAction}
          </p>
          ${triggeredBy ? `<p style="margin: 0 0 14px; color: #334155;">Triggered by: <strong>${triggeredBy}</strong></p>` : ''}
          <p style="margin: 0 0 14px;">
            <a href="${actionUrl}" style="background: #4338ca; color: #fff; text-decoration: none; padding: 10px 14px; border-radius: 8px; display: inline-block; font-weight: 600;">
              Open ALFT Detail Tracker
            </a>
          </p>
          <p style="margin: 0; color: #64748b; font-size: 12px;">${actionUrl}</p>
        </div>
      </div>
    `;

    return await sendViaResendWithLog({
        resend,
        from: 'CalAIM Tracker <noreply@carehomefinders.com>',
        to: [to],
        subject: assessmentTypeLabel
          ? `ALFT manager update (${assessmentTypeLabel}): ${memberName} — ${stageLabel}`
          : `ALFT manager update: ${memberName} — ${stageLabel}`,
        html,
        template: 'alft_manager_workflow_stage',
        source: 'sendAlftManagerWorkflowStageEmail',
        metadata: { memberName, stageLabel, assessmentPurpose: payload.assessmentPurpose || null },
    });
};

export const sendAlftReturnToSwEmail = async (payload: AlftReturnToSwPayload) => {
    const resend = getResendClient();
    if (!resend) throw new Error('Resend API key is not configured.');

    const to = String(payload.to || '').trim();
    if (!to) throw new Error('Email recipient is required.');

    const actionUrl = resolveAppPathUrl(String(payload.actionUrl || '/sw-portal/alft-upload').trim());

    const socialWorkerName = String(payload.socialWorkerName || '').trim() || 'Social Worker';
    const memberName = String(payload.memberName || '').trim() || 'Member';
    const mrn = String(payload.mrn || '').trim();
    const reason = String(payload.reason || '').trim() || 'Manager requested revisions before approval.';
    const returnedBy = String(payload.returnedBy || '').trim() || 'Manager';

    const html = `
      <div style="font-family: Arial, Helvetica, sans-serif; color: #0f172a; line-height: 1.5; max-width: 620px;">
        <div style="background: linear-gradient(135deg, #dbeafe 0%, #e0f2fe 100%); border: 1px solid #bfdbfe; border-bottom: none; border-radius: 12px 12px 0 0; padding: 20px 24px;">
          <p style="margin: 0; color: #1d4ed8; font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; font-weight: 700;">CalAIM ALFT Workflow</p>
          <h2 style="margin: 6px 0 0; color: #0f172a; font-size: 20px;">ALFT update requested</h2>
        </div>
        <div style="border: 1px solid #bfdbfe; border-top: none; border-radius: 0 0 12px 12px; padding: 24px; background: #ffffff;">
          <p style="margin: 0 0 10px;">Hi ${socialWorkerName},</p>
          <p style="margin: 0 0 14px;">
            Please make a few updates to the ALFT form for <strong>${memberName}</strong>${mrn ? ` (MRN: ${mrn})` : ''}, then resubmit.
          </p>
          <p style="margin: 0 0 14px; color: #334155;">
            <strong>Requested updates:</strong> ${reason}
          </p>
          <p style="margin: 0 0 14px; color: #334155;">
            Requested by: <strong>${returnedBy}</strong>
          </p>
          <p style="margin: 0 0 14px;">
            <a href="${actionUrl}" style="background: #2563eb; color: #fff; text-decoration: none; padding: 10px 14px; border-radius: 8px; display: inline-block; font-weight: 600;">
              Open SW Portal ALFT Form
            </a>
          </p>
          <p style="margin: 0; color: #64748b; font-size: 12px;">${actionUrl}</p>
        </div>
      </div>
    `;

    return await sendViaResendWithLog({
        resend,
        from: 'CalAIM Tracker <noreply@carehomefinders.com>',
        to: [to],
        subject: `ALFT update requested: ${memberName}`,
        html,
        template: 'alft_return_to_sw',
        source: 'sendAlftReturnToSwEmail',
        metadata: { memberName, mrn },
    });
};

export const sendAlftSwInviteCancelledEmail = async (payload: AlftSwInviteCancelledPayload) => {
    const resend = getResendClient();
    if (!resend) throw new Error('Resend API key is not configured.');

    const to = String(payload.to || '').trim();
    if (!to) throw new Error('Email recipient is required.');

    const socialWorkerName = String(payload.socialWorkerName || '').trim() || 'Social Worker';
    const socialWorkerFirstName = String(
      socialWorkerName.includes(',')
        ? socialWorkerName.split(',', 2)[1]
        : socialWorkerName.split(/\s+/, 2)[0]
    )
      .trim()
      .split(/\s+/, 2)[0] || 'Social Worker';
    const memberName = String(payload.memberName || '').trim() || 'Member';
    const mrn = String(payload.mrn || '').trim();
    const reason = String(payload.reason || '').trim();
    const cancelledBy = String(payload.cancelledBy || '').trim() || 'Connections staff';

    const html = `
      <div style="font-family: Arial, Helvetica, sans-serif; color: #0f172a; line-height: 1.5; max-width: 620px;">
        <div style="background: linear-gradient(135deg, #fee2e2 0%, #fecaca 100%); border: 1px solid #fca5a5; border-bottom: none; border-radius: 12px 12px 0 0; padding: 20px 24px;">
          <p style="margin: 0; color: #b91c1c; font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; font-weight: 700;">CalAIM ALFT Workflow</p>
          <h2 style="margin: 6px 0 0; color: #0f172a; font-size: 20px;">ISP request cancelled</h2>
        </div>
        <div style="border: 1px solid #fca5a5; border-top: none; border-radius: 0 0 12px 12px; padding: 24px; background: #ffffff;">
          <p style="margin: 0 0 10px;">Hi ${socialWorkerFirstName},</p>
          <p style="margin: 0 0 14px;">
            The Kaiser ALFT / ISP assessment request for <strong>${memberName}</strong>${mrn ? ` (MRN: ${mrn})` : ''}
            has been cancelled. You no longer need to complete this visit, and the member will no longer appear in your SW Portal queue.
          </p>
          ${
            reason
              ? `<p style="margin: 0 0 14px; color: #334155;"><strong>Note from staff:</strong> ${reason
                  .replace(/&/g, '&amp;')
                  .replace(/</g, '&lt;')
                  .replace(/>/g, '&gt;')}</p>`
              : ''
          }
          <p style="margin: 0; color: #64748b; font-size: 12px;">Cancelled by ${cancelledBy}.</p>
        </div>
      </div>
    `;

    return await sendViaResendWithLog({
        resend,
        from: 'CalAIM Tracker <noreply@carehomefinders.com>',
        to: [to],
        subject: `ISP request cancelled: ${memberName}`,
        html,
        template: 'alft_sw_invite_cancelled',
        source: 'sendAlftSwInviteCancelledEmail',
        metadata: { memberName, mrn },
    });
};

export async function buildIspDailyActionReminderEmailContent(payload: IspDailyActionReminderPayload) {
    const actionUrl = resolveAppPathUrl(String(payload.actionUrl || '/').trim() || '/');

    const recipientName = String(payload.recipientName || '').trim() || 'Team member';
    const memberName = String(payload.memberName || '').trim() || 'Member';
    const mrn = String(payload.mrn || '').trim();
    const stageLabel = String(payload.stageLabel || '').trim() || 'Action needed';
    const nextAction = String(payload.nextAction || '').trim() || 'Please complete your next ISP step.';
    const additionalNote = String(payload.additionalNote || '').trim();
    const role = String(payload.recipientRole || '').trim().toLowerCase();
    const roleLabel = role === 'msw' ? 'Social Worker' : role === 'rn' ? 'RN' : 'Admin reviewer';
    const ctaLabel =
      role === 'msw' ? 'Open SW Portal' : role === 'rn' ? 'Open RN review' : 'Open ALFT Detail Tracker';
    const isManual = Boolean(payload.isManual);
    const heading = isManual ? 'Action needed reminder' : 'Daily reminder — action needed';
    const footerNote = isManual
      ? 'This reminder was sent manually from the ISP Tracker.'
      : 'Daily reminders can be turned off per member on the ISP Tracker page.';
    const subjectOverride = String(payload.customSubject || '').trim();
    const subject = subjectOverride || `ISP action needed: ${memberName} — ${stageLabel}`;

    const html = `
      <div style="font-family: Arial, Helvetica, sans-serif; color: #0f172a; line-height: 1.5; max-width: 620px;">
        <div style="background: linear-gradient(135deg, #fff7ed 0%, #ffedd5 100%); border: 1px solid #fdba74; border-bottom: none; border-radius: 12px 12px 0 0; padding: 20px 24px;">
          <p style="margin: 0; color: #c2410c; font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; font-weight: 700;">CalAIM ISP Action Reminder</p>
          <h2 style="margin: 6px 0 0; color: #0f172a; font-size: 20px;">${heading}</h2>
        </div>
        <div style="border: 1px solid #fdba74; border-top: none; border-radius: 0 0 12px 12px; padding: 24px; background: #ffffff;">
          <p style="margin: 0 0 10px;">Hi ${recipientName},</p>
          <p style="margin: 0 0 14px;">
            You are the <strong>${roleLabel}</strong> with the next step for
            <strong>${memberName}</strong>${mrn ? ` (MRN: ${mrn})` : ''}.
          </p>
          <p style="margin: 0 0 8px; color: #334155;"><strong>Current stage:</strong> ${stageLabel}</p>
          <p style="margin: 0 0 14px; color: #334155;"><strong>Next action:</strong> ${nextAction}</p>
          ${
            additionalNote
              ? `<p style="margin: 0 0 14px; color: #334155; white-space: pre-wrap;">${additionalNote
                  .replace(/&/g, '&amp;')
                  .replace(/</g, '&lt;')
                  .replace(/>/g, '&gt;')}</p>`
              : ''
          }
          <p style="margin: 0 0 14px;">
            <a href="${actionUrl}" style="background: #ea580c; color: #fff; text-decoration: none; padding: 10px 14px; border-radius: 8px; display: inline-block; font-weight: 600;">
              ${ctaLabel}
            </a>
          </p>
          <p style="margin: 0; color: #64748b; font-size: 12px;">${actionUrl}</p>
          <p style="margin: 14px 0 0; color: #94a3b8; font-size: 11px;">
            ${footerNote}
          </p>
        </div>
      </div>
    `;

    const textPreview = [
      `Hi ${recipientName},`,
      '',
      `You are the ${roleLabel} with the next step for ${memberName}${mrn ? ` (MRN: ${mrn})` : ''}.`,
      `Current stage: ${stageLabel}`,
      `Next action: ${nextAction}`,
      additionalNote ? `\n${additionalNote}` : '',
      '',
      `${ctaLabel}: ${actionUrl}`,
    ]
      .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
      .join('\n')
      .trim();

    return {
      subject,
      html,
      textPreview,
      actionUrl,
      recipientName,
      roleLabel,
      stageLabel,
      nextAction,
      memberName,
      mrn,
      ctaLabel,
    };
}

export const sendIspDailyActionReminderEmail = async (payload: IspDailyActionReminderPayload) => {
    const resend = getResendClient();
    if (!resend) throw new Error('Resend API key is not configured.');

    const to = String(payload.to || '').trim();
    if (!to) throw new Error('Email recipient is required.');

    const content = await buildIspDailyActionReminderEmailContent(payload);
    const role = String(payload.recipientRole || '').trim().toLowerCase();
    const isManual = Boolean(payload.isManual);

    return await sendViaResendWithLog({
        resend,
        from: 'CalAIM Tracker <noreply@carehomefinders.com>',
        to: [to],
        subject: content.subject,
        html: content.html,
        template: isManual ? 'isp_manual_action_reminder' : 'isp_daily_action_reminder',
        source: 'sendIspDailyActionReminderEmail',
        metadata: {
          memberName: content.memberName,
          mrn: content.mrn,
          role,
          stageLabel: content.stageLabel,
          isManual,
          customized: Boolean(String(payload.customSubject || '').trim() || String(payload.additionalNote || '').trim()),
        },
    });
};

export const sendSwClinicalFilesUpdatedEmail = async (payload: SwClinicalFilesUpdatedPayload) => {
    const resend = getResendClient();
    if (!resend) throw new Error('Resend API key is not configured.');

    const to = String(payload.to || '').trim();
    if (!to) throw new Error('Email recipient is required.');

    const portalUrl = resolveAppPathUrl(String(payload.portalUrl || '/sw-login').trim());

    const socialWorkerName = String(payload.socialWorkerName || '').trim() || 'Social Worker';
    const memberName = String(payload.memberName || '').trim() || 'Member';
    const mrn = String(payload.mrn || '').trim();
    const uploadedBy = String(payload.uploadedBy || '').trim() || 'Admin';
    const fileLabels = (Array.isArray(payload.fileLabels) ? payload.fileLabels : [])
      .map((label) => String(label || '').trim())
      .filter(Boolean);
    const fileListHtml = fileLabels.length
      ? `<ul style="margin: 0 0 14px 18px; padding: 0;">${fileLabels
          .map((label) => `<li style="margin: 0 0 4px;">${label}</li>`)
          .join('')}</ul>`
      : `<p style="margin: 0 0 14px;">A new clinical file was uploaded for this member.</p>`;

    const html = `
      <div style="font-family: Arial, Helvetica, sans-serif; color: #0f172a; line-height: 1.5; max-width: 620px;">
        <div style="background: #ecfdf5; border: 1px solid #a7f3d0; border-bottom: none; border-radius: 12px 12px 0 0; padding: 20px 24px;">
          <p style="margin: 0; color: #047857; font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; font-weight: 700;">CalAIM ISP / ALFT</p>
          <h2 style="margin: 6px 0 0; color: #0f172a; font-size: 20px;">New clinical file uploaded</h2>
        </div>
        <div style="border: 1px solid #a7f3d0; border-top: none; border-radius: 0 0 12px 12px; padding: 24px; background: #ffffff;">
          <p style="margin: 0 0 10px;">Hi ${socialWorkerName},</p>
          <p style="margin: 0 0 14px;">
            New clinical file(s) were uploaded for <strong>${memberName}</strong>${mrn ? ` (MRN: ${mrn})` : ''} for your ISP / ALFT review.
          </p>
          ${fileListHtml}
          <p style="margin: 0 0 14px; color: #334155;">Uploaded by: <strong>${uploadedBy}</strong></p>
          <p style="margin: 0 0 14px;">
            Please sign in to the social worker portal to review the file(s) with the member assessment.
          </p>
          <p style="margin: 0 0 8px;">
            <a href="${portalUrl}" style="background: #059669; color: #fff; text-decoration: none; padding: 10px 14px; border-radius: 8px; display: inline-block; font-weight: 600;">
              Open social worker portal
            </a>
          </p>
          <p style="margin: 0; color: #64748b; font-size: 12px;">${portalUrl}</p>
        </div>
      </div>
    `;

    return await sendViaResendWithLog({
        resend,
        from: 'CalAIM Tracker <noreply@carehomefinders.com>',
        to: [to],
        subject: `New clinical file uploaded: ${memberName}`,
        html,
        template: 'sw_clinical_files_updated',
        source: 'sendSwClinicalFilesUpdatedEmail',
        metadata: { memberName, mrn, fileCount: fileLabels.length },
    });
};

export const sendSwRosterAssignmentEmail = async (payload: SwRosterAssignmentPayload) => {
    const resend = getResendClient();
    if (!resend) throw new Error('Resend API key is not configured.');

    const to = String(payload.to || '').trim();
    if (!to || !to.includes('@')) throw new Error('Email recipient is required.');

    const portalUrl = resolveAppPathUrl(String(payload.portalUrl || '/sw-portal').trim());

    const socialWorkerName = String(payload.socialWorkerName || '').trim() || 'Social Worker';
    const memberName = String(payload.memberName || '').trim() || 'Member';
    const memberId = String(payload.memberId || '').trim();
    const mrn = String(payload.mrn || '').trim();
    const county = String(payload.county || '').trim();
    const assignedBy = String(payload.assignedBy || '').trim() || 'CalAIM Team';
    const reason = String(payload.reason || '').trim();

    const html = `
      <div style="font-family: Arial, Helvetica, sans-serif; color: #0f172a; line-height: 1.5; max-width: 620px;">
        <div style="background: #eff6ff; border: 1px solid #bfdbfe; border-bottom: none; border-radius: 12px 12px 0 0; padding: 20px 24px;">
          <p style="margin: 0; color: #1d4ed8; font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; font-weight: 700;">CalAIM Social Worker Roster</p>
          <h2 style="margin: 6px 0 0; color: #0f172a; font-size: 20px;">New member assignment</h2>
        </div>
        <div style="border: 1px solid #bfdbfe; border-top: none; border-radius: 0 0 12px 12px; padding: 24px; background: #ffffff;">
          <p style="margin: 0 0 10px;">Hi ${socialWorkerName},</p>
          <p style="margin: 0 0 14px;">
            You have been assigned <strong>${memberName}</strong>${mrn ? ` (MRN: ${mrn})` : ''}${memberId ? ` · Client_ID2: ${memberId}` : ''} on the social worker roster.
          </p>
          ${county ? `<p style="margin: 0 0 14px; color: #334155;">County: <strong>${county}</strong></p>` : ''}
          <p style="margin: 0 0 14px; color: #334155;">Assigned by: <strong>${assignedBy}</strong></p>
          ${reason ? `<p style="margin: 0 0 14px; color: #334155;">Note: ${reason}</p>` : ''}
          <p style="margin: 0 0 14px;">
            Please sign in to the social worker portal to review this member on your roster.
          </p>
          <p style="margin: 0 0 8px;">
            <a href="${portalUrl}" style="background: #2563eb; color: #fff; text-decoration: none; padding: 10px 14px; border-radius: 8px; display: inline-block; font-weight: 600;">
              Open social worker portal
            </a>
          </p>
          <p style="margin: 0; color: #64748b; font-size: 12px;">${portalUrl}</p>
        </div>
      </div>
    `;

    return await sendViaResendWithLog({
        resend,
        from: 'CalAIM Tracker <noreply@carehomefinders.com>',
        to: [to],
        subject: `New social worker assignment: ${memberName}`,
        html,
        template: 'sw_roster_assignment',
        source: 'sendSwRosterAssignmentEmail',
        metadata: { memberName, memberId, mrn },
    });
};

export const sendAlftSignatureRequestEmail = async (payload: AlftSignatureRequestPayload) => {
    const resend = getResendClient();
    if (!resend) throw new Error('Resend API key is not configured.');

    const to = String(payload.to || '').trim();
    if (!to) throw new Error('Email recipient is required.');

    const baseUrl = resolveAppBaseUrl();
    const signUrl = resolveAppPathUrl(String(payload.signUrl || '').trim() || '/sw-login');
    const trackerUrlRaw = String(payload.trackerUrl || '').trim();
    const trackerUrl = trackerUrlRaw ? resolveAppPathUrl(trackerUrlRaw) : undefined;

    const emailHtml = await renderAsync(
        AlftSignatureRequestEmail({
            recipientName: String(payload.recipientName || '').trim() || 'Staff',
            recipientRoleLabel: payload.recipientRoleLabel,
            memberName: String(payload.memberName || '').trim() || 'Member',
            mrn: String(payload.mrn || '').trim() || undefined,
            reviewedDateLabel: String(payload.reviewedDateLabel || '').trim() || undefined,
            signUrl,
            trackerUrl,
            staffNote: String(payload.staffNote || '').trim() || undefined,
            logoUrl: `${baseUrl}/ils-logo.png`,
        })
    );

    const memberName = String(payload.memberName || '').trim() || 'Member';
    const isRn = String(payload.recipientRoleLabel || '').toUpperCase() === 'RN';
    const isResend = Boolean(String(payload.staffNote || '').trim());
    return await sendViaResendWithLog({
        resend,
        from: 'CalAIM Tracker <noreply@carehomefinders.com>',
        to: [to],
        subject: isRn
          ? isResend
            ? `ALFT re-sent for RN signature — ${memberName}`
            : `Ready for RN review — ${memberName}`
          : `Signature requested (${payload.recipientRoleLabel}) — ${memberName}`,
        html: emailHtml,
        template: 'alft_signature_request',
        source: 'sendAlftSignatureRequestEmail',
        metadata: { recipientRole: payload.recipientRoleLabel, memberName, isResend },
    });
};

export const sendAlftCompletedWorkflowEmail = async (payload: AlftCompletedWorkflowPayload) => {
    const resend = getResendClient();
    if (!resend) throw new Error('Resend API key is not configured.');

    const to = String(payload.to || '').trim();
    if (!to) throw new Error('Email recipient is required.');

    const memberName = String(payload.memberName || '').trim() || 'Member';
    const mrn = String(payload.mrn || '').trim();
    const intakeId = String(payload.intakeId || '').trim();
    const summary = String(payload.summary || '').trim();
    const packetUrl = String(payload.packetUrl || '').trim();
    const signaturePageUrl = String(payload.signaturePageUrl || '').trim();
    const originals = Array.isArray(payload.originalFiles) ? payload.originalFiles : [];
    const revisions = Array.isArray(payload.revisionFiles) ? payload.revisionFiles : [];

    const listItems = [
        ...(packetUrl ? [`<li><a href="${packetUrl}">Final packet PDF</a></li>`] : []),
        ...(signaturePageUrl ? [`<li><a href="${signaturePageUrl}">Signature page PDF</a></li>`] : []),
        ...originals
            .slice(0, 10)
            .map((f) => {
                const name = String(f?.fileName || 'Original attachment');
                const url = String(f?.downloadURL || '').trim();
                return url ? `<li><a href="${url}">Original: ${name}</a></li>` : '';
            })
            .filter(Boolean),
        ...revisions
            .slice(0, 10)
            .map((f) => {
                const name = String(f?.fileName || 'Revision attachment');
                const url = String(f?.downloadURL || '').trim();
                return url ? `<li><a href="${url}">Revision: ${name}</a></li>` : '';
            })
            .filter(Boolean),
    ];

    const html = `
      <div style="font-family: Arial, Helvetica, sans-serif; color: #0f172a; line-height: 1.5; max-width: 600px;">
        <div style="background: #0f172a; border-radius: 10px 10px 0 0; padding: 20px 24px;">
          <p style="margin: 0; color: #94a3b8; font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em;">ILS Health — CalAIM ALFT Workflow</p>
          <h2 style="margin: 6px 0 0; color: #ffffff; font-size: 20px;">Completed ALFT Assessment</h2>
        </div>

        <div style="border: 1px solid #e2e8f0; border-top: none; border-radius: 0 0 10px 10px; padding: 24px;">
          <p style="margin: 0 0 16px; color: #334155;">
            Hi Jocelyn — the following Kaiser member's ALF Transition Assessment has been completed, reviewed, and signed by the MSW and RN.
            The Kaiser manager (Deydry) has approved it for submission. Please find the documents below.
          </p>

          <table style="width: 100%; border-collapse: collapse; margin-bottom: 20px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px;">
            <tr>
              <td style="padding: 10px 14px; font-size: 12px; color: #64748b; width: 110px; border-bottom: 1px solid #e2e8f0;">Member</td>
              <td style="padding: 10px 14px; font-size: 14px; font-weight: 600; border-bottom: 1px solid #e2e8f0;">${memberName}</td>
            </tr>
            ${mrn ? `
            <tr>
              <td style="padding: 10px 14px; font-size: 12px; color: #64748b; border-bottom: 1px solid #e2e8f0;">Kaiser MRN</td>
              <td style="padding: 10px 14px; font-size: 14px; font-family: monospace; border-bottom: 1px solid #e2e8f0;">${mrn}</td>
            </tr>` : ''}
            ${summary ? `
            <tr>
              <td style="padding: 10px 14px; font-size: 12px; color: #64748b; vertical-align: top;">Summary</td>
              <td style="padding: 10px 14px; font-size: 13px; color: #334155;">${summary}</td>
            </tr>` : ''}
          </table>

          <h3 style="margin: 0 0 10px; font-size: 14px; color: #0f172a;">Documents</h3>
          ${listItems.length > 0
            ? `<ul style="margin: 0 0 20px; padding-left: 20px; font-size: 14px; line-height: 2;">
                ${listItems.join('')}
               </ul>`
            : `<p style="color: #94a3b8; font-size: 13px; margin-bottom: 20px;">
                No PDF links generated — the assessment was submitted as a digital form.
                Log in to the admin portal to access the form data directly.
               </p>`
          }

          <div style="background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 8px; padding: 14px; margin-bottom: 20px;">
            <p style="margin: 0; font-size: 13px; color: #166534;">
              <strong>Action needed:</strong> Please download the final packet PDF and submit it to Kaiser per ILS protocol.
              If you have any questions, contact Deydry or the ILS admin team.
            </p>
          </div>

          <p style="font-size: 11px; color: #94a3b8; margin: 0;">
            Intake ID: ${intakeId || '—'} &nbsp;·&nbsp; Sent automatically by CalAIM Tracker ALFT workflow.
          </p>
        </div>
      </div>
    `;

    return await sendViaResendWithLog({
        resend,
        from: 'CalAIM Tracker <noreply@carehomefinders.com>',
        to: [to],
        subject: `ALFT completed: ${memberName}`,
        html,
        template: 'alft_completed_workflow',
        source: 'sendAlftCompletedWorkflowEmail',
        metadata: { intakeId, memberName },
    });
};

/** Notify SW that ALFT received final approval — invoice is submitted/tracked in the app (not Caspio). */
export const sendAlftFinalApprovalSwClaimEmail = async (payload: AlftFinalApprovalSwClaimPayload) => {
    const resend = getResendClient();
    if (!resend) throw new Error('Resend API key is not configured.');

    const to = String(payload.to || '').trim();
    if (!to) throw new Error('Email recipient is required.');

    const socialWorkerName = String(payload.socialWorkerName || '').trim() || 'Social Worker';
    const firstName =
      (socialWorkerName.includes(',')
        ? socialWorkerName.split(',', 2)[1]
        : socialWorkerName.split(/\s+/, 2)[0]
      )
        ?.trim()
        .split(/\s+/, 2)[0] || 'Social Worker';
    const memberName = String(payload.memberName || '').trim() || 'Member';
    const mrn = String(payload.mrn || '').trim();
    const invoicesUrl = resolveAppPathUrl('/sw-portal/invoices');

    const html = `
      <div style="font-family: Arial, Helvetica, sans-serif; color: #0f172a; line-height: 1.5; max-width: 620px;">
        <div style="background: linear-gradient(135deg, #ecfdf5 0%, #d1fae5 100%); border: 1px solid #6ee7b7; border-bottom: none; border-radius: 12px 12px 0 0; padding: 20px 24px;">
          <p style="margin: 0; color: #047857; font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; font-weight: 700;">CalAIM ALFT Workflow</p>
          <h2 style="margin: 6px 0 0; color: #0f172a; font-size: 20px;">Final approval — your invoice is in the app</h2>
        </div>
        <div style="border: 1px solid #6ee7b7; border-top: none; border-radius: 0 0 12px 12px; padding: 24px; background: #ffffff;">
          <p style="margin: 0 0 10px;">Hi ${firstName},</p>
          <p style="margin: 0 0 14px;">
            The ALFT for <strong>${memberName}</strong>${mrn ? ` (MRN: ${mrn})` : ''} has received
            <strong>final approval</strong>.
          </p>
          <p style="margin: 0 0 14px; color: #334155;">
            Claims are no longer submitted through Caspio. If you have not already, please
            <strong>submit your invoice for this visit in the Social Worker Portal</strong>
            ($45/hour for a two-hour visit, plus $20 for gas per day). You can track the progress of your invoices
            anytime under <strong>My Invoices</strong>. Your ISP is approved, so your invoice is now payable. All
            invoices paid within a month are paid at the beginning of the next month.
          </p>
          <p style="margin: 0 0 14px;">
            <a href="${invoicesUrl}" style="background: #059669; color: #fff; text-decoration: none; padding: 10px 14px; border-radius: 8px; display: inline-block; font-weight: 600;">
              Open My Invoices
            </a>
          </p>
          <p style="margin: 0; color: #64748b; font-size: 12px;">${invoicesUrl}</p>
        </div>
      </div>
    `;

    return await sendViaResendWithLog({
        resend,
        from: 'CalAIM Tracker <noreply@carehomefinders.com>',
        to: [to],
        subject: `ALFT final approval — submit your invoice in the app: ${memberName}`,
        html,
        template: 'alft_final_approval_sw_claim',
        source: 'sendAlftFinalApprovalSwClaimEmail',
        metadata: { memberName, mrn: mrn || null },
    });
};

export const sendRoomBoardTierAgreementInviteEmail = async (payload: RoomBoardTierAgreementInvitePayload) => {
    const resend = getResendClient();
    if (!resend) throw new Error('Resend API key is not configured.');

    const to = String(payload.to || '').trim();
    if (!to) throw new Error('Email recipient is required.');

    const signUrl = resolveAppPathUrl(String(payload.signUrl || '').trim() || '/');

    const memberName = String(payload.memberName || '').trim() || 'Member';
    const recipientName = String(payload.recipientName || '').trim() || 'Signer';
    const role = payload.recipientRoleLabel;
    const mrn = String(payload.mrn || '').trim();
    const rcfeName = String(payload.rcfeName || '').trim();
    const mcoAndTier = String(payload.mcoAndTier || '').trim();
    const dailyRate = String(payload.assistedLivingDailyRate || '').trim();
    const monthlyRate = String(payload.assistedLivingMonthlyRate || '').trim();
    const agreedRoomBoardAmount = String(payload.agreedRoomBoardAmount || '').trim();

    const html = `
      <div style="font-family: Arial, sans-serif; color: #0f172a; line-height: 1.5; max-width: 640px; margin: 0 auto;">
        <h2 style="margin-bottom: 8px;">Room and Board/Tier Level Agreement Signature Requested</h2>
        <p style="margin-top: 0;">Hello ${recipientName},</p>
        <p>Please review and complete your portion of the Room and Board/Tier Level Agreement.</p>
        <p><strong>Signer Role:</strong> ${role}</p>
        <p><strong>Member:</strong> ${memberName}${mrn ? ` &nbsp; | &nbsp; <strong>MRN:</strong> ${mrn}` : ''}</p>
        ${rcfeName ? `<p><strong>RCFE:</strong> ${rcfeName}</p>` : ''}
        ${mcoAndTier ? `<p><strong>MCO and Tier:</strong> ${mcoAndTier}</p>` : ''}
        ${(dailyRate || monthlyRate) ? `<p><strong>Assisted Living Rate:</strong> ${monthlyRate ? `$${monthlyRate} monthly` : ''}${monthlyRate && dailyRate ? ' / ' : ''}${dailyRate ? `$${dailyRate} daily` : ''}</p>` : ''}
        ${agreedRoomBoardAmount ? `<p><strong>Agreed Room and Board Payment:</strong> $${agreedRoomBoardAmount}</p>` : ''}
        <p style="margin: 20px 0;">
          <a href="${signUrl}" style="background: #0f766e; color: #ffffff; text-decoration: none; padding: 10px 14px; border-radius: 6px; display: inline-block; font-weight: 600;">
            Review and Sign Agreement
          </a>
        </p>
        <p style="font-size: 12px; color: #475569;">
          If the button does not work, copy and paste this link into your browser:<br/>
          <a href="${signUrl}">${signUrl}</a>
        </p>
      </div>
    `;

    return await sendViaResendWithLog({
        resend,
        from: 'CalAIM Tracker <noreply@carehomefinders.com>',
        to: [to],
        subject: `Room and Board/Tier Level Agreement Signature Request — ${memberName}`,
        html,
        template: 'room_board_tier_invite',
        source: 'sendRoomBoardTierAgreementInviteEmail',
        metadata: { memberName, role },
    });
};

export const sendRoomBoardIlsSubmissionEmail = async (payload: RoomBoardIlsSubmissionPayload) => {
    const resend = getResendClient();
    if (!resend) throw new Error('Resend API key is not configured.');

    const to = String(payload.to || '').trim();
    if (!to) throw new Error('Email recipient is required.');

    const memberName = String(payload.memberName || '').trim() || 'Member';
    const mrn = String(payload.mrn || '').trim();
    const rcfeName = String(payload.rcfeName || '').trim();
    const mcoAndTier = String(payload.mcoAndTier || '').trim();
    const agreedAmount = String(payload.agreedRoomBoardAmount || '').trim();
    const agreementUrl = String(payload.agreementDownloadUrl || '').trim();
    const proofUrl = String(payload.proofIncomeDownloadUrl || '').trim();
    if (!agreementUrl || !proofUrl) {
      throw new Error('Both agreement and proof-of-income file links are required.');
    }

    const html = `
      <div style="font-family: Arial, sans-serif; color: #0f172a; line-height: 1.5; max-width: 680px; margin: 0 auto;">
        <h2 style="margin-bottom: 8px;">Room and Board Agreement + Proof of Income</h2>
        <p style="margin-top: 0;">Hello ILS Team,</p>
        <p>The Room and Board/Tier Level Agreement is fully signed and Proof of Income is attached for review.</p>
        <p><strong>Member:</strong> ${memberName}${mrn ? ` &nbsp; | &nbsp; <strong>MRN:</strong> ${mrn}` : ''}</p>
        ${rcfeName ? `<p><strong>RCFE:</strong> ${rcfeName}</p>` : ''}
        ${mcoAndTier ? `<p><strong>MCO and Tier:</strong> ${mcoAndTier}</p>` : ''}
        ${agreedAmount ? `<p><strong>Agreed Room and Board Amount:</strong> $${agreedAmount}</p>` : ''}
        <p><strong>Documents:</strong></p>
        <ul>
          <li><a href="${agreementUrl}">Signed Room and Board/Tier Level Agreement</a></li>
          <li><a href="${proofUrl}">Proof of Income</a></li>
        </ul>
      </div>
    `;

    return await sendViaResendWithLog({
        resend,
        from: 'CalAIM Tracker <noreply@carehomefinders.com>',
        to: [to],
        subject: `ILS submission: ${memberName} — signed agreement + proof of income`,
        html,
        template: 'room_board_ils_submission',
        source: 'sendRoomBoardIlsSubmissionEmail',
        metadata: { memberName, rcfeName },
    });
};

const ILS_SERVICE_STARTED_TO = 'ils-calaim@ilshealth.com';
const DEFAULT_CLAIMS_EMAIL_TO = 'alberto@carehomefinders.com';
const DEFAULT_CLAIMS_EMAIL_NAME = 'Alberto';

const escapeEmailHtml = (value: string) =>
  String(value || '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

const toEmailHtmlParagraphs = (text: string) =>
  text
    .split(/\n{2,}/)
    .map((para) => `<p>${escapeEmailHtml(para).replace(/\n/g, '<br/>')}</p>`)
    .join('');

const buildSenderSignatureBlock = (params: {
  senderName?: string;
  senderEmail?: string;
  senderPhone?: string;
}) => {
  const senderName = String(params.senderName || '').trim() || 'CalAIM Team';
  const senderEmail = String(params.senderEmail || '').trim();
  const senderPhone = String(params.senderPhone || '').trim() || '800-330-5993';
  return ['Thank You!', '', senderName, senderEmail || null, senderPhone || null]
    .filter((line) => line !== null)
    .join('\n');
};

const ensureSenderSignature = (body: string, signature: string) => {
  const normalized = String(body || '').trim();
  const normalizedSignature = String(signature || '').trim();
  if (!normalizedSignature) return normalized;
  if (/thank\s*you!?/i.test(normalized)) return normalized;
  return `${normalized}\n\n${normalizedSignature}`;
};

export type IlsServiceStartedEmailPayload = {
  memberName: string;
  memberMrn?: string;
  applicationId?: string;
  replyTo?: string;
  ilsSubject?: string;
  ilsBody?: string;
  senderName?: string;
  senderEmail?: string;
  senderPhone?: string;
};

export const sendIlsServiceStartedEmails = async (payload: IlsServiceStartedEmailPayload) => {
  const resend = getResendClient();
  if (!resend) throw new Error('Resend API key is not configured.');

  const memberName = String(payload.memberName || '').trim() || 'Member';
  const memberMrn = String(payload.memberMrn || '').trim();
  const senderName = String(payload.senderName || '').trim() || 'CalAIM Team';
  const senderEmail = String(payload.senderEmail || payload.replyTo || '').trim();
  const senderPhone = String(payload.senderPhone || '').trim() || '800-330-5993';
  const signature = buildSenderSignatureBlock({ senderName, senderEmail, senderPhone });

  const ilsSubject =
    String(payload.ilsSubject || '').trim() ||
    `To ILS: Re: ${memberName}${memberMrn ? `: ${memberMrn}` : ''}`;
  const ilsText = ensureSenderSignature(
    String(payload.ilsBody || '').trim() ||
      [
        'Hi ILS,',
        '',
        'Please note we have STARTED service delivery for this member.',
        '',
        `Member: ${memberName}${memberMrn ? ` | MRN: ${memberMrn}` : ''}`,
      ].join('\n'),
    signature
  );
  const ilsHtml = `
    <div style="font-family: Arial, sans-serif; color: #0f172a; line-height: 1.5; max-width: 640px;">
      ${toEmailHtmlParagraphs(ilsText)}
    </div>
  `;

  const replyTo = String(payload.replyTo || senderEmail || '').trim();
  const replyToList = replyTo && replyTo.includes('@') ? [replyTo] : [];
  const metadata = {
    applicationId: String(payload.applicationId || '').trim() || undefined,
    memberName,
    memberMrn: memberMrn || undefined,
    senderName,
    senderEmail: senderEmail || undefined,
  };

  const ilsResult = await sendViaResendWithLog({
    resend,
    from: 'CalAIM Pathfinder <noreply@carehomefinders.com>',
    to: [ILS_SERVICE_STARTED_TO],
    subject: ilsSubject,
    html: ilsHtml,
    text: ilsText,
    template: 'ils_service_started',
    source: 'sendIlsServiceStartedEmails',
    metadata,
    ...(replyToList.length ? { replyTo: replyToList } : {}),
  });

  return {
    success: true,
    ilsTo: ILS_SERVICE_STARTED_TO,
    ilsSubject,
    ilsResult,
  };
};

export type ClaimsDepartmentEmailPayload = {
  memberName: string;
  memberMrn?: string;
  applicationId?: string;
  replyTo?: string;
  staffName?: string;
  staffEmail?: string;
  /** When set, sends to all of these (preferred over single staffEmail). */
  staffEmails?: string[];
  staffSubject?: string;
  staffBody?: string;
  senderName?: string;
  senderEmail?: string;
  senderPhone?: string;
};

export const sendClaimsDepartmentEmail = async (payload: ClaimsDepartmentEmailPayload) => {
  const resend = getResendClient();
  if (!resend) throw new Error('Resend API key is not configured.');

  const memberName = String(payload.memberName || '').trim() || 'Member';
  const memberMrn = String(payload.memberMrn || '').trim();
  const staffEmails = Array.from(
    new Set(
      [
        ...(Array.isArray(payload.staffEmails) ? payload.staffEmails : []),
        String(payload.staffEmail || '').trim(),
      ]
        .map((email) => String(email || '').trim().toLowerCase())
        .filter((email) => email.includes('@'))
    )
  );
  if (!staffEmails.length) {
    staffEmails.push(DEFAULT_CLAIMS_EMAIL_TO);
  }
  const staffName =
    String(payload.staffName || '').trim() ||
    (staffEmails.length === 1 ? DEFAULT_CLAIMS_EMAIL_NAME : 'Claims Team');
  const staffEmail = staffEmails[0];

  const senderName = String(payload.senderName || '').trim() || 'CalAIM Team';
  const senderEmail = String(payload.senderEmail || payload.replyTo || '').trim();
  const senderPhone = String(payload.senderPhone || '').trim() || '800-330-5993';
  const signature = buildSenderSignatureBlock({ senderName, senderEmail, senderPhone });

  const greetingName =
    staffEmails.length > 1 ? 'Claims Team' : staffName.split(/\s+/)[0] || DEFAULT_CLAIMS_EMAIL_NAME;

  const staffSubject =
    String(payload.staffSubject || '').trim() ||
    `Start claims: ${memberName}${memberMrn ? ` (MRN ${memberMrn})` : ''}`;
  const staffText = ensureSenderSignature(
    String(payload.staffBody || '').trim() ||
      [
        `Hi ${greetingName},`,
        '',
        'Please start submitting claims for this member.',
        '',
        `Member: ${memberName}${memberMrn ? ` | MRN: ${memberMrn}` : ''}`,
      ].join('\n'),
    signature
  );
  const staffHtml = `
    <div style="font-family: Arial, sans-serif; color: #0f172a; line-height: 1.5; max-width: 640px;">
      ${toEmailHtmlParagraphs(staffText)}
    </div>
  `;

  const replyTo = String(payload.replyTo || senderEmail || '').trim();
  const replyToList = replyTo && replyTo.includes('@') ? [replyTo] : [];
  const metadata = {
    applicationId: String(payload.applicationId || '').trim() || undefined,
    memberName,
    memberMrn: memberMrn || undefined,
    staffEmail,
    staffEmails,
    staffName,
    senderName,
    senderEmail: senderEmail || undefined,
  };

  const staffResult = await sendViaResendWithLog({
    resend,
    from: 'CalAIM Pathfinder <noreply@carehomefinders.com>',
    to: staffEmails,
    subject: staffSubject,
    html: staffHtml,
    text: staffText,
    template: 'claims_department_start_claims',
    source: 'sendClaimsDepartmentEmail',
    metadata,
    ...(replyToList.length ? { replyTo: replyToList } : {}),
  });

  return {
    success: true,
    staffTo: staffEmails.join(', '),
    staffEmails,
    staffSubject,
    staffResult,
  };
};
