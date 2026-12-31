'use client';

import React from 'react';
import { PrintableFormLayout } from './PrintableFormLayout';
import { Button } from '@/components/ui/button';
import { Download, Loader2, Send } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { generatePdfFromHtmlSections } from '@/lib/pdf/generatePdfFromHtmlSections';
import { appConfirm, appAlert } from '@/components/AppDialogHost';
import {
  getKaiserProviderPortal,
  getKaiserRegionFromAddress,
  getKaiserRegionFromCounty,
  type KaiserRegion,
  KAISER_NORTH_PROVIDER_PORTAL_URL,
  KAISER_SOUTH_PROVIDER_PORTAL_URL,
} from '@/lib/kaiser-region';
import { firebaseAuthHeaders } from '@/lib/admin-fetch';
import { looksLikeNoticeEmail } from '@/lib/kaiser-referral-family-notice';
import { kaiserReferralMemberApplicationHref } from '@/lib/kaiser-referral-return';

type ReferralPrefill = {
  memberName?: string;
  memberDob?: string;
  memberPhone?: string;
  memberEmail?: string;
  memberAddress?: string;
  memberMrn?: string;
  memberMediCal?: string;
  caregiverName?: string;
  caregiverContact?: string;
  referralDate?: string;
  referrerName?: string;
  referrerOrganization?: string;
  referrerNpi?: string;
  referrerAddress?: string;
  referrerEmail?: string;
  referrerPhone?: string;
  referrerRelationship?: string;
  currentLocationName?: string;
  currentLocationAddress?: string;
  alft22CurrentCost?: string;
  alftTransitionsComments?: string;
  ecmProviderName?: string;
  ecmProviderContact?: string;
  respite11Choice?: string;
  respiteComments?: string;
  healthPlan?: string;
  memberCounty?: string;
};

interface PrintableKaiserReferralFormProps extends ReferralPrefill {
  applicationId?: string;
  userId?: string;
  taskId?: string;
  memberClientId?: string;
  referralContext?: string;
  returnTo?: string;
  showPrintButton?: boolean;
  hasReviewedPdfPreview?: boolean;
  onOpenPdfPreview?: () => Promise<void> | void;
  onDownloadPdfPreview?: () => Promise<void> | void;
  isGeneratingPdfPreview?: boolean;
  isPdfPreviewStepEnabled?: boolean;
  /** Parent-computed required fields still missing before View PDF can activate. */
  pdfPreviewMissingRequirements?: string[];
  requiresKaiserReferralSendFlow?: boolean;
  initialStep5AcknowledgedAtIso?: string;
  requiredAlft22Choice?: 'A' | 'B' | 'C' | '';
  requiredSection1AlfUsage?: 'yes' | 'no' | '';
  onFormValuesChange?: (value: {
    memberName: string;
    memberDob: string;
    memberPhone: string;
    memberAddress: string;
    memberMrn: string;
    caregiverName: string;
    caregiverContact: string;
    referralDate: string;
    referrerName: string;
    referrerOrganization: string;
    referrerNpi: string;
    referrerAddress: string;
    referrerEmail: string;
    referrerPhone: string;
    referrerRelationship: string;
    currentLocationName: string;
    currentLocationAddress: string;
    alft22CurrentCost: string;
    alftTransitionsComments: string;
    ecmProviderName: string;
    ecmProviderContact: string;
    respite11Choice: string;
    respiteComments: string;
    respite11Subsets: string;
    section1Usage: string;
    alft22Choice: 'A' | 'B' | 'C' | '';
  }) => void;
  onCaregiverChange?: (value: { caregiverName: string; caregiverContact: string }) => void;
  /** Caregiver/Support Person comes only from the Step 1 Best Contact confirmation. */
  caregiverReadOnly?: boolean;
  onMemberContactAddressChange?: (value: { memberPhone: string; memberAddress: string }) => void;
  buildTemplatePdfUrl?: (download?: boolean) => string;
  loggedInUserEmail?: string;
  loggedInUserName?: string;
}

const Checkbox = ({ checked, editable = true }: { checked?: boolean; editable?: boolean }) => {
  const [isChecked, setIsChecked] = React.useState(Boolean(checked));

  React.useEffect(() => {
    setIsChecked(Boolean(checked));
  }, [checked]);

  if (!editable) {
    return (
      <span
        aria-hidden
        className="inline-flex h-[13px] w-[13px] items-center justify-center border border-black align-middle text-[9px] leading-none"
      >
        {isChecked ? 'X' : ''}
      </span>
    );
  }

  return (
    <button
      type="button"
      onClick={() => setIsChecked((prev) => !prev)}
      aria-pressed={isChecked ? 'true' : 'false'}
      className="inline-flex h-[13px] w-[13px] items-center justify-center border border-black align-middle text-[9px] leading-none"
    >
      {isChecked ? 'X' : ''}
    </button>
  );
};

const InteractiveCheckbox = ({
  checked,
  onToggle,
  className = '',
}: {
  checked?: boolean;
  onToggle: () => void;
  className?: string;
}) => (
  <button
    type="button"
    onClick={onToggle}
    className={`inline-flex h-[13px] w-[13px] items-center justify-center border border-black align-middle text-[9px] leading-none ${className}`}
    aria-pressed={checked ? 'true' : 'false'}
  >
    {checked ? 'X' : ''}
  </button>
);

const lineValue = (value?: string) => String(value || '').trim();
const formatPhoneDashed = (value?: string) => {
  const raw = lineValue(value);
  if (!raw) return '';
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 10) return raw;
  return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6, 10)}`;
};
const sanitizeFileComponent = (value?: string) =>
  lineValue(value)
    .replace(/[^\w\s.-]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

const buildKaiserReferralFileName = (memberName?: string, generatedAt: Date = new Date()) => {
  const safeMemberName = sanitizeFileComponent(memberName) || 'Member';
  const month = String(generatedAt.getMonth() + 1).padStart(2, '0');
  const day = String(generatedAt.getDate()).padStart(2, '0');
  const year = generatedAt.getFullYear();
  const generatedDate = `${month}-${day}-${year}`;
  return `${safeMemberName} - Kaiser Authorization Request - ${generatedDate}.pdf`;
};

const inferNameFromEmail = (value?: string) => {
  const raw = lineValue(value).toLowerCase();
  if (!raw || !raw.includes('@')) return '';
  const local = raw.split('@')[0].replace(/[._-]+/g, ' ').trim();
  if (!local) return '';
  return local
    .split(/\s+/)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
};

const normalizeMemberName = (value?: string) => {
  const raw = lineValue(value);
  if (!raw) return '';
  const withoutTrailingId = raw.replace(/\s+[a-zA-Z-]*\d{3,}\s*$/, '').trim();
  if (withoutTrailingId.includes(',')) {
    const [lastNameRaw, firstNameRaw] = withoutTrailingId.split(',', 2);
    const lastName = lineValue(lastNameRaw);
    const firstName = lineValue(firstNameRaw);
    return `${firstName} ${lastName}`.trim();
  }
  return withoutTrailingId.replace(/\s+/g, ' ').trim();
};
const toMmDdYyyy = (value?: string) => {
  const raw = lineValue(value);
  if (!raw) return '';
  const mdy = raw.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (mdy) {
    const mm = String(Number(mdy[1])).padStart(2, '0');
    const dd = String(Number(mdy[2])).padStart(2, '0');
    return `${mm}/${dd}/${mdy[3]}`;
  }
  const ymd = raw.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:T.*)?$/);
  if (ymd) {
    const mm = String(Number(ymd[2])).padStart(2, '0');
    const dd = String(Number(ymd[3])).padStart(2, '0');
    return `${mm}/${dd}/${ymd[1]}`;
  }
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return raw;
  const mm = String(parsed.getMonth() + 1).padStart(2, '0');
  const dd = String(parsed.getDate()).padStart(2, '0');
  const yyyy = String(parsed.getFullYear());
  return `${mm}/${dd}/${yyyy}`;
};
const DEFAULT_REFERRER_NAME = 'Jason Bloome';
const DEFAULT_REFERRER_ORG = 'Connections Care Home Consultants, LLC';
const DEFAULT_REFERRER_NPI = '1508537325';
const DEFAULT_REFERRER_ADDRESS = '1763 East Sandalwood Drive, Palm Springs, CA 92262';
/** Always use Jason's email on Kaiser referral forms (replaces former deydry@ default). */
const DEFAULT_REFERRER_EMAIL = 'jason@carehomefinders.com';

const LEGACY_KAISER_REFERRAL_EMAIL_DESCRIPTION =
  'Please review the attached referral form for authorization request processing.';

const kaiserReferralEmailDescriptionForUsage = (usage: 'yes' | 'no' | '') => {
  if (usage === 'yes') {
    return 'Please review the attached referral form. This request is for re-authorization.';
  }
  if (usage === 'no') {
    return 'Please review the attached referral form. This request is for initial authorization.';
  }
  return LEGACY_KAISER_REFERRAL_EMAIL_DESCRIPTION;
};

const isAutoKaiserReferralEmailDescription = (value: string) => {
  const next = String(value || '').trim();
  return (
    !next ||
    next === LEGACY_KAISER_REFERRAL_EMAIL_DESCRIPTION ||
    next === kaiserReferralEmailDescriptionForUsage('yes') ||
    next === kaiserReferralEmailDescriptionForUsage('no')
  );
};
const DEFAULT_REFERRER_PHONE = '800-330-5993';
const DEFAULT_REFERRER_RELATIONSHIP = 'Community Support (CalAIM)';
const KAISER_NORTH_INTAKE_EMAIL = 'regmcdurns-kpnc@kp.org';
const KAISER_SOUTH_INTAKE_EMAIL = 'RegCareCoordCaseMgmt@kp.org';
const KAISER_REFERRALS_COPY_EMAIL = 'kpreferrals@ilshealth.com';
const JASON_COPY_EMAIL = 'jason@carehomefinders.com';
const KAISER_REFERRAL_CC_RECIPIENTS = [JASON_COPY_EMAIL];

const normalizeKaiserReferrerEmail = (value: unknown) => {
  const email = String(value || '')
    .trim()
    .toLowerCase();
  if (!email || email === 'deydry@carehomefinders.com' || email === 'dedry@carehomefinders.com') {
    return DEFAULT_REFERRER_EMAIL;
  }
  return email;
};

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to encode PDF.'));
    reader.onloadend = () => {
      const result = String(reader.result || '');
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      resolve(base64);
    };
    reader.readAsDataURL(blob);
  });
}

function KaiserLogo({ className = '' }: { className?: string }) {
  return (
    <span className={`inline-flex items-center ${className}`}>
      <img src="/kaiser-permanente-logo-clean.png" alt="Kaiser Permanente" className="h-[50px] w-auto object-contain" />
    </span>
  );
}

function FieldLine({ label, value, className = '' }: { label: string; value?: string; className?: string }) {
  const [fieldValue, setFieldValue] = React.useState(lineValue(value));

  React.useEffect(() => {
    setFieldValue(lineValue(value));
  }, [value]);

  return (
    <div className={`leading-5 ${className}`}>
      <span className="font-semibold">{label}</span>{' '}
      <input
        value={fieldValue}
        onChange={(event) => setFieldValue(event.target.value)}
        className="inline-block min-w-[260px] border-b border-black bg-transparent px-1 align-baseline focus:outline-none"
      />
    </div>
  );
}

function EditableBox({
  initialValue = '',
  className = '',
  multiline = false,
}: {
  initialValue?: string;
  className?: string;
  multiline?: boolean;
}) {
  const [value, setValue] = React.useState(lineValue(initialValue));

  React.useEffect(() => {
    setValue(lineValue(initialValue));
  }, [initialValue]);

  if (multiline) {
    return (
      <textarea
        value={value}
        onChange={(event) => setValue(event.target.value)}
        className={`w-full resize-none border border-transparent bg-transparent px-2 py-1 leading-5 focus:border-black focus:outline-none ${className}`}
      />
    );
  }

  return (
    <input
      value={value}
      onChange={(event) => setValue(event.target.value)}
      className={`w-full border border-transparent bg-transparent px-2 py-1 leading-5 focus:border-black focus:outline-none ${className}`}
    />
  );
}

function PageShell({
  children,
  pageNumber,
  breakAfter = true,
}: {
  children: React.ReactNode;
  pageNumber: number;
  breakAfter?: boolean;
}) {
  const hideSecondaryCsOnScreen = pageNumber >= 7 && pageNumber <= 15;
  return (
    <section
      className={`kaiser-packet-page flex flex-col bg-white px-5 py-4 ${
        breakAfter ? 'mb-6 break-after-page print:mb-0 print:break-after-page' : ''
      } ${hideSecondaryCsOnScreen ? 'screen-secondary-cs-hidden' : ''}`}
    >
      {children}
      <div className="mt-auto pt-6 flex items-center text-[11px] leading-4">
        <span>Updated January 2026</span>
        <span className="mx-auto">Page {pageNumber} of 16</span>
      </div>
    </section>
  );
}

function SectionBHeader({ itemLabel = '' }: { itemLabel?: string }) {
  return (
    <div>
      <div className="mb-1 flex items-center gap-2">
        <KaiserLogo />
      </div>
      <div className="text-[20px] font-bold leading-none">SECTION B: COMMUNITY SUPPORT SERVICES</div>
      <div className="mt-1 h-[6px] w-full bg-black" />
      {itemLabel ? <div className="mt-2 text-[18px] font-bold leading-none">{itemLabel}</div> : null}
    </div>
  );
}

type FamilyNoticeContactState = {
  referrerName: string;
  referrerEmail: string;
  primaryName: string;
  primaryEmail: string;
};

function familyNoticeContactLabel(role: string, name: string, email: string) {
  const person = [name, email].filter(Boolean).join(' · ');
  return person ? `${role}: ${person}` : `${role}: no email on file`;
}

function FamilyNoticeChoices({
  applicationId,
  status,
  contacts,
  notifyReferrer,
  notifyPrimaryContact,
  disabled,
  onNotifyReferrerChange,
  onNotifyPrimaryContactChange,
}: {
  applicationId: string;
  status: 'idle' | 'loading' | 'ready' | 'error';
  contacts: FamilyNoticeContactState;
  notifyReferrer: boolean;
  notifyPrimaryContact: boolean;
  disabled: boolean;
  onNotifyReferrerChange: (checked: boolean) => void;
  onNotifyPrimaryContactChange: (checked: boolean) => void;
}) {
  const referrerHasEmail = looksLikeNoticeEmail(contacts.referrerEmail);
  const primaryHasEmail = looksLikeNoticeEmail(contacts.primaryEmail);
  const sameMailbox =
    referrerHasEmail &&
    primaryHasEmail &&
    contacts.referrerEmail.trim().toLowerCase() === contacts.primaryEmail.trim().toLowerCase();

  return (
    <div className="rounded-md border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
      <div className="font-medium text-slate-900">Notify when this authorization request is sent</div>
      <div className="mt-1">
        Checked contacts are emailed that Connections Care Home Consultants requested the CalAIM Assisted Living Facility Transitions authorization and will follow up when the member is authorized. Uncheck a contact to leave them off.
      </div>
      {!applicationId ? (
        <div className="mt-2 text-slate-600">This referral has no application, so no referrer or primary contact notice will be sent.</div>
      ) : status === 'loading' ? (
        <div className="mt-2 text-slate-600">Loading referrer and primary contact…</div>
      ) : (
        <div className="mt-2 space-y-2">
          {status === 'error' ? (
            <div className="text-amber-800">
              Contact names could not be loaded. Checked contacts are still notified from the application.
            </div>
          ) : null}
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={notifyReferrer && (status === 'error' || referrerHasEmail)}
              disabled={disabled || (status !== 'error' && !referrerHasEmail)}
              onChange={(event) => onNotifyReferrerChange(event.target.checked)}
            />
            <span>{familyNoticeContactLabel('Application referrer', contacts.referrerName, contacts.referrerEmail)}</span>
          </label>
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={notifyPrimaryContact && (status === 'error' || primaryHasEmail)}
              disabled={disabled || (status !== 'error' && !primaryHasEmail)}
              onChange={(event) => onNotifyPrimaryContactChange(event.target.checked)}
            />
            <span>{familyNoticeContactLabel('Primary contact', contacts.primaryName, contacts.primaryEmail)}</span>
          </label>
          {sameMailbox ? (
            <div className="text-slate-600">These contacts share one email. The notice is sent once if either box stays checked.</div>
          ) : null}
        </div>
      )}
    </div>
  );
}

export function PrintableKaiserReferralForm({
  applicationId,
  userId,
  taskId,
  memberClientId,
  referralContext,
  returnTo,
  showPrintButton = true,
  hasReviewedPdfPreview = true,
  onOpenPdfPreview,
  onDownloadPdfPreview,
  isGeneratingPdfPreview = false,
  isPdfPreviewStepEnabled = true,
  pdfPreviewMissingRequirements = [],
  requiresKaiserReferralSendFlow = true,
  initialStep5AcknowledgedAtIso = '',
  requiredAlft22Choice = '',
  requiredSection1AlfUsage = '',
  onFormValuesChange,
  onCaregiverChange,
  caregiverReadOnly = false,
  onMemberContactAddressChange,
  buildTemplatePdfUrl,
  loggedInUserEmail = '',
  loggedInUserName = '',
  ...prefill
}: PrintableKaiserReferralFormProps) {
  const packetRef = React.useRef<HTMLDivElement>(null);
  const [formValues, setFormValues] = React.useState(() => ({
    memberName: normalizeMemberName(prefill.memberName),
    memberDob: toMmDdYyyy(prefill.memberDob),
    memberPhone: formatPhoneDashed(prefill.memberPhone),
    memberAddress: lineValue(prefill.memberAddress),
    memberMrn: lineValue(prefill.memberMrn || prefill.memberMediCal),
    caregiverName: lineValue(prefill.caregiverName),
    caregiverContact: lineValue(prefill.caregiverContact),
    referralDate: toMmDdYyyy(prefill.referralDate),
    referrerName: DEFAULT_REFERRER_NAME,
    referrerOrganization: lineValue(prefill.referrerOrganization) || DEFAULT_REFERRER_ORG,
    referrerNpi: lineValue(prefill.referrerNpi) || DEFAULT_REFERRER_NPI,
    referrerAddress: lineValue(prefill.referrerAddress) || DEFAULT_REFERRER_ADDRESS,
    referrerEmail: normalizeKaiserReferrerEmail(prefill.referrerEmail),
    referrerPhone: lineValue(prefill.referrerPhone) || DEFAULT_REFERRER_PHONE,
    referrerRelationship: lineValue(prefill.referrerRelationship) || DEFAULT_REFERRER_RELATIONSHIP,
    currentLocationName: lineValue(prefill.currentLocationName),
    // Do not fall back to mailing/MCP address — 2.2 must be where the member currently lives.
    currentLocationAddress: lineValue(prefill.currentLocationAddress),
    // Staff type current cost / how it is paid. Do not copy Caspio or other member fields.
    alft22CurrentCost: '',
    alftTransitionsComments: lineValue(prefill.alftTransitionsComments),
    ecmProviderName: lineValue((prefill as any).ecmProviderName),
    ecmProviderContact: lineValue((prefill as any).ecmProviderContact),
    respite11Choice: lineValue((prefill as any).respite11Choice).toUpperCase() === 'B' ? 'B' : lineValue((prefill as any).respite11Choice).toUpperCase() === 'A' ? 'A' : '',
    respiteComments: lineValue((prefill as any).respiteComments),
  }));

  // 2.2 facility name is always typed by staff; drafts saved before this flag held a Caspio-prefilled name.
  const [facilityNameTypedByStaff, setFacilityNameTypedByStaff] = React.useState(false);
  // Current cost / how paid is always typed by staff; older drafts may hold Caspio-prefilled amounts.
  const [currentCostTypedByStaff, setCurrentCostTypedByStaff] = React.useState(false);
  const setCurrentCostFromStaff = React.useCallback((value: string) => {
    setCurrentCostTypedByStaff(true);
    setFormValues((prev) => (prev.alft22CurrentCost === value ? prev : { ...prev, alft22CurrentCost: value }));
  }, []);
  const setFacilityNameFromStaff = React.useCallback((value: string) => {
    setFacilityNameTypedByStaff(true);
    setFormValues((prev) => (prev.currentLocationName === value ? prev : { ...prev, currentLocationName: value }));
  }, []);

  // Keep Step 1 "current cost" answers in sync with the printable packet field.
  // Only follow Step 1 when that launcher value actually changes — a blank initial
  // prefill must not wipe a staff-typed or draft-restored value.
  const lastStep1CurrentCostRef = React.useRef(lineValue(prefill.alft22CurrentCost));
  React.useEffect(() => {
    const next = lineValue(prefill.alft22CurrentCost);
    if (next === lastStep1CurrentCostRef.current) return;
    lastStep1CurrentCostRef.current = next;
    if (next) setCurrentCostTypedByStaff(true);
    setFormValues((prev) => {
      if (lineValue(prev.alft22CurrentCost) === next) return prev;
      return { ...prev, alft22CurrentCost: next };
    });
  }, [prefill.alft22CurrentCost]);

  // CS Summary / application MRN is source of truth — keep the referral form in sync when it changes.
  React.useEffect(() => {
    const next = lineValue(prefill.memberMrn || prefill.memberMediCal);
    if (!next) return;
    setFormValues((prev) => {
      if (lineValue(prev.memberMrn) === next) return prev;
      return { ...prev, memberMrn: next };
    });
  }, [prefill.memberMrn, prefill.memberMediCal]);

  // Step 1 Best Contact confirmation can replace the Caregiver/Support Person after mount.
  React.useEffect(() => {
    const nextName = lineValue(prefill.caregiverName);
    const nextContact = lineValue(prefill.caregiverContact);
    setFormValues((prev) => {
      if (lineValue(prev.caregiverName) === nextName && lineValue(prev.caregiverContact) === nextContact) return prev;
      return { ...prev, caregiverName: nextName, caregiverContact: nextContact };
    });
  }, [prefill.caregiverName, prefill.caregiverContact]);

  React.useEffect(() => {
    const next = lineValue(prefill.currentLocationName);
    setFormValues((prev) => {
      if (lineValue(prev.currentLocationName) === next) return prev;
      if (next) setFacilityNameTypedByStaff(true);
      return { ...prev, currentLocationName: next };
    });
  }, [prefill.currentLocationName]);

  React.useEffect(() => {
    const next = lineValue(prefill.currentLocationAddress);
    setFormValues((prev) => {
      if (lineValue(prev.currentLocationAddress) === next) return prev;
      return { ...prev, currentLocationAddress: next };
    });
  }, [prefill.currentLocationAddress]);

  const [serviceUsage, setServiceUsage] = React.useState({
    ecm: false,
    ccm: false,
    chw: false,
    cs: false,
    respite: false,
    alfTransitions: true,
    homeTransition: false,
    personalCare: false,
    envAdaptations: false,
    meals: false,
    sobering: false,
    asthma: false,
    housingNavigation: false,
    housingDeposits: false,
    housingTenancy: false,
    dayHabilitation: false,
    recuperativeCare: false,
    shortTermHousing: false,
  });
  const [respite11Subsets, setRespite11Subsets] = React.useState({
    pediatricWaiver: false,
    foster: false,
    ccs: false,
    ghpp: false,
    complexCare: false,
    locationOk: false,
  });
  const [currentLivingLocation, setCurrentLivingLocation] = React.useState<'A' | 'B' | 'C' | ''>(() => {
    if (requiredAlft22Choice === 'A' || requiredAlft22Choice === 'B' || requiredAlft22Choice === 'C') {
      return requiredAlft22Choice;
    }
    return '';
  });
  const [isSendingToKaiser, setIsSendingToKaiser] = React.useState(false);
  const [isStep3Confirmed, setIsStep3Confirmed] = React.useState(false);
  const [emailPreviewOpen, setEmailPreviewOpen] = React.useState(false);
  const alreadySubmittedAtIso = String(initialStep5AcknowledgedAtIso || '').trim();
  const [duplicateSubmissionMessage, setDuplicateSubmissionMessage] = React.useState(() =>
    alreadySubmittedAtIso
      ? `This referral was already submitted${alreadySubmittedAtIso ? ` on ${alreadySubmittedAtIso}` : ''}. Enable override to send again.`
      : ''
  );
  const [overrideResubmit, setOverrideResubmit] = React.useState(false);
  const [overrideReason, setOverrideReason] = React.useState('');
  const [isPdfConfirmedForSend, setIsPdfConfirmedForSend] = React.useState(false);
  const [noticeContacts, setNoticeContacts] = React.useState({
    referrerName: '',
    referrerEmail: '',
    primaryName: '',
    primaryEmail: '',
  });
  const [noticeContactsStatus, setNoticeContactsStatus] = React.useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [notifyReferrer, setNotifyReferrer] = React.useState(true);
  const [notifyPrimaryContact, setNotifyPrimaryContact] = React.useState(true);
  const [step5AcknowledgedAtIso, setStep5AcknowledgedAtIso] = React.useState(String(initialStep5AcknowledgedAtIso || '').trim());
  const [emailDescription, setEmailDescription] = React.useState(() =>
    kaiserReferralEmailDescriptionForUsage(requiredSection1AlfUsage)
  );
  const [addressRegionManuallyVerified, setAddressRegionManuallyVerified] = React.useState(false);
  const [kaiserRoutingConfirmed, setKaiserRoutingConfirmed] = React.useState(false);
  const [isDraftHydrated, setIsDraftHydrated] = React.useState(false);
  const [autosaveStatus, setAutosaveStatus] = React.useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [lastAutosavedAtIso, setLastAutosavedAtIso] = React.useState('');
  const memberName = formValues.memberName;
  const referrerRelationship = lineValue(formValues.referrerRelationship).toLowerCase();
  const memberAddress = formValues.memberAddress;
  const currentLocationAddress = formValues.currentLocationAddress;
  const memberCounty = lineValue(prefill.memberCounty);
  const countyDerivedRegion = getKaiserRegionFromCounty(memberCounty);
  const [selectedKaiserRegion, setSelectedKaiserRegion] = React.useState<KaiserRegion>(() =>
    countyDerivedRegion === 'Kaiser North' ? 'Kaiser North' : 'Kaiser South'
  );
  const addressDerivedRegion = React.useMemo(
    () => getKaiserRegionFromAddress(memberAddress || currentLocationAddress),
    [memberAddress, currentLocationAddress]
  );
  const resolvedAddressRegion = addressDerivedRegion || countyDerivedRegion;
  const kaiserRegion = selectedKaiserRegion;
  const kaiserIntakeEmail = kaiserRegion === 'Kaiser North' ? KAISER_NORTH_INTAKE_EMAIL : KAISER_SOUTH_INTAKE_EMAIL;
  const kaiserProviderPortal = getKaiserProviderPortal(kaiserRegion);
  const regionMismatch =
    Boolean(resolvedAddressRegion) && resolvedAddressRegion !== selectedKaiserRegion;
  const needsRegionOverride = regionMismatch || !resolvedAddressRegion;
  const regionAddressValidationError = React.useMemo(() => {
    const normalizedAddress = lineValue(memberAddress || currentLocationAddress);
    if (!normalizedAddress) return 'Member mailing address is required before sending to Kaiser.';
    if (regionMismatch && !addressRegionManuallyVerified) {
      return `Selected region (${selectedKaiserRegion}) does not match the detected region (${resolvedAddressRegion}). Check the override below if South/North is correct for this member.`;
    }
    if (!resolvedAddressRegion && !addressRegionManuallyVerified) {
      return 'Address region could not be auto-verified. Please verify and confirm manually before sending.';
    }
    return '';
  }, [
    resolvedAddressRegion,
    addressRegionManuallyVerified,
    currentLocationAddress,
    memberAddress,
    regionMismatch,
    selectedKaiserRegion,
  ]);
  const currentLivingLocationLabel = React.useMemo(() => {
    if (currentLivingLocation === 'A') return 'A - Skilled Nursing Facility (SNF)';
    if (currentLivingLocation === 'B') return 'B - At home or in public subsidized housing';
    if (currentLivingLocation === 'C') return 'C - In an Assisted Living Facility / Board and Care';
    return 'Not selected';
  }, [currentLivingLocation]);
  const resolvedMemberName = memberName || 'Member';
  const resolvedMrn = formValues.memberMrn || 'N/A';
  const isReauthorizationRequest = requiredSection1AlfUsage === 'yes';
  const subjectLine = isReauthorizationRequest
    ? `Re-authorization Request for ${resolvedMemberName} and MRN: ${resolvedMrn}`
    : `Initial Authorization Request for ${resolvedMemberName} and MRN: ${resolvedMrn}`;
  const hasRequiredLocation = Boolean(currentLivingLocation);
  const hasRequiredSection1Usage = requiredSection1AlfUsage === 'yes' || requiredSection1AlfUsage === 'no';
  const canOpenSendDialog = hasRequiredLocation && hasRequiredSection1Usage && !isSendingToKaiser;
  const canOpenEmailTemplate = requiresKaiserReferralSendFlow && canOpenSendDialog;
  const isKaiserRoutingReady = !regionAddressValidationError && kaiserRoutingConfirmed;
  const isStep2PdfEnabled = Boolean(isPdfPreviewStepEnabled) && isKaiserRoutingReady;
  const step2MissingRequirements = React.useMemo(() => {
    const missing = Array.isArray(pdfPreviewMissingRequirements)
      ? pdfPreviewMissingRequirements.map((item) => String(item || '').trim()).filter(Boolean)
      : [];
    if (!isPdfPreviewStepEnabled && missing.length === 0) {
      missing.push('Complete the required selections above (Section 2.2 / Section 1 / current cost)');
    }
    if (regionAddressValidationError) {
      missing.push(regionAddressValidationError);
    } else if (!kaiserRoutingConfirmed) {
      missing.push('Step 1 — confirm Kaiser North or South intake routing');
    }
    return missing;
  }, [
    isPdfPreviewStepEnabled,
    kaiserRoutingConfirmed,
    pdfPreviewMissingRequirements,
    regionAddressValidationError,
  ]);
  const step2ActivationHint = isStep2PdfEnabled
    ? 'Activated: required selections and Kaiser North/South routing are confirmed.'
    : step2MissingRequirements.length === 1
      ? `Still needed: ${step2MissingRequirements[0]}`
      : `Still needed (${step2MissingRequirements.length}): complete the items below.`;
  const submitterEmail = lineValue(loggedInUserEmail).toLowerCase();
  const submitterName =
    lineValue(loggedInUserName) ||
    inferNameFromEmail(submitterEmail) ||
    'Unknown staff';
  const toRecipients = React.useMemo(() => {
    const email = String(kaiserIntakeEmail || '').trim();
    return email && email.includes('@') ? [email, KAISER_REFERRALS_COPY_EMAIL] : [];
  }, [kaiserIntakeEmail]);
  const ccRecipients = React.useMemo(
    () =>
      Array.from(
        new Set(
          [...KAISER_REFERRAL_CC_RECIPIENTS, submitterEmail]
            .map((value) => String(value || '').trim())
            .filter((value) => Boolean(value) && value.includes('@'))
        )
      ),
    [submitterEmail]
  );
  const previewMessage = `Hello ${kaiserRegion || 'Kaiser South'} Intake,\n\n${emailDescription.trim()}\n\nMember: ${resolvedMemberName}\nMRN: ${resolvedMrn}\nCounty: ${memberCounty || 'N/A'}\n\nThank you.`;
  const step5AcknowledgedAtLabel = React.useMemo(() => {
    const raw = String(step5AcknowledgedAtIso || '').trim();
    if (!raw) return '';
    const parsed = new Date(raw);
    return Number.isNaN(parsed.getTime()) ? raw : parsed.toLocaleString();
  }, [step5AcknowledgedAtIso]);
  const draftStorageKey = React.useMemo(() => {
    const appKey = lineValue(applicationId) || 'standalone';
    const userKey = lineValue(userId) || 'nouser';
    const memberKey = lineValue(memberClientId || prefill.memberMrn || prefill.memberName) || 'member';
    return `kaiser-referral-draft:${appKey}:${userKey}:${memberKey}`.toLowerCase();
  }, [applicationId, userId, memberClientId, prefill.memberMrn, prefill.memberName]);
  const shouldSkipDraftHydration = React.useMemo(() => {
    const context = lineValue(referralContext).toLowerCase();
    return context === 'email_log_reopen' || context === 'submitted_view_reopen';
  }, [referralContext]);
  const autosavePayload = React.useMemo(
    () => ({
      formValues,
      facilityNameTypedByStaff,
      currentCostTypedByStaff,
      emailDescription,
      isStep3Confirmed,
      currentLivingLocation,
      section1AlfUsage: requiredSection1AlfUsage,
      selectedKaiserRegion,
      addressRegionManuallyVerified,
      kaiserRoutingConfirmed,
      serviceUsage,
      respite11Subsets,
    }),
    [
      formValues,
      facilityNameTypedByStaff,
      currentCostTypedByStaff,
      emailDescription,
      isStep3Confirmed,
      currentLivingLocation,
      requiredSection1AlfUsage,
      selectedKaiserRegion,
      addressRegionManuallyVerified,
      kaiserRoutingConfirmed,
      serviceUsage,
      respite11Subsets,
    ]
  );
  const lastAutosavedAtLabel = React.useMemo(() => {
    const raw = String(lastAutosavedAtIso || '').trim();
    if (!raw) return '';
    const parsed = new Date(raw);
    return Number.isNaN(parsed.getTime()) ? raw : parsed.toLocaleString();
  }, [lastAutosavedAtIso]);

  React.useEffect(() => {
    if (requiredAlft22Choice === 'A' || requiredAlft22Choice === 'B' || requiredAlft22Choice === 'C') {
      setCurrentLivingLocation(requiredAlft22Choice);
    }
  }, [requiredAlft22Choice]);

  React.useEffect(() => {
    const hasRespiteDetails =
      Boolean(formValues.respite11Choice) ||
      Boolean(formValues.respiteComments) ||
      Object.values(respite11Subsets).some(Boolean);
    if (!hasRespiteDetails) return;
    setServiceUsage((prev) => (prev.respite ? prev : { ...prev, respite: true }));
  }, [formValues.respite11Choice, formValues.respiteComments, respite11Subsets]);

  React.useEffect(() => {
    if (!formValues.ecmProviderName && !formValues.ecmProviderContact) return;
    setServiceUsage((prev) => (prev.ecm ? prev : { ...prev, ecm: true }));
  }, [formValues.ecmProviderName, formValues.ecmProviderContact]);

  React.useEffect(() => {
    setServiceUsage((prev) => ({
      ...prev,
      alfTransitions: true,
    }));
  }, [requiredSection1AlfUsage]);

  React.useEffect(() => {
    if (!(requiredSection1AlfUsage === 'yes' || requiredSection1AlfUsage === 'no')) return;
    const nextDescription = kaiserReferralEmailDescriptionForUsage(requiredSection1AlfUsage);
    setEmailDescription((prev) =>
      isAutoKaiserReferralEmailDescription(prev) ? nextDescription : prev
    );
  }, [requiredSection1AlfUsage]);

  React.useEffect(() => {
    setAddressRegionManuallyVerified(false);
    setKaiserRoutingConfirmed(false);
  }, [memberAddress, currentLocationAddress, selectedKaiserRegion]);

  React.useEffect(() => {
    if (!onCaregiverChange) return;
    onCaregiverChange({
      caregiverName: lineValue(formValues.caregiverName),
      caregiverContact: lineValue(formValues.caregiverContact),
    });
  }, [formValues.caregiverName, formValues.caregiverContact, onCaregiverChange]);

  React.useEffect(() => {
    if (!onMemberContactAddressChange) return;
    onMemberContactAddressChange({
      memberPhone: lineValue(formValues.memberPhone),
      memberAddress: lineValue(formValues.memberAddress),
    });
  }, [formValues.memberPhone, formValues.memberAddress, onMemberContactAddressChange]);

  React.useEffect(() => {
    if (!onFormValuesChange) return;
    onFormValuesChange({
      memberName: lineValue(formValues.memberName),
      memberDob: lineValue(formValues.memberDob),
      memberPhone: lineValue(formValues.memberPhone),
      memberAddress: lineValue(formValues.memberAddress),
      memberMrn: lineValue(formValues.memberMrn),
      caregiverName: lineValue(formValues.caregiverName),
      caregiverContact: lineValue(formValues.caregiverContact),
      referralDate: lineValue(formValues.referralDate),
      referrerName: DEFAULT_REFERRER_NAME,
      referrerOrganization: lineValue(formValues.referrerOrganization),
      referrerNpi: lineValue(formValues.referrerNpi),
      referrerAddress: lineValue(formValues.referrerAddress),
      referrerEmail: DEFAULT_REFERRER_EMAIL,
      referrerPhone: lineValue(formValues.referrerPhone),
      referrerRelationship: lineValue(formValues.referrerRelationship),
      currentLocationName: lineValue(formValues.currentLocationName),
      currentLocationAddress: lineValue(formValues.currentLocationAddress),
      alft22CurrentCost: lineValue(formValues.alft22CurrentCost),
      alftTransitionsComments: lineValue(formValues.alftTransitionsComments),
      ecmProviderName: lineValue(formValues.ecmProviderName),
      ecmProviderContact: lineValue(formValues.ecmProviderContact),
      respite11Choice: lineValue(formValues.respite11Choice),
      respiteComments: lineValue(formValues.respiteComments),
      respite11Subsets: Object.entries(respite11Subsets)
        .filter(([, on]) => on)
        .map(([key]) => key)
        .join(','),
      section1Usage: Object.entries(serviceUsage)
        .filter(([, on]) => on)
        .map(([key]) => key)
        .join(','),
      alft22Choice: currentLivingLocation,
    });
  }, [formValues, currentLivingLocation, onFormValuesChange, respite11Subsets, serviceUsage]);

  React.useEffect(() => {
    if (shouldSkipDraftHydration) {
      setIsDraftHydrated(true);
      return;
    }
    let cancelled = false;
    const parseSavedAt = (value: unknown) => {
      const parsed = new Date(String(value || ''));
      return Number.isNaN(parsed.getTime()) ? 0 : parsed.getTime();
    };
    const applyDraft = (draft: any) => {
      if (!draft || typeof draft !== 'object') return;
      const draftFormValues = draft.formValues && typeof draft.formValues === 'object' ? draft.formValues : {};
      const nonEmptyOrPrev = (value: unknown, prevValue: string) => {
        const next = lineValue(String(value ?? ''));
        return next ? next : prevValue;
      };
      const nonEmptyDateOrPrev = (value: unknown, prevValue: string) => {
        const next = toMmDdYyyy(String(value ?? ''));
        return lineValue(next) ? next : prevValue;
      };
      const nonEmptyPhoneOrPrev = (value: unknown, prevValue: string) => {
        const next = formatPhoneDashed(String(value ?? ''));
        return lineValue(next) ? next : prevValue;
      };
      setFormValues((prev) => ({
        ...prev,
        memberName:
          Object.prototype.hasOwnProperty.call(draftFormValues, 'memberName')
            ? nonEmptyOrPrev(normalizeMemberName((draftFormValues as any).memberName), prev.memberName)
            : prev.memberName,
        memberDob:
          Object.prototype.hasOwnProperty.call(draftFormValues, 'memberDob')
            ? nonEmptyDateOrPrev((draftFormValues as any).memberDob, prev.memberDob)
            : prev.memberDob,
        memberPhone:
          Object.prototype.hasOwnProperty.call(draftFormValues, 'memberPhone')
            ? nonEmptyPhoneOrPrev((draftFormValues as any).memberPhone, prev.memberPhone)
            : prev.memberPhone,
        memberAddress:
          Object.prototype.hasOwnProperty.call(draftFormValues, 'memberAddress')
            ? nonEmptyOrPrev((draftFormValues as any).memberAddress, prev.memberAddress)
            : prev.memberAddress,
        // Prefer launcher/application MRN (CS Summary) over a stale autosaved draft MRN.
        memberMrn: (() => {
          const fromPrefill = lineValue(prefill.memberMrn || prefill.memberMediCal);
          if (fromPrefill) return fromPrefill;
          if (Object.prototype.hasOwnProperty.call(draftFormValues, 'memberMrn')) {
            return nonEmptyOrPrev((draftFormValues as any).memberMrn, prev.memberMrn);
          }
          return prev.memberMrn;
        })(),
        caregiverName:
          !caregiverReadOnly && Object.prototype.hasOwnProperty.call(draftFormValues, 'caregiverName')
            ? nonEmptyOrPrev((draftFormValues as any).caregiverName, prev.caregiverName)
            : prev.caregiverName,
        caregiverContact:
          !caregiverReadOnly && Object.prototype.hasOwnProperty.call(draftFormValues, 'caregiverContact')
            ? nonEmptyOrPrev((draftFormValues as any).caregiverContact, prev.caregiverContact)
            : prev.caregiverContact,
        referralDate:
          Object.prototype.hasOwnProperty.call(draftFormValues, 'referralDate')
            ? nonEmptyDateOrPrev((draftFormValues as any).referralDate, prev.referralDate)
            : prev.referralDate,
        referrerName: DEFAULT_REFERRER_NAME,
        referrerOrganization:
          Object.prototype.hasOwnProperty.call(draftFormValues, 'referrerOrganization')
            ? lineValue((draftFormValues as any).referrerOrganization)
            : prev.referrerOrganization,
        referrerNpi:
          Object.prototype.hasOwnProperty.call(draftFormValues, 'referrerNpi')
            ? lineValue((draftFormValues as any).referrerNpi)
            : prev.referrerNpi,
        referrerAddress:
          Object.prototype.hasOwnProperty.call(draftFormValues, 'referrerAddress')
            ? lineValue((draftFormValues as any).referrerAddress)
            : prev.referrerAddress,
        referrerEmail: DEFAULT_REFERRER_EMAIL,
        referrerPhone:
          Object.prototype.hasOwnProperty.call(draftFormValues, 'referrerPhone')
            ? lineValue((draftFormValues as any).referrerPhone)
            : prev.referrerPhone,
        referrerRelationship:
          Object.prototype.hasOwnProperty.call(draftFormValues, 'referrerRelationship')
            ? lineValue((draftFormValues as any).referrerRelationship)
            : prev.referrerRelationship,
        currentLocationName:
          draft.facilityNameTypedByStaff === true &&
          Object.prototype.hasOwnProperty.call(draftFormValues, 'currentLocationName')
            ? lineValue((draftFormValues as any).currentLocationName)
            : prev.currentLocationName,
        currentLocationAddress: (() => {
          const draftAddress = Object.prototype.hasOwnProperty.call(draftFormValues, 'currentLocationAddress')
            ? lineValue((draftFormValues as any).currentLocationAddress)
            : '';
          if (/\d/.test(draftAddress)) return draftAddress;
          return lineValue(prev.currentLocationAddress) || draftAddress;
        })(),
        alft22CurrentCost:
          draft.currentCostTypedByStaff === true &&
          Object.prototype.hasOwnProperty.call(draftFormValues, 'alft22CurrentCost')
            ? lineValue((draftFormValues as any).alft22CurrentCost)
            : prev.alft22CurrentCost,
        alftTransitionsComments:
          Object.prototype.hasOwnProperty.call(draftFormValues, 'alftTransitionsComments')
            ? lineValue((draftFormValues as any).alftTransitionsComments)
            : prev.alftTransitionsComments,
        ecmProviderName:
          Object.prototype.hasOwnProperty.call(draftFormValues, 'ecmProviderName')
            ? lineValue((draftFormValues as any).ecmProviderName)
            : prev.ecmProviderName,
        ecmProviderContact:
          Object.prototype.hasOwnProperty.call(draftFormValues, 'ecmProviderContact')
            ? lineValue((draftFormValues as any).ecmProviderContact)
            : prev.ecmProviderContact,
        respite11Choice:
          Object.prototype.hasOwnProperty.call(draftFormValues, 'respite11Choice')
            ? lineValue((draftFormValues as any).respite11Choice).toUpperCase() === 'B'
              ? 'B'
              : lineValue((draftFormValues as any).respite11Choice).toUpperCase() === 'A'
                ? 'A'
                : prev.respite11Choice
            : prev.respite11Choice,
        respiteComments:
          Object.prototype.hasOwnProperty.call(draftFormValues, 'respiteComments')
            ? lineValue((draftFormValues as any).respiteComments)
            : prev.respiteComments,
      }));
      if (Object.prototype.hasOwnProperty.call(draft, 'emailDescription')) {
        const draftDescription = lineValue((draft as any).emailDescription);
        setEmailDescription(
          isAutoKaiserReferralEmailDescription(draftDescription)
            ? kaiserReferralEmailDescriptionForUsage(requiredSection1AlfUsage)
            : draftDescription
        );
      } else if (requiredSection1AlfUsage === 'yes' || requiredSection1AlfUsage === 'no') {
        setEmailDescription(kaiserReferralEmailDescriptionForUsage(requiredSection1AlfUsage));
      }
      if (Object.prototype.hasOwnProperty.call(draft, 'isStep3Confirmed')) {
        setIsStep3Confirmed(Boolean((draft as any).isStep3Confirmed));
      }
      if (draft.facilityNameTypedByStaff === true) setFacilityNameTypedByStaff(true);
      if (draft.currentCostTypedByStaff === true) setCurrentCostTypedByStaff(true);
      if (Object.prototype.hasOwnProperty.call(draft, 'currentLivingLocation')) {
        const raw = String((draft as any).currentLivingLocation || '').trim();
        if (raw === 'A' || raw === 'B' || raw === 'C') setCurrentLivingLocation(raw);
      }
      if (draft.serviceUsage && typeof draft.serviceUsage === 'object') {
        setServiceUsage((prev) => ({ ...prev, ...(draft.serviceUsage as typeof prev) }));
      }
      if (draft.respite11Subsets && typeof draft.respite11Subsets === 'object') {
        setRespite11Subsets((prev) => ({ ...prev, ...(draft.respite11Subsets as typeof prev) }));
      }
      if (Object.prototype.hasOwnProperty.call(draft, 'selectedKaiserRegion')) {
        const raw = String((draft as any).selectedKaiserRegion || '').trim();
        if (raw === 'Kaiser North' || raw === 'Kaiser South') {
          setSelectedKaiserRegion(raw);
        }
      }
      if (Object.prototype.hasOwnProperty.call(draft, 'addressRegionManuallyVerified')) {
        setAddressRegionManuallyVerified(Boolean((draft as any).addressRegionManuallyVerified));
      }
      if (Object.prototype.hasOwnProperty.call(draft, 'kaiserRoutingConfirmed')) {
        setKaiserRoutingConfirmed(Boolean((draft as any).kaiserRoutingConfirmed));
      }
      const savedAtIso = String((draft as any).savedAtIso || '').trim();
      if (savedAtIso) setLastAutosavedAtIso(savedAtIso);
    };

    const hydrateDraft = async () => {
      let localDraft: any = null;
      try {
        const localRaw = window.localStorage.getItem(draftStorageKey);
        if (localRaw) {
          localDraft = JSON.parse(localRaw);
        }
      } catch {
        localDraft = null;
      }

      let remoteDraft: any = null;
      if (lineValue(applicationId) || lineValue(draftStorageKey)) {
        try {
          const params = new URLSearchParams({
            applicationId: lineValue(applicationId),
            userId: lineValue(userId),
            draftKey: lineValue(draftStorageKey),
          });
          const response = await fetch(`/api/forms/kaiser-referral/autosave?${params.toString()}`, {
            headers: await firebaseAuthHeaders(),
            cache: 'no-store',
          });
          const result = await response.json().catch(() => ({}));
          if (response.ok && result?.success && result?.draft && typeof result.draft === 'object') {
            remoteDraft = result.draft;
          }
        } catch {
          remoteDraft = null;
        }
      }

      if (cancelled) return;
      const localTime = parseSavedAt(localDraft?.savedAtIso);
      const remoteTime = parseSavedAt(remoteDraft?.savedAtIso);
      if (localDraft || remoteDraft) {
        applyDraft(remoteTime >= localTime ? remoteDraft || localDraft : localDraft || remoteDraft);
      }
      setIsDraftHydrated(true);
    };

    void hydrateDraft();
    return () => {
      cancelled = true;
    };
  }, [applicationId, userId, draftStorageKey, shouldSkipDraftHydration, prefill.memberMrn, prefill.memberMediCal]);

  const saveDraftNow = React.useCallback(async (): Promise<boolean> => {
    if (!isDraftHydrated) return false;
    const savedAtIso = new Date().toISOString();
    const draft = {
      ...autosavePayload,
      savedAtIso,
    };
    setAutosaveStatus('saving');
    try {
      window.localStorage.setItem(draftStorageKey, JSON.stringify(draft));
      const response = await fetch('/api/forms/kaiser-referral/autosave', {
        method: 'POST',
        headers: { ...(await firebaseAuthHeaders()), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          applicationId: lineValue(applicationId),
          userId: lineValue(userId),
          memberClientId: lineValue(memberClientId),
          referralContext: lineValue(referralContext),
          draftKey: lineValue(draftStorageKey),
          draft,
        }),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => ({}));
        throw new Error(String(result?.error || 'Failed to autosave draft.'));
      }
      setLastAutosavedAtIso(savedAtIso);
      setAutosaveStatus('saved');
      return true;
    } catch (error) {
      console.warn('[kaiser-referral] autosave failed:', error);
      setAutosaveStatus('error');
      return false;
    }
  }, [applicationId, autosavePayload, draftStorageKey, isDraftHydrated, memberClientId, referralContext, userId]);

  React.useEffect(() => {
    if (!isDraftHydrated) return;
    const handle = window.setTimeout(() => {
      void saveDraftNow();
    }, 700);
    return () => window.clearTimeout(handle);
  }, [isDraftHydrated, saveDraftNow]);

  const ensureDraftSavedBeforeAction = React.useCallback(
    async (actionLabel: string) => {
      const saved = await saveDraftNow();
      if (saved) return true;
      return await appConfirm(`Could not save a backup draft before ${actionLabel}. Continue anyway?`);
    },
    [saveDraftNow]
  );

  const buildPacketPdfBlob = async () => {
    if (!packetRef.current) {
      throw new Error('Form preview is not ready yet. Please wait a moment and try again.');
    }
    const pages = Array.from(packetRef.current.querySelectorAll<HTMLElement>('.kaiser-packet-page'));
    if (!pages.length) {
      throw new Error('Printable packet pages were not found.');
    }

    // Keep pages 7-14 hidden on-screen, but include them in generated PDFs.
    const hiddenSecondaryPages = pages.filter((page) => page.classList.contains('screen-secondary-cs-hidden'));
    const previousInlineDisplayValues = hiddenSecondaryPages.map((page) => page.style.display);
    hiddenSecondaryPages.forEach((page) => {
      page.style.display = 'flex';
    });

    let pdfBytes: Uint8Array;
    try {
      pdfBytes = await generatePdfFromHtmlSections(pages, {
        stampPageNumbers: false,
        options: {
          marginIn: 0.08,
          scale: 3,
          orientation: 'portrait',
          format: 'letter',
          topBufferPts: 4,
          treatEachSectionAsSinglePage: true,
          imageFormat: 'png',
          fitSafetyScale: 0.998,
        },
      });
    } finally {
      hiddenSecondaryPages.forEach((page, index) => {
        page.style.display = previousInlineDisplayValues[index];
      });
    }

    return new Blob([pdfBytes], { type: 'application/pdf' });
  };

  const handleOpenEmailPreview = async () => {
    if (!currentLivingLocation) {
      await appAlert('Section 2.2 is required: select either A, B, or C for where the member is currently living.');
      return;
    }
    if (currentLivingLocation === 'C' && !lineValue(formValues.currentLocationName)) {
      await appAlert('Section 2.2 requires the Assisted Living / Board and Care facility name when ALF is selected.');
      return;
    }
    if (!hasRequiredSection1Usage) {
      await appAlert('Section 1 Current Service Usage is required: choose Yes or No for Assisted Living Facility Transitions.');
      return;
    }
    if (!lineValue(formValues.alft22CurrentCost)) {
      await appAlert('Current cost and how it\'s being covered is required before sending to Kaiser Intake.');
      return;
    }
    // Step 3 remains visible for explicit confirmation, but no longer blocks Step 4.
    if (!isStep3Confirmed) setIsStep3Confirmed(true);
    if (!lineValue(formValues.memberPhone)) {
      await appAlert('Member phone number is required before sending to Kaiser Intake.');
      return;
    }
    void (async () => {
      const canProceed = await ensureDraftSavedBeforeAction('opening the send preview');
      if (!canProceed) return;
      setIsPdfConfirmedForSend(true);
      setNotifyReferrer(true);
      setNotifyPrimaryContact(true);
      setNoticeContactsStatus(applicationId ? 'loading' : 'ready');
      if (applicationId) {
        void (async () => {
          try {
            const params = new URLSearchParams({
              applicationId: String(applicationId || ''),
              userId: String(userId || ''),
            });
            const response = await fetch(`/api/forms/kaiser-referral/notice-contacts?${params.toString()}`, {
              cache: 'no-store',
              headers: await firebaseAuthHeaders(),
            });
            const result = await response.json().catch(() => ({}));
            if (!response.ok || !result?.success) {
              throw new Error(String(result?.error || 'Could not load referrer and primary contact.'));
            }
            const referrerEmail = String(result?.referrerEmail || '').trim();
            const primaryEmail = String(result?.primaryEmail || '').trim();
            setNoticeContacts({
              referrerName: String(result?.referrerName || '').trim(),
              referrerEmail,
              primaryName: String(result?.primaryName || '').trim(),
              primaryEmail,
            });
            setNotifyReferrer(looksLikeNoticeEmail(referrerEmail));
            setNotifyPrimaryContact(looksLikeNoticeEmail(primaryEmail));
            setNoticeContactsStatus('ready');
          } catch {
            setNoticeContacts({ referrerName: '', referrerEmail: '', primaryName: '', primaryEmail: '' });
            setNoticeContactsStatus('error');
          }
        })();
      } else {
        setNoticeContacts({ referrerName: '', referrerEmail: '', primaryName: '', primaryEmail: '' });
      }
      // Open on next tick to avoid Radix outside-click close race from the same button click.
      window.setTimeout(() => setEmailPreviewOpen(true), 0);
    })();
  };

  const buildAttachmentBlob = async () => {
    const templatePdfUrl = buildTemplatePdfUrl?.(true);
    if (templatePdfUrl) {
      const pdfResponse = await fetch(templatePdfUrl, { cache: 'no-store' });
      if (!pdfResponse.ok) {
        throw new Error(`Failed to build template PDF (HTTP ${pdfResponse.status})`);
      }
      return pdfResponse.blob();
    }
    if (!packetRef.current) {
      throw new Error('Form preview is not ready yet. Please wait a moment and try again.');
    }
    return buildPacketPdfBlob();
  };

  const handleSendToKaiserIntake = async () => {
    if (regionAddressValidationError) {
      await appAlert(regionAddressValidationError);
      return;
    }
    if (!submitterEmail || !submitterEmail.includes('@')) {
      await appAlert('A valid logged-in staff email is required so you are copied on the Kaiser send.');
      return;
    }
    if ((alreadySubmittedAtIso || duplicateSubmissionMessage) && !overrideResubmit) {
      setDuplicateSubmissionMessage(
        alreadySubmittedAtIso
          ? `This referral was already submitted on ${alreadySubmittedAtIso}. Enable override to send again.`
          : duplicateSubmissionMessage || 'This referral has already been submitted. Enable override to resend.'
      );
      await appAlert('This Kaiser referral has already been submitted. Enable override to resend.');
      return;
    }
    if (overrideResubmit && !overrideReason.trim()) {
      await appAlert('Override reason is required when resubmitting.');
      return;
    }
    const canProceed = await ensureDraftSavedBeforeAction('sending to Kaiser Intake');
    if (!canProceed) return;
    setIsSendingToKaiser(true);
    try {
      const formSnapshot = {
        applicationId: String(applicationId || ''),
        userId: String(userId || ''),
        taskId: String(taskId || ''),
        memberClientId: String(memberClientId || ''),
        referralContext: String(referralContext || ''),
        memberName: lineValue(formValues.memberName),
        memberDob: lineValue(formValues.memberDob),
        memberPhone: lineValue(formValues.memberPhone),
        memberEmail: lineValue(prefill.memberEmail),
        memberAddress: lineValue(formValues.memberAddress),
        memberMrn: lineValue(formValues.memberMrn),
        memberMediCal: lineValue(prefill.memberMediCal || prefill.memberMrn || formValues.memberMrn),
        caregiverName: lineValue(formValues.caregiverName),
        caregiverContact: lineValue(formValues.caregiverContact),
        referralDate: lineValue(formValues.referralDate),
        referrerName: DEFAULT_REFERRER_NAME,
        referrerOrganization: lineValue(formValues.referrerOrganization),
        referrerNpi: lineValue(formValues.referrerNpi),
        referrerAddress: lineValue(formValues.referrerAddress),
        referrerEmail: DEFAULT_REFERRER_EMAIL,
        referrerPhone: lineValue(formValues.referrerPhone),
        referrerRelationship: lineValue(formValues.referrerRelationship),
        currentLocationName: lineValue(formValues.currentLocationName),
        currentLocationAddress: lineValue(formValues.currentLocationAddress),
        submitterName: lineValue(submitterName),
        submitterEmail: lineValue(submitterEmail),
        healthPlan: lineValue(prefill.healthPlan),
        memberCounty: lineValue(memberCounty),
        kaiserRegion: lineValue(selectedKaiserRegion),
        addressRegionVerified: !regionAddressValidationError,
        alft22Choice: lineValue(currentLivingLocation),
        section1AlfUsage: lineValue(requiredSection1AlfUsage),
        kaiserAuthAlreadyReceived: requiresKaiserReferralSendFlow ? '0' : '1',
        returnTo:
          kaiserReferralMemberApplicationHref({ applicationId, userId, returnTo }) ||
          '/admin/email-logs/kaiser-referrals',
      };
      const pdfBlob = await buildAttachmentBlob();
      const pdfBase64 = await blobToBase64(pdfBlob);

      const response = await fetch('/api/forms/kaiser-referral/send-intake', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to: kaiserIntakeEmail,
          region: selectedKaiserRegion || 'Kaiser South',
          applicationId: String(applicationId || ''),
          userId: String(userId || ''),
          memberName: memberName || 'Member',
          memberAddress: lineValue(formValues.memberAddress || formValues.currentLocationAddress),
          memberMrn: formValues.memberMrn || '',
          memberCounty: memberCounty || '',
          addressRegionManuallyVerified: Boolean(addressRegionManuallyVerified),
          referrerName: DEFAULT_REFERRER_NAME,
          referrerEmail: DEFAULT_REFERRER_EMAIL,
          submitterName,
          submitterEmail,
          taskId: String(taskId || ''),
          memberClientId: String(memberClientId || ''),
          referralContext: String(referralContext || ''),
          customSubject: subjectLine,
          customMessage: emailDescription,
          pdfBase64,
          fileName: buildKaiserReferralFileName(memberName || 'Member'),
          overrideResubmit,
          overrideReason: overrideResubmit ? overrideReason.trim() : '',
          formSnapshot,
          notifyReferrer: Boolean(applicationId) && notifyReferrer,
          notifyPrimaryContact: Boolean(applicationId) && notifyPrimaryContact,
        }),
      });

      const result = await response.json().catch(() => ({}));
      if (response.status === 409) {
        setDuplicateSubmissionMessage(
          String(
            result?.error ||
              `This referral was already submitted${result?.alreadySubmittedAt ? ` on ${result.alreadySubmittedAt}` : ''}.`
          )
        );
        return;
      }
      if (!response.ok || !result?.success) {
        throw new Error(String(result?.error || 'Failed to send email.'));
      }

      setEmailPreviewOpen(false);
      setDuplicateSubmissionMessage('');
      const acknowledgedAt = String(result?.submittedAtIso || '').trim() || new Date().toISOString();
      setStep5AcknowledgedAtIso(acknowledgedAt);
      const familyNotice = result?.familyNotice as
        | { sent?: boolean; to?: string[]; skippedReason?: string; error?: string }
        | undefined;
      const familyNoticeLine = familyNotice?.sent
        ? ` Notice emailed to ${(familyNotice.to || []).join(' and ')}.`
        : familyNotice?.error
          ? ` Referrer and primary contact notice failed: ${familyNotice.error}`
          : familyNotice?.skippedReason
            ? ` ${familyNotice.skippedReason}`
            : '';
      await appAlert(`Sent to ${toRecipients.join(' and ')} successfully.${familyNoticeLine}`);
      const memberApplicationHref = kaiserReferralMemberApplicationHref({
        applicationId,
        userId,
        returnTo,
      });
      if (requiresKaiserReferralSendFlow && memberApplicationHref && typeof window !== 'undefined') {
        window.location.assign(memberApplicationHref);
      }
    } catch (error: any) {
      await appAlert(`Send failed: ${String(error?.message || error)}`);
    } finally {
      setIsSendingToKaiser(false);
    }
  };

  return (
    <>
      <Dialog
        open={emailPreviewOpen}
        onOpenChange={(open) => {
          setEmailPreviewOpen(open);
          if (!open) {
            setIsPdfConfirmedForSend(false);
          }
        }}
      >
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-hidden flex flex-col">
          <DialogHeader>
            <DialogTitle>Kaiser Pre-Email Send Template</DialogTitle>
            <DialogDescription>Add any custom message, confirm PDF was reviewed, then send.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm overflow-y-auto pr-1">
            <div className="rounded-md border border-blue-200 bg-blue-50 p-3 text-xs text-blue-900">
              PDF view was acknowledged. You can now customize message and send.
            </div>
            {duplicateSubmissionMessage ? (
              <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-amber-900">
                <div className="font-semibold">Referral already submitted</div>
                <div className="mt-1 text-xs">{duplicateSubmissionMessage}</div>
                <div className="mt-2 flex items-center gap-2">
                  <Button
                    type="button"
                    variant={overrideResubmit ? 'default' : 'outline'}
                    size="sm"
                    onClick={() => setOverrideResubmit((prev) => !prev)}
                    disabled={isSendingToKaiser}
                  >
                    {overrideResubmit ? 'Override enabled' : 'Enable override resend'}
                  </Button>
                </div>
                {overrideResubmit ? (
                  <div className="mt-2">
                    <div className="text-xs text-muted-foreground">Override reason (required)</div>
                    <Textarea
                      value={overrideReason}
                      onChange={(e) => setOverrideReason(e.target.value)}
                      rows={2}
                      disabled={isSendingToKaiser}
                      placeholder="Reason for resubmitting this referral"
                    />
                  </div>
                ) : null}
              </div>
            ) : null}
            <div>
              <div className="text-xs text-muted-foreground">To</div>
              <div className="space-y-2">
                <select
                  value={selectedKaiserRegion}
                  onChange={(event) => setSelectedKaiserRegion(event.target.value as KaiserRegion)}
                  className="w-full rounded-md border bg-background px-2 py-1 text-sm"
                  disabled={isSendingToKaiser}
                >
                  <option value="Kaiser North">Kaiser Northern California ({KAISER_NORTH_INTAKE_EMAIL})</option>
                  <option value="Kaiser South">Kaiser Southern California ({KAISER_SOUTH_INTAKE_EMAIL})</option>
                </select>
                <div className="space-y-0.5 text-sm">
                  <div>
                    <span className="font-medium">{kaiserRegion} intake:</span> {kaiserIntakeEmail}
                  </div>
                  <div>
                    <span className="font-medium">ILS:</span> {KAISER_REFERRALS_COPY_EMAIL}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    To: {toRecipients.join(', ')}
                  </div>
                </div>
              </div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground">CC (includes the staff member who sends)</div>
              <div>{ccRecipients.join(', ') || '—'}</div>
            </div>
            <FamilyNoticeChoices
              applicationId={String(applicationId || '')}
              status={noticeContactsStatus}
              contacts={noticeContacts}
              notifyReferrer={notifyReferrer}
              notifyPrimaryContact={notifyPrimaryContact}
              disabled={isSendingToKaiser}
              onNotifyReferrerChange={setNotifyReferrer}
              onNotifyPrimaryContactChange={setNotifyPrimaryContact}
            />
            <div className="rounded-md border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
              <div>
                Mailing address check:{' '}
                <span className="font-semibold">{lineValue(memberAddress || currentLocationAddress) || 'Not provided'}</span>
              </div>
              <div className="mt-1">
                Address-derived region:{' '}
                <span className="font-semibold">{resolvedAddressRegion || 'Unable to detect automatically'}</span>
                {!addressDerivedRegion && resolvedAddressRegion ? (
                  <span className="ml-2 text-[11px] text-slate-500">
                    (from member county)
                  </span>
                ) : null}
              </div>
              {needsRegionOverride ? (
                <label className="mt-2 flex items-start gap-2 rounded border border-amber-200 bg-amber-50 p-2 text-amber-950">
                  <input
                    type="checkbox"
                    checked={addressRegionManuallyVerified}
                    onChange={(event) => {
                      setAddressRegionManuallyVerified(event.target.checked);
                      if (!event.target.checked) setKaiserRoutingConfirmed(false);
                    }}
                    disabled={isSendingToKaiser}
                  />
                  <span>
                    {regionMismatch
                      ? `Override: I confirmed this member should use ${selectedKaiserRegion} even though detection says ${resolvedAddressRegion}.`
                      : 'I verified this member mailing address belongs to the selected Kaiser region.'}
                  </span>
                </label>
              ) : null}
              {regionAddressValidationError ? (
                <div className="mt-2 rounded-md border border-red-200 bg-red-50 p-2 text-red-700">
                  {regionAddressValidationError}
                </div>
              ) : (
                <div className="mt-2 text-emerald-700">
                  {addressRegionManuallyVerified && regionMismatch
                    ? 'Override accepted — address-region check passed.'
                    : 'Address-region check passed.'}
                </div>
              )}
            </div>
            <div>
              <div className="text-xs text-muted-foreground">Email description (editable)</div>
              <Textarea
                value={emailDescription}
                onChange={(e) => setEmailDescription(e.target.value)}
                rows={4}
                disabled={isSendingToKaiser}
              />
            </div>
            <div className="rounded-md border bg-muted/30 p-3">
              <div className="text-xs text-muted-foreground">Resolved subject</div>
              <div className="font-medium">{subjectLine}</div>
              <div className="mt-3 text-xs text-muted-foreground">Email preview</div>
              <div className="mt-1 whitespace-pre-wrap text-sm">{previewMessage}</div>
            </div>
          </div>
          <DialogFooter className="shrink-0 border-t bg-background pt-3">
            <Button variant="outline" onClick={() => setEmailPreviewOpen(false)} disabled={isSendingToKaiser}>
              Cancel
            </Button>
            <Button
              onClick={() => void handleSendToKaiserIntake()}
              disabled={
                isSendingToKaiser ||
                !isPdfConfirmedForSend ||
                !submitterEmail ||
                !submitterEmail.includes('@') ||
                (overrideResubmit && !overrideReason.trim()) ||
                (Boolean(alreadySubmittedAtIso || duplicateSubmissionMessage) && !overrideResubmit) ||
                Boolean(regionAddressValidationError) ||
                (Boolean(applicationId) && noticeContactsStatus === 'loading')
              }
            >
              {isSendingToKaiser ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : null}
              {overrideResubmit ? 'Resend to Kaiser Intake (Override)' : 'Send to Kaiser Intake'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <PrintableFormLayout
      title="Kaiser Authorization Request Template"
      subtitle="Initial or Renewal Authorization Referral (Pre-Populated)"
      formType="generic"
      applicationData={{ id: applicationId }}
      showPrintButton={showPrintButton}
      hideDocumentChrome
      disableMonochrome
      controlsPlacement="bottom"
      extraControlsBelow={
        <div className="space-y-3">
          <div className="rounded-md border border-blue-200 bg-blue-50 p-3 text-xs text-blue-900 space-y-2">
            <div className="font-semibold">Kaiser Intake Routing</div>
            <div className="grid gap-2 md:grid-cols-2 md:items-end">
              <label className="space-y-1">
                <span className="text-[11px] font-medium text-blue-900">Kaiser intake region</span>
                <select
                  value={selectedKaiserRegion}
                  onChange={(event) => setSelectedKaiserRegion(event.target.value as KaiserRegion)}
                  className="w-full rounded-md border border-blue-200 bg-white px-2 py-1 text-sm text-slate-900"
                >
                  <option value="Kaiser North">Kaiser Northern California ({KAISER_NORTH_INTAKE_EMAIL})</option>
                  <option value="Kaiser South">Kaiser Southern California ({KAISER_SOUTH_INTAKE_EMAIL})</option>
                </select>
              </label>
              <div className="space-y-1">
                <div>
                  <span className="font-medium">To:</span> {toRecipients.join(', ')}
                </div>
                <div>
                  <span className="font-medium">Provider portal:</span>{' '}
                  <a
                    href={kaiserProviderPortal.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold underline"
                  >
                    {kaiserProviderPortal.label}
                  </a>
                </div>
                <div>
                  <span className="font-medium">CC:</span> {ccRecipients.join(', ') || 'None'}
                </div>
                <div>
                  <span className="font-medium">Detected region:</span>{' '}
                  <span className="font-semibold">
                    {resolvedAddressRegion || 'Unable to detect automatically'}
                  </span>
                  {!addressDerivedRegion && resolvedAddressRegion ? (
                    <span className="ml-1 text-[11px] text-blue-800/80">(from member county)</span>
                  ) : null}
                </div>
                <div>
                  <span className="font-medium">Address check:</span>{' '}
                  {regionAddressValidationError ? (
                    <span className="text-red-700">{regionAddressValidationError}</span>
                  ) : (
                    <span className="text-emerald-700">Ready</span>
                  )}
                </div>
              </div>
            </div>
            {needsRegionOverride ? (
              <label className="flex items-start gap-2 rounded border border-amber-200 bg-amber-50 p-2 text-amber-950">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4"
                  checked={addressRegionManuallyVerified}
                  onChange={(event) => {
                    setAddressRegionManuallyVerified(event.target.checked);
                    if (!event.target.checked) setKaiserRoutingConfirmed(false);
                  }}
                />
                <span>
                  {regionMismatch
                    ? `Override: route to ${
                        selectedKaiserRegion === 'Kaiser North'
                          ? 'Kaiser Northern California'
                          : 'Kaiser Southern California'
                      } even though detection says ${resolvedAddressRegion}.`
                    : `I verified this member mailing address belongs to the selected Kaiser region (${
                        selectedKaiserRegion === 'Kaiser North' ? 'North' : 'South'
                      }).`}
                </span>
              </label>
            ) : null}
            <label
              className={`mt-1 flex items-start gap-2 rounded border p-2 ${
                regionAddressValidationError
                  ? 'border-amber-200 bg-amber-50 text-amber-950'
                  : 'border-blue-200 bg-white text-blue-950'
              }`}
            >
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4"
                checked={kaiserRoutingConfirmed}
                onChange={(event) => setKaiserRoutingConfirmed(event.target.checked)}
                disabled={Boolean(regionAddressValidationError)}
              />
              <span>
                I confirm this member should be routed to{' '}
                <span className="font-semibold">
                  {selectedKaiserRegion === 'Kaiser North'
                    ? 'Kaiser Northern California'
                    : 'Kaiser Southern California'}
                </span>{' '}
                ({kaiserIntakeEmail}) before continuing to Step 2.
              </span>
            </label>
          </div>
          <div className="rounded-md border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                Draft autosaves while you type.
                {autosaveStatus === 'saving'
                  ? ' Saving...'
                  : autosaveStatus === 'error'
                    ? ' Autosave failed. Changes remain in this browser; retrying automatically.'
                    : lastAutosavedAtLabel
                      ? ` Last saved ${lastAutosavedAtLabel}.`
                      : ''}
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!isDraftHydrated || autosaveStatus === 'saving'}
                onClick={() => void saveDraftNow()}
              >
                Save Draft Now
              </Button>
            </div>
          </div>
          <div className="rounded-md border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900">
            <div className="font-medium">Step 2: View PDF</div>
            <div className="mt-1 text-xs">Open the PDF preview, review it, then close it and continue.</div>
            <div className="mt-1 text-xs">
              Selected for 2.2: <span className="font-semibold">{currentLivingLocationLabel}</span>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  void (async () => {
                    if (!isKaiserRoutingReady) {
                      await appAlert(
                        regionAddressValidationError ||
                          'Confirm Kaiser North or South intake routing above before opening the PDF preview.'
                      );
                      return;
                    }
                    const canProceed = await ensureDraftSavedBeforeAction('opening PDF preview');
                    if (!canProceed) return;
                    await onOpenPdfPreview?.();
                  })();
                }}
                disabled={!isStep2PdfEnabled || isGeneratingPdfPreview || !onOpenPdfPreview}
              >
                {isGeneratingPdfPreview ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                View PDF
              </Button>
              <span className={`text-xs ${isStep2PdfEnabled ? 'text-emerald-700' : 'text-amber-800'}`}>
                {step2ActivationHint}
              </span>
            </div>
            {!isStep2PdfEnabled && step2MissingRequirements.length > 0 ? (
              <div className="mt-2 rounded border border-amber-300 bg-amber-50/90 px-2.5 py-2 text-xs text-amber-950">
                <div className="font-semibold">Complete these to activate View PDF:</div>
                <ul className="mt-1 list-disc space-y-0.5 pl-4">
                  {step2MissingRequirements.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>

          <div className="rounded-md border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900">
            <div className="font-medium">Step 3: Confirm PDF View is Correct</div>
            {requiresKaiserReferralSendFlow ? (
              <>
                <div className="mt-1 text-xs">Check this after reviewing the external PDF preview from Step 2.</div>
                <label className="mt-2 flex items-center gap-2 rounded border border-blue-200 bg-white p-2 text-xs text-blue-900">
                  <input
                    type="checkbox"
                    className="h-4 w-4"
                    checked={isStep3Confirmed}
                    onChange={(event) => setIsStep3Confirmed(event.target.checked)}
                    disabled={!hasReviewedPdfPreview || isSendingToKaiser}
                  />
                  Confirm PDF view is correct
                </label>
              </>
            ) : (
              <div className="mt-1 text-xs">
                Not required. Authorization already exists at intake for this member.
              </div>
            )}
          </div>

          <div className="rounded-md border border-indigo-200 bg-indigo-50 p-3 text-sm text-indigo-900">
            <div className="font-medium">Step 4: Go to Send to Kaiser Pre-Email Template</div>
            {requiresKaiserReferralSendFlow ? (
              <>
                {alreadySubmittedAtIso || duplicateSubmissionMessage ? (
                  <div className="mt-2 rounded-md border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900">
                    This referral was already submitted
                    {alreadySubmittedAtIso ? ` on ${alreadySubmittedAtIso}` : ''}. Another send needs override and a reason.
                    <div className="mt-2">
                      <Button
                        type="button"
                        variant={overrideResubmit ? 'default' : 'outline'}
                        size="sm"
                        onClick={() => setOverrideResubmit((prev) => !prev)}
                        disabled={isSendingToKaiser}
                      >
                        {overrideResubmit ? 'Override enabled' : 'Enable override resend'}
                      </Button>
                    </div>
                    {overrideResubmit ? (
                      <div className="mt-2">
                        <div className="text-xs text-muted-foreground">Override reason (required)</div>
                        <Textarea
                          value={overrideReason}
                          onChange={(e) => setOverrideReason(e.target.value)}
                          rows={2}
                          disabled={isSendingToKaiser}
                          placeholder="Reason for resubmitting this referral"
                        />
                      </div>
                    ) : null}
                  </div>
                ) : null}
                <div className="mt-1 text-xs">This activates only after all prior steps are complete.</div>
                <div className="mt-2">
                  <Button
                    type="button"
                    onClick={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      handleOpenEmailPreview();
                    }}
                    variant="outline"
                    className="w-full sm:w-auto"
                    disabled={isSendingToKaiser}
                  >
                    {isSendingToKaiser ? (
                      <>
                        <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                        Sending to Kaiser Intake...
                      </>
                    ) : canOpenEmailTemplate ? (
                      <>
                        <Send className="h-4 w-4 mr-2" />
                        Step 4: Go to Send to Kaiser Pre-Email Template
                      </>
                    ) : (
                      <>
                        <Send className="h-4 w-4 mr-2" />
                        Complete All Steps First
                      </>
                    )}
                  </Button>
                </div>
                {emailPreviewOpen ? (
                  <div className="mt-3 rounded-md border border-indigo-200 bg-white p-3 text-sm text-slate-900">
                    <div className="font-medium">Kaiser Pre-Email Send Template</div>
                    <div className="mt-1 text-xs text-muted-foreground">
                      Confirm To (Kaiser intake) and CC (you + jason), then send to Kaiser Intake. Checked contacts are emailed when this authorization request is sent.
                    </div>
                    <div className="mt-3">
                      <FamilyNoticeChoices
                        applicationId={String(applicationId || '')}
                        status={noticeContactsStatus}
                        contacts={noticeContacts}
                        notifyReferrer={notifyReferrer}
                        notifyPrimaryContact={notifyPrimaryContact}
                        disabled={isSendingToKaiser}
                        onNotifyReferrerChange={setNotifyReferrer}
                        onNotifyPrimaryContactChange={setNotifyPrimaryContact}
                      />
                    </div>
                    {duplicateSubmissionMessage ? (
                      <div className="mt-3 rounded-md border border-amber-200 bg-amber-50 p-3 text-amber-900">
                        <div className="font-semibold">Referral already submitted</div>
                        <div className="mt-1 text-xs">{duplicateSubmissionMessage}</div>
                        <div className="mt-2 flex items-center gap-2">
                          <Button
                            type="button"
                            variant={overrideResubmit ? 'default' : 'outline'}
                            size="sm"
                            onClick={() => setOverrideResubmit((prev) => !prev)}
                            disabled={isSendingToKaiser}
                          >
                            {overrideResubmit ? 'Override enabled' : 'Enable override resend'}
                          </Button>
                        </div>
                        {overrideResubmit ? (
                          <div className="mt-2">
                            <div className="text-xs text-muted-foreground">Override reason (required)</div>
                            <Textarea
                              value={overrideReason}
                              onChange={(e) => setOverrideReason(e.target.value)}
                              rows={2}
                              disabled={isSendingToKaiser}
                              placeholder="Reason for resubmitting this referral"
                            />
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                      <div>
                        <div className="text-xs text-muted-foreground">To (Kaiser intake + ILS)</div>
                        <div>{toRecipients.join(', ')}</div>
                      </div>
                      <div>
                        <div className="text-xs text-muted-foreground">CC (includes the staff member who sends)</div>
                        <div>{ccRecipients.join(', ') || '—'}</div>
                      </div>
                    </div>
                    <div className="mt-3">
                      <div className="text-xs text-muted-foreground">Email description (editable)</div>
                      <Textarea
                        value={emailDescription}
                        onChange={(e) => setEmailDescription(e.target.value)}
                        rows={4}
                        disabled={isSendingToKaiser}
                      />
                    </div>
                    <div className="mt-3 rounded-md border bg-muted/30 p-3">
                      <div className="text-xs text-muted-foreground">Resolved subject</div>
                      <div className="font-medium">{subjectLine}</div>
                      <div className="mt-3 text-xs text-muted-foreground">Email preview</div>
                      <div className="mt-1 whitespace-pre-wrap text-sm">{previewMessage}</div>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button type="button" variant="outline" onClick={() => setEmailPreviewOpen(false)} disabled={isSendingToKaiser}>
                        Cancel
                      </Button>
                      <Button
                        type="button"
                        onClick={() => void handleSendToKaiserIntake()}
                        disabled={
                          isSendingToKaiser ||
                          !isPdfConfirmedForSend ||
                          !submitterEmail ||
                          !submitterEmail.includes('@') ||
                          (overrideResubmit && !overrideReason.trim()) ||
                          (Boolean(alreadySubmittedAtIso || duplicateSubmissionMessage) && !overrideResubmit) ||
                          (Boolean(applicationId) && noticeContactsStatus === 'loading')
                        }
                      >
                        {isSendingToKaiser ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : null}
                        {overrideResubmit ? 'Resend to Kaiser Intake (Override)' : 'Send to Kaiser Intake'}
                      </Button>
                    </div>
                  </div>
                ) : null}
              </>
            ) : (
              <div className="mt-1 text-xs">
                Not required. Authorization already exists at intake for this member.
              </div>
            )}
          </div>

          <div className="rounded-md border border-green-200 bg-green-50 p-3 text-sm text-green-900">
            <div className="font-medium">Step 5: Sent Acknowledgment</div>
            {requiresKaiserReferralSendFlow ? (
              step5AcknowledgedAtLabel ? (
                <div className="mt-1 text-xs">
                  Kaiser referral acknowledged as sent at <span className="font-semibold">{step5AcknowledgedAtLabel}</span>.
                </div>
              ) : (
                <div className="mt-1 text-xs">Pending. This step is completed automatically after successful send.</div>
              )
            ) : (
              <div className="mt-1 text-xs">
                Not required for this member because Kaiser authorization was already received at intake.
              </div>
            )}
          </div>

          <div className="rounded-md border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900">
            <div className="font-medium">Step 6: Download Complete Document</div>
            <div className="mt-1 text-xs">
              Download the full Kaiser authorization request PDF after reviewing and sending.
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  void (async () => {
                    const canProceed = await ensureDraftSavedBeforeAction('downloading complete document');
                    if (!canProceed) return;
                    await onDownloadPdfPreview?.();
                  })();
                }}
                disabled={!isPdfPreviewStepEnabled || isGeneratingPdfPreview || !onDownloadPdfPreview}
              >
                {isGeneratingPdfPreview ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Download className="mr-2 h-4 w-4" />
                )}
                Download Complete Document
              </Button>
              <span className={`text-xs ${isPdfPreviewStepEnabled ? 'text-emerald-700' : 'text-amber-700'}`}>
                {isPdfPreviewStepEnabled
                  ? 'Ready: downloads the complete referral PDF.'
                  : 'Activates after required selections above are completed.'}
              </span>
            </div>
          </div>
        </div>
      }
      extraControls={null}
    >
      <div ref={packetRef} className="kaiser-referral-packet space-y-0 font-['Arial'] text-[11px] leading-[1.35] print:text-[10.5px] print:leading-[1.3]">
        <PageShell pageNumber={1}>
          <div className="mb-2 flex items-center gap-2">
            <KaiserLogo />
          </div>
          <div className="bg-[#0b7db4] px-3 py-2 text-white">
            <div className="text-[20px] font-bold leading-none">Community Supports Member Referral Form</div>
            <div className="mt-1 text-[13px] font-bold leading-none">Keeping Members at Home and Chronic Conditions</div>
          </div>
          <div className="mt-3 space-y-2 text-[13px] leading-[1.2]">
            <p className="text-[13px] font-bold leading-none">General referral Information</p>
            <p>
              Kaiser Permanente ONLY accepts referrals for Medi-Cal Members whose coverage is assigned to Kaiser Permanente.
            </p>
            <p>
              Kaiser Permanente employs a &quot;No Wrong Door&quot; approach for Enhanced Care Management (ECM), Complex Case Management (CCM),
              Community Health Worker (CHW), and Community Supports (CS) referrals. Referrals should be submitted to the Member&apos;s
              Managed Care Plan (MCP) and will be accepted from all points of care within the continuum.
            </p>
            <p className="text-[13px] font-bold leading-none underline">What are Community Support services?</p>
            <p>
              CS services improve the health and well-being of MCP Members by addressing Members&apos; health-related social needs and
              helping them live healthier lives and avoid higher, costlier levels of care. They are non-medical services provided as
              cost-effective alternatives to traditional medical services and settings.
            </p>
            <p>
              Time-limited coverage of housing-related CS services are intended to help Members experiencing or at risk of homelessness
              address their health-related social needs, support their transition to housing stability, and realize significant
              improvements in health.
            </p>
            <p className="text-[13px] font-bold leading-none underline">Which Community Support services are included in this referral form?</p>
            <ul className="list-disc space-y-0.5 pl-6">
              <li>Respite Services (Caregiver Respite)</li>
              <li>Assisted Living Facility Transitions</li>
              <li>Community or Home Transition Services</li>
              <li>Personal Care and Homemaker Services</li>
              <li>Environmental Accessibility Adaptations (Home Modifications)</li>
              <li>Medically Tailored Meals/Medically-Supportive Food</li>
              <li>Asthma Remediation</li>
            </ul>
            <p className="text-[13px] font-bold leading-none">Instructions</p>
            <p>
              Complete all required fields to the best of your ability and submit this form via secure email to the appropriate region.
              Incomplete or outdated forms may cause processing delays.
            </p>
            <div className="mt-1 border border-black">
              <div className="grid grid-cols-[170px_1fr_1fr] text-[12px] leading-4">
                <div className="bg-[#0d2b78] text-white font-bold px-2 py-0.5 border-r border-black">&nbsp;</div>
                <div className="bg-[#0d2b78] text-white font-bold px-2 py-0.5 border-r border-black">Northern California</div>
                <div className="bg-[#0d2b78] text-white font-bold px-2 py-0.5">Southern California</div>
                <div className="bg-[#0d2b78] text-white font-bold px-2 py-0.5 border-r border-t border-black">Email Referrals</div>
                <div className="px-2 py-0.5 border-r border-t border-black text-[#0b58aa] underline">regmcdurns-kpnc@kp.org</div>
                <div className="px-2 py-0.5 border-t border-black text-[#0b58aa] underline">RegCareCoordCaseMgmt@kp.org</div>
                <div className="bg-[#0d2b78] text-white font-bold px-2 py-0.5 border-r border-t border-black">Provider Portal</div>
                <a href={KAISER_NORTH_PROVIDER_PORTAL_URL} target="_blank" rel="noopener noreferrer" className="px-2 py-0.5 border-r border-t border-black text-[#0b58aa] underline">NCAL - Provider Portal</a>
                <a href={KAISER_SOUTH_PROVIDER_PORTAL_URL} target="_blank" rel="noopener noreferrer" className="px-2 py-0.5 border-t border-black text-[#0b58aa] underline">SCal Provider Portal</a>
              </div>
            </div>
          </div>
        </PageShell>

        <PageShell pageNumber={2}>
          <div className="mb-1 flex items-center gap-2">
            <KaiserLogo />
          </div>
          <div className="text-[20px] font-bold leading-none">SECTION A</div>
          <div className="mt-1 h-[6px] w-full bg-black" />
          <div className="mt-2 text-[12px]">Fields marked with an asterisk (*) are mandatory</div>

          <div className="mt-2 border-2 border-black bg-[#d9e8f7] p-2 text-[13px] leading-5">
            <div className="font-semibold">Is the person being referred a Kaiser Permanente (KP) Medi-Cal Member?*</div>
            <div><Checkbox checked /> Yes, this is a Kaiser Permanente Medi-Cal Member</div>
            <div><Checkbox checked={false} /> No, STOP, do NOT proceed. Please send referral to their assigned Medi-Cal Managed Care Plan</div>
          </div>

          <div className="mt-2 text-[18px] font-bold leading-none">Referral Source Information</div>
          <div className="mt-1 border-2 border-black text-[13px]">
            <div className="grid grid-cols-2 border-b border-black">
              <div className="border-r border-black p-1.5">
                <div className="font-semibold">Date of Referral*</div>
                <div className="mt-1 min-h-[22px]">
                  <input
                    value={formValues.referralDate}
                    onChange={(event) => setFormValues((prev) => ({ ...prev, referralDate: event.target.value }))}
                    onBlur={(event) =>
                      setFormValues((prev) => ({ ...prev, referralDate: toMmDdYyyy(event.target.value) }))
                    }
                    className="w-full border border-transparent bg-transparent px-1 focus:border-black focus:outline-none"
                  />
                </div>
              </div>
              <div className="p-1.5">
                <div className="font-semibold">Referrer Name*</div>
                <div className="mt-1 min-h-[22px]">
                  <input
                    value={DEFAULT_REFERRER_NAME}
                    readOnly
                    title="Kaiser referral forms always use Jason Bloome"
                    className="w-full border border-transparent bg-transparent px-1 text-slate-800 focus:outline-none"
                  />
                </div>
              </div>
            </div>
            <div className="border-b border-black p-1.5">
              <div className="font-semibold">Referring Organization Name*</div>
              <div className="mt-1 min-h-[22px]">
                <input
                  value={formValues.referrerOrganization}
                  onChange={(event) => setFormValues((prev) => ({ ...prev, referrerOrganization: event.target.value }))}
                  className="w-full border border-transparent bg-transparent px-1 focus:border-black focus:outline-none"
                />
              </div>
            </div>
            <div className="border-b border-black p-1.5">
              <div className="font-semibold">Referring Organization National Provider Identifier (NPI)*</div>
              <div className="mt-1 min-h-[22px]">
                <input
                  value={formValues.referrerNpi}
                  onChange={(event) => setFormValues((prev) => ({ ...prev, referrerNpi: event.target.value }))}
                  className="w-full border border-transparent bg-transparent px-1 focus:border-black focus:outline-none"
                />
              </div>
            </div>
            <div className="border-b border-black p-1.5">
              <div className="font-semibold">Referrer/Referring Organization Address* (Street, City, State, Zip Code)</div>
              <div className="mt-1 min-h-[22px]">
                <input
                  value={formValues.referrerAddress}
                  onChange={(event) => setFormValues((prev) => ({ ...prev, referrerAddress: event.target.value }))}
                  className="w-full border border-transparent bg-transparent px-1 focus:border-black focus:outline-none"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 border-b border-black">
              <div className="border-r border-black p-1.5">
                <div className="font-semibold">Referrer Email*</div>
                <div className="mt-1 min-h-[22px]">
                  <input
                    value={DEFAULT_REFERRER_EMAIL}
                    readOnly
                    title="Kaiser referral forms always use jason@carehomefinders.com"
                    className="w-full border border-transparent bg-transparent px-1 text-slate-800 focus:outline-none"
                  />
                </div>
              </div>
              <div className="p-1.5">
                <div className="font-semibold">Referrer Phone Number*</div>
                <div className="mt-1 min-h-[22px]">
                  <input
                    value={formValues.referrerPhone}
                    onChange={(event) => setFormValues((prev) => ({ ...prev, referrerPhone: event.target.value }))}
                    className="w-full border border-transparent bg-transparent px-1 focus:border-black focus:outline-none"
                  />
                </div>
              </div>
            </div>
            <div className="border-b border-black p-1.5">
              <div className="font-semibold">Referrer Relationship to Member? Select the ONE that applies*:</div>
              <div className="mt-1 flex flex-wrap gap-x-6 gap-y-1">
                <span><Checkbox checked={referrerRelationship.includes('medical')} /> Medical provider</span>
                <span><Checkbox checked={referrerRelationship.includes('social')} /> Social services provider</span>
                <span><Checkbox checked={referrerRelationship.includes('family') || referrerRelationship.includes('member')} /> Member/family</span>
              </div>
              <div className="mt-1 flex items-center gap-2">
                <span><Checkbox checked={!referrerRelationship || referrerRelationship.includes('community') || referrerRelationship.includes('other')} /> Other please specify:</span>
                <span className="inline-block min-w-[360px] border border-black px-1">
                  <EditableBox initialValue="Community Support (CalAim)" />
                </span>
              </div>
            </div>
            <div className="p-1.5">
              <div className="font-semibold">External referral by? Select the ONE that applies*:</div>
              <div className="mt-1 space-y-0.5">
                <div><Checkbox checked={false} /> Network Lead Entity (NLE)</div>
                <div><Checkbox checked={false} /> ECM, CHW or CS vendor - select the one you are affiliated with:</div>
                <div className="ml-4 flex flex-wrap gap-x-5 gap-y-0.5">
                  <span><Checkbox checked={false} /> Full Circle Health</span>
                  <span><Checkbox checked={false} /> Independent Living Systems</span>
                  <span><Checkbox checked={false} /> Mom&apos;s Meals</span>
                  <span><Checkbox checked={false} /> Partners in Care</span>
                </div>
                <div><Checkbox checked={false} /> Managed Care Plan (MCP)</div>
                <div><Checkbox checked={false} /> Other health care provider</div>
                <div><Checkbox checked={false} /> Mental health care provider</div>
                <div><Checkbox checked={false} /> Hospital or Emergency Room care team</div>
                <div><Checkbox checked={false} /> County or other government organization</div>
                <div><Checkbox checked={false} /> Schools/Local Education Agencies (LEAs)</div>
                <div><Checkbox checked={false} /> Other community-based provider</div>
                <div><Checkbox checked={false} /> Legal aid organizations</div>
                <div><Checkbox checked={false} /> Justice involved organizations</div>
                <div className="mt-1 flex items-center gap-2">
                  <span><Checkbox checked /> Other, please specify:</span>
                  <span className="inline-block min-w-[340px] border border-black px-1">
                    <EditableBox initialValue="Community Support (CalAim)" />
                  </span>
                </div>
              </div>
            </div>
          </div>
        </PageShell>

        <PageShell pageNumber={3}>
          <div className="mb-1 flex items-center gap-2">
            <KaiserLogo />
          </div>
          <div className="text-[20px] font-bold leading-none">SECTION A</div>
          <div className="mt-1 h-[6px] w-full bg-black" />
          <div className="mt-2 text-[12px]">Fields marked with an asterisk (*) are mandatory</div>

          <div className="mt-2 text-[18px] font-bold leading-none">Member Details</div>
          <div className="mt-1 border-2 border-black text-[13px]">
            <div className="border-b border-black p-1.5">
              <div className="font-semibold">Member Name (First Name, Middle Initial, Last Name)*</div>
              <div className="mt-1 min-h-[28px] border border-black px-1">
                <input
                  value={formValues.memberName}
                  onChange={(event) => setFormValues((prev) => ({ ...prev, memberName: event.target.value }))}
                  className="h-[24px] w-full border border-transparent bg-transparent focus:border-black focus:outline-none"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 border-b border-black">
              <div className="border-r border-black p-1.5">
                <div className="font-semibold">Member Date of Birth*</div>
                <div className="mt-1 min-h-[28px] border border-black px-1">
                  <input
                    value={formValues.memberDob}
                    onChange={(event) => setFormValues((prev) => ({ ...prev, memberDob: event.target.value }))}
                    onBlur={(event) =>
                      setFormValues((prev) => ({ ...prev, memberDob: toMmDdYyyy(event.target.value) }))
                    }
                    className="h-[24px] w-full border border-transparent bg-transparent focus:border-black focus:outline-none"
                  />
                </div>
              </div>
              <div className="p-1.5">
                <div className="font-semibold">Member Phone Number*</div>
                <div className="mt-1 min-h-[28px] border border-black px-1">
                  <input
                    value={formValues.memberPhone}
                    onChange={(event) =>
                      setFormValues((prev) => ({
                        ...prev,
                        memberPhone: formatPhoneDashed(event.target.value),
                      }))
                    }
                    onBlur={(event) =>
                      setFormValues((prev) => ({
                        ...prev,
                        memberPhone: formatPhoneDashed(event.target.value),
                      }))
                    }
                    required
                    className="h-[24px] w-full border border-transparent bg-transparent focus:border-black focus:outline-none"
                  />
                </div>
              </div>
            </div>
            <div className="border-b border-black p-1.5">
              <div className="font-semibold">Member Mailing Address* (Street, City, State, Zip Code)</div>
              <div className="mt-1 min-h-[28px] border border-black px-1">
                <input
                  value={formValues.memberAddress}
                  onChange={(event) => setFormValues((prev) => ({ ...prev, memberAddress: event.target.value }))}
                  className="h-[24px] w-full border border-transparent bg-transparent focus:border-black focus:outline-none"
                />
              </div>
            </div>
            <div className="border-b border-black p-1.5">
              <div className="font-semibold">Member&apos;s Kaiser Permanente MRN* (or Medi-Cal CIN if MRN is unknown)</div>
              <div className="mt-1 min-h-[28px] border border-black px-1">
                <input
                  value={formValues.memberMrn}
                  onChange={(event) => setFormValues((prev) => ({ ...prev, memberMrn: event.target.value }))}
                  className="h-[24px] w-full border border-transparent bg-transparent focus:border-black focus:outline-none"
                />
              </div>
            </div>
            <div className="border-b border-black p-1.5">
              <div className="font-semibold">Caregiver/Support Person Name</div>
              <div className="mt-1 min-h-[28px] border border-black px-1">
                <input
                  value={formValues.caregiverName}
                  readOnly={caregiverReadOnly}
                  title={caregiverReadOnly ? 'Set by confirming Best Contact in Step 1' : undefined}
                  onChange={(event) => setFormValues((prev) => ({ ...prev, caregiverName: event.target.value }))}
                  className="h-[24px] w-full border border-transparent bg-transparent focus:border-black focus:outline-none"
                />
              </div>
            </div>
            <div className="p-1.5">
              <div className="font-semibold">Caregiver/Support Person Contact (Email / Phone / Relationship)</div>
              <div className="mt-1 min-h-[28px] border border-black px-1">
                <input
                  value={formValues.caregiverContact}
                  readOnly={caregiverReadOnly}
                  title={caregiverReadOnly ? 'Set by confirming Best Contact in Step 1' : undefined}
                  onChange={(event) => setFormValues((prev) => ({ ...prev, caregiverContact: event.target.value }))}
                  className="h-[24px] w-full border border-transparent bg-transparent focus:border-black focus:outline-none"
                />
              </div>
            </div>
          </div>

          <div className="mt-2 text-[18px] font-bold leading-none">Current Service Usage</div>
          <div className="mt-1 border-2 border-black p-1.5 text-[13px]">
            <div className="font-semibold">1.) Is the Member currently receiving any of the following services? Select ALL that apply:</div>
            <div className="mt-1"><InteractiveCheckbox checked={serviceUsage.ecm} onToggle={() => setServiceUsage((prev) => ({ ...prev, ecm: !prev.ecm }))} className="mr-1" />A.) ECM - If selected, please include the following information:</div>
            <div className="ml-8 mt-0.5 flex items-center gap-2">
              <span className="font-semibold">Provider Name:</span>
              <span className="inline-block min-w-[340px] border border-black px-1">
                <input
                  value={formValues.ecmProviderName}
                  onChange={(event) => setFormValues((prev) => ({ ...prev, ecmProviderName: event.target.value }))}
                  className="h-[22px] w-full border-0 bg-transparent px-1 focus:outline-none"
                />
              </span>
            </div>
            <div className="ml-8 mt-0.5 flex items-center gap-2">
              <span className="font-semibold">Email or Phone Number:</span>
              <span className="inline-block min-w-[305px] border border-black px-1">
                <input
                  value={formValues.ecmProviderContact}
                  onChange={(event) => setFormValues((prev) => ({ ...prev, ecmProviderContact: event.target.value }))}
                  className="h-[22px] w-full border-0 bg-transparent px-1 focus:outline-none"
                />
              </span>
            </div>
            <div className="mt-1"><InteractiveCheckbox checked={serviceUsage.ccm} onToggle={() => setServiceUsage((prev) => ({ ...prev, ccm: !prev.ccm }))} className="mr-1" />B.) CCM</div>
            <div><InteractiveCheckbox checked={serviceUsage.chw} onToggle={() => setServiceUsage((prev) => ({ ...prev, chw: !prev.chw }))} className="mr-1" />C.) CHW</div>
            <div><InteractiveCheckbox checked={serviceUsage.cs} onToggle={() => setServiceUsage((prev) => ({ ...prev, cs: !prev.cs }))} className="mr-1" />D.) CS Services</div>
            <div className="mt-0.5 grid grid-cols-2 gap-x-2">
              <div className="space-y-0.5">
                <div><InteractiveCheckbox checked={serviceUsage.respite} onToggle={() => setServiceUsage((prev) => ({ ...prev, respite: !prev.respite }))} className="mr-1" />Respite Services (Caregiver Respite)</div>
                <div><InteractiveCheckbox checked={serviceUsage.alfTransitions} onToggle={() => {}} className="mr-1" />Assisted Living Facility Transitions</div>
                <div><InteractiveCheckbox checked={serviceUsage.homeTransition} onToggle={() => setServiceUsage((prev) => ({ ...prev, homeTransition: !prev.homeTransition }))} className="mr-1" />Community or Home Transition Services</div>
                <div><InteractiveCheckbox checked={serviceUsage.personalCare} onToggle={() => setServiceUsage((prev) => ({ ...prev, personalCare: !prev.personalCare }))} className="mr-1" />Personal Care and Homemaker Services</div>
                <div><InteractiveCheckbox checked={serviceUsage.envAdaptations} onToggle={() => setServiceUsage((prev) => ({ ...prev, envAdaptations: !prev.envAdaptations }))} className="mr-1" />Environmental Accessibility Adaptations (Home Modifications)</div>
                <div><InteractiveCheckbox checked={serviceUsage.meals} onToggle={() => setServiceUsage((prev) => ({ ...prev, meals: !prev.meals }))} className="mr-1" />Medically Tailored Meals/Medically-Supportive Food</div>
                <div><InteractiveCheckbox checked={serviceUsage.sobering} onToggle={() => setServiceUsage((prev) => ({ ...prev, sobering: !prev.sobering }))} className="mr-1" />Sobering Centers</div>
              </div>
              <div className="space-y-0.5">
                <div><InteractiveCheckbox checked={serviceUsage.asthma} onToggle={() => setServiceUsage((prev) => ({ ...prev, asthma: !prev.asthma }))} className="mr-1" />Asthma Remediation</div>
                <div><InteractiveCheckbox checked={serviceUsage.housingNavigation} onToggle={() => setServiceUsage((prev) => ({ ...prev, housingNavigation: !prev.housingNavigation }))} className="mr-1" />Housing Transition Navigation Services</div>
                <div><InteractiveCheckbox checked={serviceUsage.housingDeposits} onToggle={() => setServiceUsage((prev) => ({ ...prev, housingDeposits: !prev.housingDeposits }))} className="mr-1" />Housing Deposits</div>
                <div><InteractiveCheckbox checked={serviceUsage.housingTenancy} onToggle={() => setServiceUsage((prev) => ({ ...prev, housingTenancy: !prev.housingTenancy }))} className="mr-1" />Housing Tenancy and Sustaining Services</div>
                <div><InteractiveCheckbox checked={serviceUsage.dayHabilitation} onToggle={() => setServiceUsage((prev) => ({ ...prev, dayHabilitation: !prev.dayHabilitation }))} className="mr-1" />Day Habilitation Programs</div>
                <div><InteractiveCheckbox checked={serviceUsage.recuperativeCare} onToggle={() => setServiceUsage((prev) => ({ ...prev, recuperativeCare: !prev.recuperativeCare }))} className="mr-1" />Recuperative Care (Medical Respite)</div>
                <div><InteractiveCheckbox checked={serviceUsage.shortTermHousing} onToggle={() => setServiceUsage((prev) => ({ ...prev, shortTermHousing: !prev.shortTermHousing }))} className="mr-1" />Short-Term Post-Hospitalization Housing</div>
              </div>
            </div>
          </div>

          <div className="mt-2 text-[18px] font-bold leading-none">Attestation*</div>
          <div className="mt-1 border-2 border-black bg-[#d9e8f7] p-1.5 text-[13px] leading-5">
            <div><Checkbox checked /> By checking this box, you confirm that all information provided on this form is accurate and has been verified.</div>
            <div>You also confirm that the Member has consented to participating in the program(s) they are being referred to</div>
            <div>AND that you can provide supporting documentation if requested.</div>
          </div>
        </PageShell>

        <PageShell pageNumber={4}>
          <div className="mb-1 flex items-center gap-2">
            <KaiserLogo />
          </div>
          <div className="text-[20px] font-bold leading-none">SECTION B: COMMUNITY SUPPORT SERVICES</div>
          <div className="mt-1 h-[6px] w-full bg-black" />
          <div className="mt-2 text-[18px] font-bold leading-none"><Checkbox checked={false} /> 1. Respite Services (Caregiver Respite)</div>
          <div className="mt-1 border-y border-black p-1.5 text-[13px]">
            <div className="text-[16px] font-bold leading-none">Important Information - Please Read</div>
            <div><span className="font-semibold">Description:</span> Provides short-term relief for caregivers of Members who are at home or in an approved facility.</div>
            <div className="mt-1 font-semibold">Key Information:</div>
            <ul className="ml-6 list-disc">
              <li>Service limit is up to 336 hours per calendar year, unless an exception is made.</li>
              <li>Hours beyond the 336-hour calendar year limit may be approved when caregiver support changes.</li>
            </ul>
          </div>
          <div className="mt-2 text-[13px]">
            <div className="font-bold">1.1) THE MEMBER MUST MEET ONE OF THE FOLLOWING CRITERIA.</div>
            <div className="ml-4">-&gt; Select the <span className="underline">one</span> that applies:</div>
            <div className="mt-1">
              <InteractiveCheckbox
                checked={formValues.respite11Choice === 'A'}
                onToggle={() =>
                  setFormValues((prev) => ({
                    ...prev,
                    respite11Choice: prev.respite11Choice === 'A' ? '' : 'A',
                  }))
                }
                className="mr-1"
              />
              A) Lives in the community and is compromised with ADLs and dependent on caregiver support to avoid institutional placement;
            </div>
            <div className="mt-1 text-center font-bold">OR</div>
            <div>
              <InteractiveCheckbox
                checked={formValues.respite11Choice === 'B'}
                onToggle={() =>
                  setFormValues((prev) => ({
                    ...prev,
                    respite11Choice: prev.respite11Choice === 'B' ? '' : 'B',
                  }))
                }
                className="mr-1"
              />
              B) Other subsets include children who belong to any of the following categories:
            </div>
            <div className="ml-8 mt-1 space-y-0.5">
              <div>
                <InteractiveCheckbox
                  checked={respite11Subsets.pediatricWaiver}
                  onToggle={() => setRespite11Subsets((prev) => ({ ...prev, pediatricWaiver: !prev.pediatricWaiver }))}
                  className="mr-1"
                />
                Previously covered for Respite Services under the Pediatrics Palliative Care Waiver
              </div>
              <div>
                <InteractiveCheckbox
                  checked={respite11Subsets.foster}
                  onToggle={() => setRespite11Subsets((prev) => ({ ...prev, foster: !prev.foster }))}
                  className="mr-1"
                />
                Foster care program beneficiaries
              </div>
              <div>
                <InteractiveCheckbox
                  checked={respite11Subsets.ccs}
                  onToggle={() => setRespite11Subsets((prev) => ({ ...prev, ccs: !prev.ccs }))}
                  className="mr-1"
                />
                Members enrolled in either California Children&apos;s Services
              </div>
              <div>
                <InteractiveCheckbox
                  checked={respite11Subsets.ghpp}
                  onToggle={() => setRespite11Subsets((prev) => ({ ...prev, ghpp: !prev.ghpp }))}
                  className="mr-1"
                />
                Genetically Handicapped Persons Program
              </div>
              <div>
                <InteractiveCheckbox
                  checked={respite11Subsets.complexCare}
                  onToggle={() => setRespite11Subsets((prev) => ({ ...prev, complexCare: !prev.complexCare }))}
                  className="mr-1"
                />
                Members with Complex Care Needs
              </div>
              <div>
                <InteractiveCheckbox
                  checked={respite11Subsets.locationOk}
                  onToggle={() => setRespite11Subsets((prev) => ({ ...prev, locationOk: !prev.locationOk }))}
                  className="mr-1"
                />
                Members live in a location where services can be provided
              </div>
            </div>
            <div className="mt-2 font-semibold">COMMENTS (optional)</div>
            <div className="mt-1 min-h-[105px] border-2 border-black bg-[#d9e8f7]">
              <textarea
                value={formValues.respiteComments}
                onChange={(event) => setFormValues((prev) => ({ ...prev, respiteComments: event.target.value }))}
                className="min-h-[98px] w-full resize-none border border-transparent bg-transparent px-2 py-1 leading-5 focus:border-black focus:outline-none"
              />
            </div>
          </div>
        </PageShell>

        <PageShell pageNumber={5}>
          <SectionBHeader />
          <div className="mt-2 text-[13px]">
            <div className="font-bold"><Checkbox checked /> 2. Assisted Living Facility Transitions (Page 1 of 2)</div>
            <div className="mt-1 h-[2px] w-full bg-black" />
            <div className="mt-1 border-y border-black bg-[#ececec] p-2">
              <div className="text-[16px] font-bold leading-none">Important Information - Please Read</div>
              <div className="mt-1">
                <span className="font-semibold">Description:</span> Assisting Members who are residing at home or in a nursing facility,
                that need nursing facility level of care with transitioning to an assisted living facility (ALF) to avoid institutionalization.
              </div>
              <div className="mt-2">
                <span className="font-semibold">Name Change:</span> As of April 2025 (DHCS Policy Guide), this service is now called ALF
                Transitions (previously &quot;Nursing Facility Transition/Diversion to Assisted Living Facilities&quot;).
              </div>
              <div className="mt-2 font-semibold">Key Information:</div>
              <ul className="ml-6 list-disc space-y-1">
                <li>
                  <span className="font-semibold underline">Before</span> submitting a referral:
                  <ul className="ml-6 list-[circle]">
                    <li>Consider other care options first, such as: ECM, Community-Based Adult Services, In-Home Supportive Services, Personal Care and Homemaker Services, Caregiver Respite, etc.</li>
                    <li>If the Member lives in an Assisted Living Waiver (ALW) county, prioritize placement in an ALW-participating ALF.</li>
                  </ul>
                </li>
                <li>
                  This Community Support service includes two components:
                  <ul className="ml-6 list-[circle]">
                    <li><span className="font-semibold">Time-Limited transition services and expenses</span> - Assesses and supports the Member in moving into and establishing residency in an ALF</li>
                    <li><span className="font-semibold">Ongoing ALF services</span> - Provides continued support for the Member in maintaining nursing facility level of care needs at the ALF</li>
                  </ul>
                </li>
                <li>Members may be eligible if receiving facility level health care services on an acute or post-acute care basis.</li>
                <li>An in-person assessment is required to determine eligibility and confirm clinical status.</li>
                <li><span className="font-semibold">Members must be authorized for Time-Limited transition services and expenses before</span> initiating Ongoing ALF services.</li>
                <li><span className="font-semibold">Members are responsible for paying for room and board at the facility.</span></li>
              </ul>
            </div>
          </div>
          <div className="mt-3 text-[13px]">
            <div className="font-bold">2.1) WHICH SERVICE IS THE MEMBER BEING REFERRED FOR?</div>
            <div className="ml-4">-&gt; Select the <span className="underline">one</span> that applies:</div>
            <div className="mt-1"><Checkbox checked /> A) Time-Limited transition services and expenses</div>
            <div className="mt-1">
              <Checkbox checked={false} /> B) Ongoing ALF services (Note: Member MUST first be approved for Time-Limited
              transition services and expenses before starting Ongoing ALF services)
            </div>
          </div>
        </PageShell>

        <PageShell pageNumber={6}>
          <SectionBHeader />
          <div className="mt-2 text-[13px]">
            <div className="font-bold"><Checkbox checked /> 2. Assisted Living Facility Transitions (Page 2 of 2)</div>
            <div className="mt-1 h-[2px] w-full bg-black" />
            <div className="font-semibold">2.2) WHERE IS THE MEMBER CURRENTLY LIVING?</div>
            <div className="ml-4">-&gt; Select the one that applies:</div>
            <div className="mt-2 space-y-2">
              <div><InteractiveCheckbox checked={currentLivingLocation === 'A'} onToggle={() => setCurrentLivingLocation((prev) => (prev === 'A' ? '' : 'A'))} className="mr-1" />A) Skilled Nursing Facility (SNF)</div>
              <div className="ml-8">-&gt; To be eligible, Member must meet <span className="underline">all</span> of the following criteria:</div>
              <div className="ml-12">- Has lived in a nursing facility for 60 days or more; <span className="font-semibold">AND</span></div>
              <div className="ml-12">- Is willing to live in an ALF setting instead of nursing facility; <span className="font-semibold">AND</span></div>
              <div className="ml-12">- Is able to reside safely in an ALF</div>
              <div className="text-center font-semibold">OR</div>
              <div><InteractiveCheckbox checked={currentLivingLocation === 'B'} onToggle={() => setCurrentLivingLocation((prev) => (prev === 'B' ? '' : 'B'))} className="mr-1" />B) At home or in public subsidized housing</div>
              <div className="ml-8">-&gt; To be eligible, Member must meet <span className="underline">all</span> of the following criteria:</div>
              <div className="ml-12">- Is interested in remaining in the community; <span className="font-semibold">AND</span></div>
              <div className="ml-12">- Is willing and able to reside safely in an ALF; <span className="font-semibold">AND</span></div>
              <div className="ml-12">- Meets nursing facility level of care (LOC) criteria and chooses to stay in the community and continue to receive medically necessary LOC services in an ALF</div>
              <div className="text-center font-semibold">OR</div>
              <div><InteractiveCheckbox checked={currentLivingLocation === 'C'} onToggle={() => setCurrentLivingLocation((prev) => (prev === 'C' ? '' : 'C'))} className="mr-1" />C) In an Assisted Living Facility (ALF) or a Board and Care Facility</div>
              <div className="ml-8">-&gt; To be eligible, the Member must meet <span className="underline">all</span> of the following criteria:</div>
              <div className="ml-12">- Is interested in remaining in the community; <span className="font-semibold">AND</span></div>
              <div className="ml-12">- Is willing and able to reside safely in an ALF; <span className="font-semibold">AND</span></div>
              <div className="ml-12">- Meets nursing facility level of care (LOC) criteria and chooses to stay in the community and continue to receive medically necessary LOC services in an ALF</div>
              <div className="ml-8">-&gt; If selected, please provide the following information on the ALF/Board and Care:</div>
            </div>
            <div className="mt-2 space-y-1">
              <div className="font-semibold">
                Facility Name:
                {currentLivingLocation === 'C' ? (
                  <span className="text-red-700"> *</span>
                ) : null}
              </div>
              <div className="min-h-[44px] border-2 border-black bg-[#d9e8f7] px-2 py-1">
                <input
                  value={formValues.currentLocationName}
                  onChange={(event) => setFacilityNameFromStaff(event.target.value)}
                  className="h-[24px] w-full border border-transparent bg-transparent focus:border-black focus:outline-none"
                  placeholder={currentLivingLocation === 'C' ? 'Required: type the ALF / Board and Care name' : ''}
                />
              </div>
              <div className="font-semibold">Address (Street, City, State, Zip Code):</div>
              <div className="min-h-[44px] border-2 border-black bg-[#d9e8f7] px-2 py-1">
                <input
                  value={formValues.currentLocationAddress}
                  onChange={(event) => setFormValues((prev) => ({ ...prev, currentLocationAddress: event.target.value }))}
                  className="h-[24px] w-full border border-transparent bg-transparent focus:border-black focus:outline-none"
                />
              </div>
              <div className="font-semibold">Current cost and how it&apos;s being covered? <span className="text-red-700">*</span></div>
              <div className="min-h-[44px] border-2 border-black bg-[#d9e8f7]">
                <input
                  value={formValues.alft22CurrentCost}
                  onChange={(event) => setCurrentCostFromStaff(event.target.value)}
                  className="h-[36px] w-full border border-transparent bg-transparent px-2 py-1 leading-5 focus:border-black focus:outline-none"
                  placeholder="Required: staff enter current cost and how it is paid"
                />
              </div>
              {!lineValue(formValues.alft22CurrentCost) ? (
                <div className="text-[11px] font-semibold text-red-700">
                  Required: enter current cost and how it is covered before generating the referral.
                </div>
              ) : null}
            </div>
            <div className="mt-3 font-semibold">COMMENTS <span className="font-normal">(optional)</span></div>
            <div className="mt-1 min-h-[120px] border-2 border-black bg-[#d9e8f7]">
              <textarea
                value={formValues.alftTransitionsComments}
                onChange={(event) =>
                  setFormValues((prev) => ({ ...prev, alftTransitionsComments: event.target.value }))
                }
                className="min-h-[112px] w-full resize-none border border-transparent bg-transparent px-2 py-1 leading-5 focus:border-black focus:outline-none"
              />
            </div>
          </div>
        </PageShell>

        <PageShell pageNumber={7}>
          <SectionBHeader />
          <div className="mt-2 text-[13px]">
            <div className="font-bold"><Checkbox checked={false} /> 3. Community or Home Transition Services</div>
            <div className="mt-1 h-[2px] w-full bg-black" />
            <div className="mt-1 border-y border-black bg-[#ececec] p-2">
              <div className="text-[16px] font-bold leading-none">Important Information - Please Read</div>
              <div className="mt-1"><span className="font-semibold">Description:</span> Help with non-recurring costs to move from licensed facility to private residence.</div>
              <div className="mt-2"><span className="font-semibold">Name Change:</span> As of April 2025 (DHCS Policy Guide), this service is now called Community or Home Transition Services (previously, &quot;Community Transition Services/Nursing Facility Transition to a Home&quot;).</div>
            </div>
            <div className="mt-3 font-bold">3.1) TO BE ELIGIBLE, THE MEMBER MUST MEET <span className="underline">ALL</span> OF THE FOLLOWING CRITERIA:</div>
            <div className="ml-4">-&gt; Select <span className="underline">all</span> that apply:</div>
            <div className="mt-1 ml-4"><Checkbox checked={false} /> Member is receiving medically necessary nursing facility Level of care (LOC) services and in lieu of remaining in the nursing facility or Recuperative Care setting are choosing to transition home and continue to receive medically necessary nursing facility LOC services;</div>
            <div className="text-center font-semibold">AND</div>
            <div className="ml-4"><Checkbox checked={false} /> Member has lived 60+ days in a nursing home and/or Recuperative Care setting;</div>
            <div className="text-center font-semibold">AND</div>
            <div className="ml-4"><Checkbox checked={false} /> Member is interested in moving back to the community;</div>
            <div className="text-center font-semibold">AND</div>
            <div className="ml-4"><Checkbox checked={false} /> Member is able to reside safely in the community with appropriate and cost-effective supports and services</div>
            <div className="mt-4 font-bold">3.2) IF TRANSITIONING FROM A FACILITY, PROVIDE THE FOLLOWING (when applicable):</div>
            <div className="ml-4 mt-2 grid grid-cols-[200px_1fr] items-center gap-2">
              <div className="text-right font-semibold">Facility Name:</div>
              <div className="min-h-[34px] border-2 border-black bg-[#d9e8f7]">
                <EditableBox className="h-[28px]" />
              </div>
              <div className="text-right font-semibold">Address:</div>
              <div className="min-h-[34px] border-2 border-black bg-[#d9e8f7]">
                <EditableBox className="h-[28px]" />
              </div>
              <div className="text-right font-semibold">Phone Number:</div>
              <div className="min-h-[34px] border-2 border-black bg-[#d9e8f7]">
                <EditableBox className="h-[28px]" />
              </div>
            </div>
          </div>
        </PageShell>

        <PageShell pageNumber={8}>
          <SectionBHeader />
          <div className="mt-2 text-[13px]">
            <div className="font-bold"><Checkbox checked={false} /> 3. Community or Home Transition Services (continued)</div>
            <div className="mt-1 h-[2px] w-full bg-black" />
            <div className="mt-3 grid grid-cols-[220px_1fr] items-center gap-2">
              <div className="text-right font-semibold">Facility Admission Date:</div>
              <div className="min-h-[34px] border-2 border-black bg-[#d9e8f7]">
                <EditableBox className="h-[28px]" />
              </div>
            </div>
            <div className="mt-3 font-semibold">
              Explain how the Member would be able to safely reside in the community:
            </div>
            <div className="mt-1 min-h-[140px] border-2 border-black bg-[#d9e8f7]">
              <EditableBox multiline className="min-h-[132px]" />
            </div>
            <div className="mt-4 font-semibold">COMMENTS <span className="font-normal">(optional)</span></div>
            <div className="mt-1 min-h-[220px] border-2 border-black bg-[#d9e8f7]">
              <EditableBox multiline className="min-h-[212px]" />
            </div>
          </div>
        </PageShell>

        <PageShell pageNumber={9}>
          <SectionBHeader />
          <div className="mt-2 text-[13px]">
            <div className="font-bold"><Checkbox checked={false} /> 4. Personal Care and Homemaker Services (Page 1 of 2)</div>
            <div className="mt-1 h-[2px] w-full bg-black" />
            <div className="mt-1 border-y border-black bg-[#ececec] p-2">
              <div className="text-[16px] font-bold leading-none">Important Information - Please Read</div>
              <div><span className="font-semibold">Description:</span> Provides in-home support with activities of daily living (ADLs) or instrumental activities of daily living (IADLs).</div>
              <div className="mt-2 font-semibold">Key Information:</div>
              <ul className="ml-6 list-disc">
                <li>If the Member meets the IHSS referral criteria, they must be referred to IHSS. Personal Care and Homemaker Services (PCHS) cannot be utilized as a substitute for IHSS.</li>
                <li>If the Member is currently receiving PCHS and conditions change, they must be referred to IHSS for reassessment. The Member may continue receiving PCHS while waiting for the IHSS reassessment decision.</li>
                <li>If the Member needs help applying for IHSS, submit a referral to ECM, CCM, or CHW for support.</li>
                <li>Members enrolled in HCBA program or receiving/eligible for Waiver Personal Care services are not eligible for PCHS.</li>
              </ul>
            </div>
            <div className="mt-3 font-bold">4.1) TO BE ELIGIBLE, THE MEMBER MUST MEET <span className="underline">ONE</span> OF THE FOLLOWING CRITERIA.</div>
            <div className="ml-4">-&gt; Select the one that applies:</div>
            <div className="ml-4"><Checkbox checked={false} /> A) Member is at risk of hospitalization or institutionalization in a nursing facility; <span className="font-semibold">OR</span></div>
            <div className="ml-4 mt-2"><Checkbox checked={false} /> B) Member has functional deficits and no other adequate support system; <span className="font-semibold">OR</span></div>
            <div className="ml-4 mt-2"><Checkbox checked={false} /> C) Member approved for IHSS</div>
          </div>
        </PageShell>

        <PageShell pageNumber={10}>
          <SectionBHeader />
          <div className="mt-2 text-[13px]">
            <div className="font-bold"><Checkbox checked={false} /> 4. Personal Care and Homemaker Services (Page 2 of 2)</div>
            <div className="mt-1 h-[2px] w-full bg-black" />
            <div className="mt-2 font-bold">4.2) WHAT IS THE MEMBER&apos;S IHSS APPLICATION STATUS?</div>
            <div className="ml-4">-&gt; Select the one that applies:</div>
            <div className="ml-6 mt-1"><Checkbox checked={false} /> A) Member has applied for IHSS and is waiting for a decision;</div>
            <div className="ml-10">-&gt; If selected, please provide the following information.</div>
            <div className="ml-10 mt-1 grid grid-cols-[220px_1fr] items-center gap-2">
              <div className="text-right font-semibold">IHSS application date:</div>
              <div className="min-h-[34px] border-2 border-black bg-[#d9e8f7]">
                <EditableBox className="h-[28px]" />
              </div>
            </div>
            <div className="my-1 text-center font-semibold">OR</div>
            <div className="ml-6"><Checkbox checked={false} /> B) Member is currently receiving IHSS, needs additional IHSS hours, reassessment request pending.</div>
            <div className="ml-10">-&gt; If selected, please provide the following information.</div>
            <div className="ml-10 mt-1 grid grid-cols-[220px_1fr] items-center gap-2">
              <div className="text-right font-semibold">IHSS reassessment application date:</div>
              <div className="min-h-[34px] border-2 border-black bg-[#d9e8f7]">
                <EditableBox className="h-[28px]" />
              </div>
              <div className="text-right font-semibold">Current approved IHSS hours per month:</div>
              <div className="min-h-[34px] border-2 border-black bg-[#d9e8f7]">
                <EditableBox className="h-[28px]" />
              </div>
            </div>
            <div className="my-1 text-center font-semibold">OR</div>
            <div className="ml-6"><Checkbox checked={false} /> C) Member has been approved for the maximum IHSS hours, but needs additional support.</div>
            <div className="ml-10">-&gt; If selected, please explain why additional support is needed.</div>
            <div className="ml-10 mt-1 min-h-[34px] border-2 border-black bg-[#d9e8f7]">
              <EditableBox className="h-[28px]" />
            </div>
            <div className="my-1 text-center font-semibold">OR</div>
            <div className="ml-6"><Checkbox checked={false} /> D) Member is <span className="font-semibold">not</span> eligible for IHSS and needs services to help avoid a short-term stay in a skilled nursing facility.</div>
            <div className="ml-10">-&gt; If selected, please explain the Member&apos;s clinical status and why these services are needed.</div>
            <div className="ml-10 mt-1 min-h-[34px] border-2 border-black bg-[#d9e8f7]">
              <EditableBox className="h-[28px]" />
            </div>
            <div className="my-1 text-center font-semibold">OR</div>
            <div className="ml-6"><Checkbox checked={false} /> E) Member is not eligible for IHSS, but is on the waitlist for the approval of the HCBA waiver to receive WPCS.</div>
            <div className="mt-3 font-semibold">COMMENTS <span className="font-normal">(optional)</span></div>
            <div className="mt-1 min-h-[115px] border-2 border-black bg-[#d9e8f7]">
              <EditableBox multiline className="min-h-[108px]" />
            </div>
          </div>
        </PageShell>

        <PageShell pageNumber={11}>
          <SectionBHeader />
          <div className="mt-2 text-[13px]">
            <div className="font-bold"><Checkbox checked={false} /> 5. Environmental Accessibility Adaptations (Home Modifications)</div>
            <div className="mt-1 h-[2px] w-full bg-black" />
            <div className="mt-1 border-y border-black bg-[#ececec] p-2">
              <div className="text-[16px] font-bold leading-none">Important Information - Please Read</div>
              <div><span className="font-semibold">Description:</span> Physical home adaptations for member&apos;s health, welfare, safety, and independence.</div>
              <div className="mt-2 font-semibold">Key Information:</div>
              <ul className="ml-6 list-disc">
                <li>This service is payable up to a total lifetime maximum of $7,500.</li>
                <li>If Durable Medical Equipment (DME) is available and would accomplish goals, it should be considered first option.</li>
                <li>If the Member is eligible for Home Modifications, a home visit MUST be conducted to confirm appropriateness and feasibility of requested modifications.</li>
                <li><span className="underline">Written consent is required from both</span> the Member and the property owner/landlord.</li>
              </ul>
            </div>
            <div className="mt-3 font-bold">5.1) IS THE MEMBER AT RISK OF BEING INSTITUTIONALIZED IN A NURSING FACILITY?</div>
            <div className="ml-6 mt-1"><Checkbox checked={false} /> No - If selected, do not continue, Member is not eligible for Home Modifications</div>
            <div className="ml-6"><Checkbox checked={false} /> Yes - If selected, continue and question in this section 5.2 and 5.3</div>
            <div className="mt-3 font-bold">5.2) WHAT IS THE MEMBER REQUESTING?</div>
            <div className="ml-6">-&gt; Select <span className="underline">all</span> that apply:</div>
            <div className="ml-8 mt-1"><Checkbox checked={false} /> Home Modification/Adaptation (such as doorway widening to accommodate a wheelchair, tub cut, roll-in shower)</div>
            <div className="ml-8"><Checkbox checked={false} /> Personal Emergency Response System (also known as PERS)</div>
            <div className="ml-8"><Checkbox checked={false} /> Other, please specify:</div>
            <div className="ml-12 mt-1 min-h-[34px] border-2 border-black bg-[#d9e8f7]">
              <EditableBox className="h-[28px]" />
            </div>
            <div className="mt-3 font-bold">5.3) WHAT IS THE MEMBER&apos;S HOME OWNERSHIP STATUS?</div>
            <div className="ml-6">-&gt; Select the <span className="underline">one</span> that applies:</div>
            <div className="ml-8 mt-1"><Checkbox checked={false} /> A) Owns their home</div>
            <div className="ml-8"><Checkbox checked={false} /> B) Rents their home</div>
            <div className="ml-8"><Checkbox checked={false} /> C) Other, please specify:</div>
            <div className="ml-12 mt-1 min-h-[34px] border-2 border-black bg-[#d9e8f7]">
              <EditableBox className="h-[28px]" />
            </div>
            <div className="mt-3 font-semibold">COMMENTS <span className="font-normal">(optional)</span></div>
            <div className="mt-1 min-h-[95px] border-2 border-black bg-[#d9e8f7]">
              <EditableBox multiline className="min-h-[88px]" />
            </div>
          </div>
        </PageShell>

        <PageShell pageNumber={12}>
          <SectionBHeader />
          <div className="mt-2 text-[13px]">
            <div className="font-bold"><Checkbox checked={false} /> 6. Medically Tailored Meals / Medically Supportive Food (Page 1 of 2)</div>
            <div className="mt-1 h-[2px] w-full bg-black" />
            <div className="mt-1 border-y border-black bg-[#ececec] p-2">
              <div className="text-[16px] font-bold leading-none">Important Information - Please Read</div>
              <div><span className="font-semibold">Description:</span> Services addressing nutrition-sensitive chronic or acute conditions to improve outcomes and reduce avoidable costs.</div>
              <div className="mt-2 font-semibold">Key Information:</div>
              <ul className="ml-6 list-disc">
                <li>Services may include medically tailored meals, groceries, or nutrition supports based on clinical need.</li>
                <li>Member should have a qualifying chronic condition and a nutrition-related risk factor.</li>
                <li>Referral should include dietary restrictions, allergies, and delivery considerations when applicable.</li>
              </ul>
            </div>
            <div className="mt-3 font-medium">6.1 Condition(s) that would benefit (select all that apply)</div>
            <div className="mt-2 grid grid-cols-1 gap-1 md:grid-cols-2">
              <div><Checkbox checked={false} /> Post-acute discharge / high hospitalization risk</div>
              <div><Checkbox checked={false} /> Malnutrition (MST ≥3)</div>
              <div><Checkbox checked={false} /> Diabetes (A1C ≥9)</div>
              <div><Checkbox checked={false} /> Cardiovascular disorder</div>
              <div><Checkbox checked={false} /> Congestive heart failure</div>
              <div><Checkbox checked={false} /> Renal failure</div>
              <div><Checkbox checked={false} /> Stroke (post discharge)</div>
              <div><Checkbox checked={false} /> Chronic lung disorders</div>
              <div><Checkbox checked={false} /> HIV with MST ≥3</div>
              <div><Checkbox checked={false} /> Cancer post-hospitalization / active treatment</div>
            </div>
            <FieldLine label="6.2 Special dietary needs / allergies" value="" className="mt-3" />
            <FieldLine label="6.3 Delivery address (if different)" value="" className="mt-2" />
          </div>
        </PageShell>

        <PageShell pageNumber={13}>
          <SectionBHeader />
          <div className="mt-2 text-[13px]">
            <div className="font-bold"><Checkbox checked={false} /> 6. Medically Tailored Meals / Medically Supportive Food (Page 2 of 2)</div>
            <div className="mt-3 font-medium">Comments (optional)</div>
            <div className="mt-1 min-h-[560px] border-2 border-black bg-[#d9e8f7]">
              <EditableBox multiline className="min-h-[552px]" />
            </div>
          </div>
        </PageShell>

        <PageShell pageNumber={14}>
          <SectionBHeader />
          <div className="mt-2 text-[13px]">
            <div className="font-bold"><Checkbox checked={false} /> 7. Asthma Remediation (Page 1 of 2)</div>
            <div className="mt-1 h-[2px] w-full bg-black" />
            <div className="mt-1 border-y border-black bg-[#ececec] p-2">
              <div className="text-[16px] font-bold leading-none">Important Information - Please Read</div>
              <div><span className="font-semibold">Description:</span> Assists Members with poorly controlled asthma to address environmental triggers in the home and avoid emergency services or hospitalization.</div>
              <div className="mt-2 font-semibold">Key Information:</div>
              <ul className="ml-6 list-disc">
                <li>Members with poorly controlled asthma (as determined by ED visit/hospitalization criteria or ACT score of 19 or lower) may qualify.</li>
                <li>Asthma remediations are payable up to a total lifetime maximum of $7,500.</li>
                <li>If eligible, a home visit is required to identify asthma triggers and appropriate modifications.</li>
                <li><span className="underline">Written consent is required from both</span> the Member and property owner/landlord before installation.</li>
              </ul>
            </div>
            <div className="mt-3 font-bold">7.1) THE MEMBER MUST HAVE POORLY CONTROLLED ASTHMA AS DOCUMENTED BY:</div>
            <div className="ml-6">-&gt; Select the one that applies:</div>
            <div className="ml-8 mt-1"><Checkbox checked={false} /> A) ED visit, or hospitalization or two sick/urgent care visits in the past 12 months; <span className="font-semibold">OR</span></div>
            <div className="ml-8"><Checkbox checked={false} /> B) Asthma Control Test score of 19 or lower; <span className="font-semibold">OR</span></div>
            <div className="ml-8"><Checkbox checked={false} /> C) Have a recommendation from a licensed health care provider that the service will likely avoid asthma-related hospitalizations, ED visits, and other high-cost services</div>
            <div className="mt-3 font-bold">7.2) WHAT IS THE MEMBER REQUESTING?</div>
            <div className="ml-6">-&gt; Select <span className="underline">all</span> that apply:</div>
            <div className="ml-8 mt-1"><Checkbox checked={false} /> Allergen-impermeable mattress and pillow dustcovers</div>
            <div className="ml-8"><Checkbox checked={false} /> High-efficiency particulate air (HEPA) filtered vacuums</div>
            <div className="ml-8"><Checkbox checked={false} /> Integrated Pest Management (IPM) services</div>
            <div className="ml-8"><Checkbox checked={false} /> De-humidifiers</div>
            <div className="ml-8"><Checkbox checked={false} /> Mechanical air filters/air cleaners</div>
            <div className="ml-8"><Checkbox checked={false} /> Other moisture-controlling interventions</div>
            <div className="ml-8"><Checkbox checked={false} /> Minor mold removal and remediation services</div>
            <div className="ml-8"><Checkbox checked={false} /> Ventilation improvements</div>
            <div className="ml-8"><Checkbox checked={false} /> Asthma-friendly cleaning products and supplies</div>
            <div className="ml-8"><Checkbox checked={false} /> Other interventions; please list below:</div>
            <div className="ml-12 mt-1 min-h-[34px] border-2 border-black bg-[#d9e8f7]">
              <EditableBox className="h-[28px]" />
            </div>
            <div className="mt-3 font-bold">7.3) WHAT IS THE MEMBER&apos;S HOME OWNERSHIP STATUS?</div>
            <div className="ml-6">-&gt; Select the <span className="underline">one</span> that applies:</div>
            <div className="ml-8 mt-1"><Checkbox checked={false} /> A) Owns their home</div>
            <div className="ml-8"><Checkbox checked={false} /> B) Rents their home</div>
            <div className="ml-8"><Checkbox checked={false} /> C) Other, please specify:</div>
            <div className="ml-12 mt-1 min-h-[34px] border-2 border-black bg-[#d9e8f7]">
              <EditableBox className="h-[28px]" />
            </div>
          </div>
        </PageShell>

        <PageShell pageNumber={15}>
          <SectionBHeader />
          <div className="mt-2 text-[13px]">
            <div className="font-bold"><Checkbox checked={false} /> 7. Asthma Remediation (Page 2 of 2)</div>
            <div className="mt-3 font-medium">Comments (optional)</div>
            <div className="mt-1 min-h-[560px] border-2 border-black bg-[#d9e8f7]">
              <EditableBox multiline className="min-h-[552px]" />
            </div>
          </div>
        </PageShell>

        <PageShell pageNumber={16} breakAfter={false}>
          <div className="text-lg font-bold">STOP! PLEASE READ BEFORE SUBMITTING</div>
          <div className="mt-3 space-y-2 text-sm">
            <p>
              Complete all required fields to the best of your ability and submit this form via secure email to the
              appropriate region. Incomplete or outdated forms may cause processing delays.
            </p>
            <p>The most updated referral forms can be found on the provider portal.</p>
            <div className="grid grid-cols-1 gap-2 pt-2 md:grid-cols-2">
              <div className="border border-black p-3">
                <div className="font-semibold">Northern California</div>
                <div className="font-mono text-xs">regmcdurns-kpnc@kp.org</div>
                <div className="text-[10px]">
                  Provider Portal:{' '}
                  <a href={KAISER_NORTH_PROVIDER_PORTAL_URL} target="_blank" rel="noopener noreferrer" className="underline">
                    NCAL - Provider Portal
                  </a>
                </div>
              </div>
              <div className="border border-black p-3">
                <div className="font-semibold">Southern California</div>
                <div className="font-mono text-xs">RegCareCoordCaseMgmt@kp.org</div>
                <div className="text-[10px]">
                  Provider Portal:{' '}
                  <a href={KAISER_SOUTH_PROVIDER_PORTAL_URL} target="_blank" rel="noopener noreferrer" className="underline">
                    SCal Provider Portal
                  </a>
                </div>
              </div>
            </div>
          </div>
        </PageShell>
      </div>
      <style jsx global>{`
        .kaiser-referral-packet {
          padding: 12px 0;
          background: #f3f4f6;
        }

        @media screen {
          .kaiser-referral-packet .screen-secondary-cs-hidden {
            display: none;
          }
        }

        .kaiser-referral-packet .kaiser-packet-page {
          width: 8.5in;
          break-inside: avoid-page;
          page-break-inside: avoid;
          min-height: 11in;
          box-sizing: border-box;
          margin: 0 auto 18px;
          border: 1px solid #d1d5db;
          box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08);
          border-radius: 0 !important;
        }

        @media print {
          .kaiser-referral-packet {
            padding: 0;
            background: transparent;
          }

          .kaiser-referral-packet .kaiser-packet-page {
            width: auto;
            min-height: 10in;
            margin: 0;
            border: none;
            box-shadow: none;
            page-break-after: always;
          }

          .kaiser-referral-packet .kaiser-packet-page:last-child {
            page-break-after: auto;
          }
        }
      `}</style>
    </PrintableFormLayout>
    </>
  );
}

