import { UploadCloud, Printer, FileText, Link as LinkIcon } from 'lucide-react';
import { LIC_602A_FORM_URL } from '@/lib/form-links';
import { getKaiserStatusesInOrder } from '@/lib/kaiser-status-progression';
import { requiresSnfFacesheet } from '@/lib/snf-residency';
import { DECLARATION_OF_ELIGIBILITY_MOTHBALLED } from '@/lib/declaration-of-eligibility';

// Get Kaiser statuses in proper sort order
export const kaiserSteps = getKaiserStatusesInOrder().map(status => status.status);

export const HEALTH_NET_PROCESS_STATUS_OPTIONS = [
  '1- On Hold (Not Interested)',
  '2- On Hold (Not Yet HN)',
  '3- Waiting for Papers',
  '4- Ready to Process',
  '5- ISP in Progress',
  '6- Submitted, Waiting for Auth',
  '7- Authorized',
];

export const parseNumericPrefix = (value: string): number => {
  const match = String(value || '').trim().match(/^(\d+)\s*-/);
  const n = match ? Number(match[1]) : Number.POSITIVE_INFINITY;
  return Number.isFinite(n) ? n : Number.POSITIVE_INFINITY;
};

export const normalizeHealthNetStatusLabel = (value: string) =>
  String(value || '')
    .trim()
    .replace(/^\d+\s*-\s*/, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

export const healthNetSteps = [...HEALTH_NET_PROCESS_STATUS_OPTIONS].sort((a, b) => {
  const byPrefix = parseNumericPrefix(a) - parseNumericPrefix(b);
  if (byPrefix !== 0) return byPrefix;
  return a.localeCompare(b);
});

export const resolveHealthNetStatus = (raw: string): string => {
  const value = String(raw || '').trim();
  if (!value) return '';
  const exact = healthNetSteps.find((s) => s === value);
  if (exact) return exact;
  const normalized = normalizeHealthNetStatusLabel(value);
  return healthNetSteps.find((s) => normalizeHealthNetStatusLabel(s) === normalized) || '';
};

export const calaimTrackingOptions = [
  'CalAIM Eligible',
  'Not CalAIM Eligible'
];

export const NOT_ELIGIBLE_REASON_NO_KAISER_MEDICAL = 'Does not have Medi-Cal with Kaiser';

export const NOT_ELIGIBLE_REASON_EMERGENCY_MEDICAL =
  'Only has Medi-Cal (EDS): Emergency Medi-Cal and must have normal full scope Medi-Cal instead';

export const notEligibleReasonOptions = [
  'Switching Providers by end of Month',
  'Not in our contracted CalAIM County',
  'Might be eligible',
  NOT_ELIGIBLE_REASON_NO_KAISER_MEDICAL,
  NOT_ELIGIBLE_REASON_EMERGENCY_MEDICAL,
  'Other'
];

const LEGACY_NOT_ELIGIBLE_REASON_ALIASES: Record<string, string> = {
  'Not with Kaiser': NOT_ELIGIBLE_REASON_NO_KAISER_MEDICAL,
};

/** Map older saved reasons onto the current dropdown labels. */
export const normalizeNotEligibleReason = (value: unknown) => {
  const reason = String(value || '').trim();
  return LEGACY_NOT_ELIGIBLE_REASON_ALIASES[reason] || reason;
};

/** Current choices, plus a previously saved reason that is no longer offered. */
export const notEligibleReasonSelectOptions = (currentReason?: unknown) => {
  const normalized = normalizeNotEligibleReason(currentReason);
  if (normalized && !notEligibleReasonOptions.includes(normalized)) {
    return [...notEligibleReasonOptions, normalized];
  }
  return notEligibleReasonOptions;
};

export const eligibilityPlanLabel = (healthPlan: unknown) => {
  const normalized = String(healthPlan || '').trim().toLowerCase();
  if (normalized.includes('kaiser')) return 'Kaiser';
  if (normalized.includes('health net') || normalized.includes('healthnet')) return 'Health Net';
  return String(healthPlan || 'the selected health plan').trim() || 'the selected health plan';
};

/** Member-facing explanation of why the member is not eligible. */
export const buildEligibilityIneligibilityExplanation = ({
  reason,
  otherReason,
  templateKey,
  healthPlan,
}: {
  reason?: unknown;
  otherReason?: unknown;
  templateKey?: unknown;
  healthPlan?: unknown;
}) => {
  const plan = eligibilityPlanLabel(healthPlan);
  if (String(templateKey || '').trim() === 'no-medi-cal-assigned-plan') {
    return `Unfortunately, this member does not currently have Medi-Cal assigned with ${plan}.`;
  }
  const normalized = normalizeNotEligibleReason(reason);
  if (normalized === 'Switching Providers by end of Month') {
    return `This member is switching providers by the end of the month and is not currently eligible for CalAIM Community Supports with ${plan}.`;
  }
  if (normalized === 'Not in our contracted CalAIM County') {
    return 'This member is not in a county where we provide CalAIM Community Supports.';
  }
  if (normalized === 'Might be eligible') {
    return 'This member might be eligible for CalAIM Community Supports, but eligibility is not confirmed at this time.';
  }
  if (normalized === NOT_ELIGIBLE_REASON_NO_KAISER_MEDICAL) {
    return 'This member does not have Medi-Cal with Kaiser. CalAIM Community Supports requires active Medi-Cal assigned with Kaiser.';
  }
  if (normalized === NOT_ELIGIBLE_REASON_EMERGENCY_MEDICAL) {
    return 'This member only has Medi-Cal (EDS), Emergency Medi-Cal. CalAIM Community Supports requires normal full-scope Medi-Cal.';
  }
  if (normalized === 'Other') {
    const detail = String(otherReason || '').trim();
    return detail
      ? `This member is not eligible for CalAIM Community Supports. ${detail}`
      : 'This member is not eligible for CalAIM Community Supports.';
  }
  if (normalized) {
    return `This member is not eligible for CalAIM Community Supports. ${normalized}.`;
  }
  return '';
};

/** Staff note, plus the ineligibility explanation when that explanation is not already in the note. */
export const resolveEligibilityNoteText = (note: unknown, explanation: unknown) => {
  const trimmedNote = String(note || '').trim();
  const trimmedExplanation = String(explanation || '').trim();
  if (!trimmedNote) return trimmedExplanation;
  if (!trimmedExplanation || trimmedNote.includes(trimmedExplanation)) return trimmedNote;
  return `${trimmedExplanation}\n\n${trimmedNote}`;
};

export type EligibilityScreenshotLink = {
  fileName: string;
  url: string;
};

/** Body of the eligibility status note. Screenshot links are listed by file name. */
export const composeEligibilityNoteMessage = ({
  note,
  screenshots,
}: {
  note: string;
  screenshots: EligibilityScreenshotLink[];
}) => {
  const screenshotSection =
    screenshots.length > 0
      ? `\n\nEligibility screenshots:\n${screenshots.map((item) => `- ${item.fileName}`).join('\n')}`
      : '';
  return `${note}${screenshotSection}`.trim();
};

export const STRICT_UPLOAD_REQUIRED_FOR_COMPLETION = new Set([
  'Medicine List',
  'Declaration of Eligibility',
  'Change in Condition Documentation',
]);
/** Staff may mark these complete without an in-app upload (e.g. family emailed the signed form). */
export const ALLOW_COMPLETE_WITHOUT_UPLOAD = new Set([
  "LIC 602A - Physician's Report",
]);
export const PROCESS_TRACKER_REVIEW_TARGETS = new Set([
  'CS Member Summary',
  'CS Summary',
  'Proof of Income',
  "LIC 602A - Physician's Report",
  'Medicine List',
]);

export const PROGRAM_INFO_GUIDE_URL = 'https://connectcalaim.com/info/eligibility';
export const HEALTH_NET_MANAGER_SIGNATURE = 'Leidy Kanjanapitak';
export const HEALTH_NET_MANAGER_EMAIL = 'leidy@carehomefinders.com';
export const DEFAULT_COORDINATOR_EMAIL = 'calaim@carehomefinders.com';
export const CONNECT_CALAIM_WEBSITE = 'https://connectcalaim.com';

export const getAuthorizationTypes = (healthPlan?: string) => {
  const normalized = String(healthPlan || '').toLowerCase();
  if (normalized.includes('health net')) {
    return ['T2038', 'H2022'];
  }
  return ['T2038'];
};

export type PathwayRequirement = {
  id: string;
  title: string;
  description: string;
  type: string;
  icon: typeof FileText;
  href: string;
  editHref?: string;
  links?: Array<{ name: string; url: string }>;
};

export const getPathwayRequirements = (
  pathway: 'SNF Transition' | 'SNF Diversion',
  healthPlan?: string,
  currentLocation?: string | null
): PathwayRequirement[] => {
  const normalizedPathway = String(pathway || '').trim().toLowerCase();
  const normalizedPlan = String(healthPlan || '').trim().toLowerCase();
  const isHealthNet = normalizedPlan.includes('health net');
  const isKaiser = normalizedPlan.includes('kaiser');
  const commonRequirements: PathwayRequirement[] = [
    { id: 'cs-summary', title: 'CS Member Summary', description: 'This form MUST be completed online, as it provides the necessary data for the rest of the application.', type: 'online-form', href: '/admin/forms/review', editHref: '/admin/forms/edit', icon: FileText },
    { id: 'waivers', title: 'Waivers & Authorizations', description: 'Complete the waivers electronically, or print the form for the member or authorized representative to sign and upload the signed copy.', type: 'online-form', href: '/admin/forms/waivers', icon: FileText },
    { id: 'room-board-obligation', title: 'Room and Board/Tier Level Agreement', description: 'Admin-generated agreement addressed to the member/authorized representative and RCFE. Upload the fully signed copy here.', type: 'Upload', icon: UploadCloud, href: '/forms/room-board-obligation/printable' },
    { id: 'proof-of-income', title: "Proof of Income", description: "Upload the most recent Social Security annual award letter or 3 months of recent bank statements.", type: 'Upload', icon: UploadCloud, href: '#' },
    { id: 'lic-602a', title: "LIC 602A - Physician's Report", description: "Download, complete, and upload the signed physician's report.", type: 'Upload', icon: Printer, href: LIC_602A_FORM_URL },
    { id: 'medicine-list', title: 'Medicine List', description: "Upload a current list of all prescribed medications.", type: 'Upload', icon: UploadCloud, href: '#' },
     {
      id: 'eligibility-screenshot',
      title: 'Eligibility Screenshot',
      description: 'Upload both required screenshots from the provider portal: member page and benefits coverage.',
      type: 'Upload',
      icon: LinkIcon,
      links: [
        { name: 'Health Net Portal', url: 'https://sso.entrykeyid.com/as/authorization.oauth2?response_type=code&client_id=44eb17c3-cf1e-4479-a811-61d23ae8ffbd&scope=openid%20profile&state=AHTpvDa32bFDvM5ov3mwyNx0K75Gqqp4McPzc6oUgds%3D&redirect_uri=https://provider.healthnetcalifornia.com/careconnect/login/oauth2/code/pingcloud&code_challenge_method=S256&nonce=maCZdZx6F1X7mug7ZQiIcWILmxz29uLnBvZQ6mNj4LE&code_challenge=45qFtSM3GXeNCBHkpyU9vJmOwqtKUwYdcb7VJBbw6YA&app_origin=https://provider.healthnetcalifornia.com/careconnect/login/oauth2/code/pingcloud&brand=healthnet' },
        { name: 'Availity (Health Net double-check)', url: 'https://essentials.availity.com/static/public/onb/onboarding-ui-apps/availity-fr-ui/#/login' },
        { name: 'Kaiser South Portal', url: 'https://healthy.kaiserpermanente.org/southern-california/community-providers/eligibility' },
        { name: 'Kaiser North Portal', url: 'https://healthy.kaiserpermanente.org/northern-california/community-providers/eligibility' },
      ],
      href: '#'
    },
  ];

  const eligibilityReq = commonRequirements.find((req) => req.id === 'eligibility-screenshot');
  if (eligibilityReq && Array.isArray(eligibilityReq.links)) {
    if (isHealthNet) {
      eligibilityReq.links = eligibilityReq.links.filter((link) => {
        const name = String(link?.name || '').toLowerCase();
        return name.includes('health net') || name.includes('availity');
      });
    } else if (isKaiser) {
      eligibilityReq.links = eligibilityReq.links.filter((link) =>
        String(link?.name || '').toLowerCase().includes('kaiser')
      );
    }
  }

  // Proof of income is required for Kaiser but not required for Health Net.
  const normalizedHealthPlan = String(healthPlan || '').trim();
  const filteredCommonRequirements =
    normalizedHealthPlan === 'Health Net'
      ? commonRequirements.filter((req) => req.id !== 'proof-of-income')
      : commonRequirements;
  const snfFacesheetRequirement: PathwayRequirement = {
    id: 'snf-facesheet',
    title: 'SNF Facesheet',
    description:
      "Upload the resident's facesheet from the Skilled Nursing Facility. Member must have resided in SNF for at least 60 days (hospital–SNF Medicare and Medi-Cal days may be combined). Required for SNF Transition.",
    type: 'Upload',
    icon: UploadCloud,
    href: '#',
  };
  const needsFacesheet = requiresSnfFacesheet({ pathway, currentLocation });
  if (normalizedPathway === 'snf diversion') {
    const isHealthNet = normalizedHealthPlan === 'Health Net';
    return [
      ...filteredCommonRequirements,
      {
        id: 'change-in-condition',
        title: 'Change in Condition Documentation',
        description:
          'Required for every SNF Diversion application. A care professional, such as the primary physician or hospice nurse, must document the change in circumstance or medical condition and sign the form. Family members and RCFE administrators cannot complete it.',
        type: 'Upload',
        icon: Printer,
        href: '/forms/change-in-condition/printable',
      },
      ...(isHealthNet
        ? [
            {
              id: 'declaration-of-eligibility',
              title: 'Declaration of Eligibility',
              description: DECLARATION_OF_ELIGIBILITY_MOTHBALLED
                ? 'Not required yet. This form is mothballed until plan instructions are confirmed. Staff can still keep a copy here if a member already has one.'
                : 'Download the form, have it signed by a PCP, and upload it here.',
              type: 'Upload',
              icon: Printer,
              href: DECLARATION_OF_ELIGIBILITY_MOTHBALLED ? '#' : '/forms/declaration-of-eligibility/printable',
            },
          ]
        : []),
      ...(needsFacesheet ? [snfFacesheetRequirement] : []),
    ];
  }
  
  if (normalizedPathway === 'snf transition' || needsFacesheet) {
    return [
        ...filteredCommonRequirements,
        snfFacesheetRequirement,
    ];
  }

  return filteredCommonRequirements;
};
