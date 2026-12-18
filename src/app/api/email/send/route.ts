import { NextRequest, NextResponse } from 'next/server';
import { requireSignedInApiAuth, requireStaffOrSocialWorkerApiAuth } from '@/lib/admin-api-auth';
import { checkRateLimit } from '@/lib/api-rate-limit';
import { sendApplicationStatusEmail, sendCsSummaryReminderEmail, sendReminderEmail } from '@/app/actions/send-email';

const FAMILY_EMAILS_PER_HOUR = 10;

const normalizeEmail = (value: unknown) => String(value || '').trim().toLowerCase();

/** Families may only email themselves or a contact listed on one of their own applications. */
async function isOwnRecipient(adminDb: any, uid: string, callerEmail: string, to: string): Promise<boolean> {
  if (!to) return false;
  if (to === callerEmail) return true;
  const snap = await adminDb.collection('users').doc(uid).collection('applications').limit(50).get();
  return snap.docs.some((doc: any) => {
    const app = doc.data() || {};
    return [app.bestContactEmail, app.referrerEmail, app.secondaryContactEmail, app.repEmail]
      .map(normalizeEmail)
      .includes(to);
  });
}

export async function POST(request: NextRequest) {
  const authz = await requireSignedInApiAuth(request);
  if (!authz.ok) {
    return NextResponse.json({ success: false, error: authz.error }, { status: authz.status });
  }
  try {
    const emailData = await request.json();
    
    if (!emailData || !emailData.to) {
      return NextResponse.json(
        { success: false, message: 'Email recipient is required' },
        { status: 400 }
      );
    }

    const staffAuth = await requireStaffOrSocialWorkerApiAuth(request);
    if (!staffAuth.ok) {
      // Reminder types take their recipient from `data`, so they stay staff-only.
      if (emailData.type === 'cs_summary_reminder' || emailData.type === 'missing_docs') {
        return NextResponse.json({ success: false, message: 'Staff access required' }, { status: 403 });
      }
      if (Array.isArray(emailData.to) || !(await isOwnRecipient(authz.adminDb, authz.uid, authz.email, normalizeEmail(emailData.to)))) {
        return NextResponse.json(
          { success: false, message: 'You can only send email to contacts on your own application.' },
          { status: 403 }
        );
      }
      delete emailData.cc;
      const limited = await checkRateLimit({
        bucket: 'email_send_family',
        identifier: authz.uid,
        limit: FAMILY_EMAILS_PER_HOUR,
        windowSeconds: 3600,
      });
      if (!limited.ok) {
        return NextResponse.json(
          { success: false, message: 'Too many emails sent. Please try again later.' },
          { status: 429, headers: { 'Retry-After': String(limited.retryAfterSeconds) } }
        );
      }
    }

    // Route to appropriate email sender based on type
    if (emailData.type === 'cs_summary_reminder') {
      await sendCsSummaryReminderEmail(emailData.data);
    } else if (emailData.type === 'missing_docs') {
      await sendReminderEmail(emailData.data);
    } else {
      // Default to application status email for backward compatibility
      await sendApplicationStatusEmail(emailData);
    }
    
    return NextResponse.json({ 
      success: true, 
      message: 'Email sent successfully' 
    });
    
  } catch (error: any) {
    console.error('[EmailAPI] Error in send route:', error);
    
    return NextResponse.json(
      { 
        success: false, 
        message: `Failed to send email: ${error.message}` 
      },
      { status: 500 }
    );
  }
}