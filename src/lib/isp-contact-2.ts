import { sanitizeRelationshipLabel } from '@/lib/sanitize-relationship-label';

/**
 * Second ISP contact from Caspio (`ISP_Contact_2_First/Last/Email/Phone/Relationship`).
 * Optional: shown in ISP Workflow and added to the SW invitation email only when Caspio has data.
 */
export type IspContact2 = {
  first: string;
  last: string;
  name: string;
  relationship: string;
  phone: string;
  email: string;
  hasAny: boolean;
};

const clean = (value: unknown) => String(value ?? '').trim();

/**
 * @param pick resolves a prefill key (e.g. `isp_contact_2_first`) from answers / resolved preview.
 * @param caspioSource raw Caspio member row (fallback when the key was not resolved).
 */
export function resolveIspContact2(
  pick: (key: string) => string,
  caspioSource?: Record<string, unknown> | null
): IspContact2 {
  const src = caspioSource || {};
  const first = clean(pick('isp_contact_2_first')) || clean(src.ISP_Contact_2_First);
  const last = clean(pick('isp_contact_2_last')) || clean(src.ISP_Contact_2_Last);
  const relationship = sanitizeRelationshipLabel(
    clean(pick('isp_contact_2_relationship')) || clean(src.ISP_Contact_2_Relationship)
  );
  const phone = clean(pick('isp_contact_2_phone')) || clean(src.ISP_Contact_2_Phone);
  const email = clean(pick('isp_contact_2_email')) || clean(src.ISP_Contact_2_Email);
  const name = [first, last].filter(Boolean).join(' ').trim();
  return { first, last, name, relationship, phone, email, hasAny: Boolean(name || relationship || phone || email) };
}

/** Plain-text lines for the SW invitation email ("Secondary ISP Contact"). Empty when Caspio has no contact 2. */
export function formatIspContact2PlainLines(contact: IspContact2): string[] {
  if (!contact.hasAny) return [];
  return [
    'Secondary ISP Contact:',
    `${contact.name || 'Not provided'} (${contact.relationship || 'Relationship not provided'})`,
    `Tel: ${contact.phone || 'Not provided'}`,
    `Email: ${contact.email || 'Not provided'}`,
  ];
}
