const PLACEHOLDER_EMAILS = new Set(['n/a', 'na', 'none', 'null', 'undefined']);

export function looksLikeNoticeEmail(value: unknown): boolean {
  const email = String(value || '').trim().toLowerCase();
  if (!email || PLACEHOLDER_EMAILS.has(email)) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function clean(value: unknown): string {
  return String(value || '').trim();
}

function firstEmail(candidates: unknown[]): string {
  for (const candidate of candidates) {
    const email = clean(candidate);
    if (looksLikeNoticeEmail(email)) return email;
  }
  return '';
}

function joinName(first: unknown, last: unknown): string {
  return `${clean(first)} ${clean(last)}`.trim();
}

function escapeHtml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export type KaiserReferralNoticeRecipients = {
  recipients: string[];
  referrerEmail: string;
  primaryEmail: string;
  referrerName: string;
  primaryName: string;
};

/** Application CS Summary referrer and primary contact. Skips N/A and duplicate mailboxes. */
export function resolveKaiserReferralNoticeRecipients(
  app: Record<string, unknown> | null | undefined
): KaiserReferralNoticeRecipients {
  const data = app || {};
  const referrerEmail = firstEmail([data.referrerEmail]);
  const primaryEmail = firstEmail([data.bestContactEmail, data.primaryContactEmail, data.contactEmail]);
  const referrerName =
    clean(data.referrerName) || joinName(data.referrerFirstName, data.referrerLastName);
  const primaryName =
    joinName(data.bestContactFirstName, data.bestContactLastName) ||
    clean(data.bestContactName) ||
    joinName(data.primaryContactFirstName, data.primaryContactLastName) ||
    clean(data.primaryContactName);

  const recipients: string[] = [];
  const seen = new Set<string>();
  for (const email of [referrerEmail, primaryEmail]) {
    if (!email) continue;
    const key = email.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    recipients.push(email);
  }

  return { recipients, referrerEmail, primaryEmail, referrerName, primaryName };
}

export function buildKaiserReferralFamilyNotice(params: {
  memberName: string;
  memberMrn?: string;
}): { subject: string; html: string; text: string } {
  const memberName = clean(params.memberName) || 'the member';
  const memberMrn = clean(params.memberMrn);
  const memberLabel = memberMrn ? `${memberName} (MRN ${memberMrn})` : memberName;
  const subject = `CalAIM Assisted Living Facility Transitions authorization request sent to Kaiser: ${memberName}`;
  const text = [
    'Hello,',
    '',
    `Connections Care Home Consultants requested a CalAIM Assisted Living Facility Transitions authorization from Kaiser for ${memberLabel}.`,
    '',
    "We'll notify you when the member is authorized and send instructions for next steps.",
    '',
    'Thank you,',
    'Connections Care Home Consultants',
  ].join('\n');
  const html = `
    <div style="font-family: Arial, sans-serif; font-size: 14px; color: #111827;">
      <p>Hello,</p>
      <p>Connections Care Home Consultants requested a CalAIM Assisted Living Facility Transitions authorization from Kaiser for <strong>${escapeHtml(memberLabel)}</strong>.</p>
      <p>We'll notify you when the member is authorized and send instructions for next steps.</p>
      <p>Thank you,<br/>Connections Care Home Consultants</p>
    </div>
  `;
  return { subject, html, text };
}
