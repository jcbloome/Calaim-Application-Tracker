'use client';

import type { ReactNode } from 'react';
import { format, isValid, parse } from 'date-fns';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Separator } from '@/components/ui/separator';
import { QuickViewMcpAddressSection } from '@/components/admin/QuickViewMcpAddressFields';
import { CURRENT_LOCATION_HINT, CURRENT_LOCATION_LABEL } from '@/lib/mcp-member-address';

type QuickViewRecord = Record<string, unknown>;

/**
 * `staff` is the full CS Summary review used by admin surfaces.
 * `portal` is the shorter view shown to submitting users on the pathway page.
 */
export type ApplicationQuickViewVariant = 'staff' | 'portal';

const ROOM_AND_BOARD_FORM_NAMES = new Set([
  'Room and Board/Tier Level Agreement',
  'Room and Board/Tier Level Commitment',
  'Room and Board Commitment',
]);

const CAPACITY_YES = new Set(['notApplicable', 'capacity_has_poa', 'same_as_primary', 'same_as_submitter', 'different']);
const CAPACITY_NO = new Set(['no_has_rep', 'no_capacity_has_rep']);

const text = (value: unknown): string => {
  if (value == null) return '';
  if (Array.isArray(value)) return value.map((item) => String(item ?? '').trim()).filter(Boolean).join(', ');
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  return String(value).trim();
};

const joinName = (first: unknown, last: unknown) => `${text(first)} ${text(last)}`.trim();

const joinAddress = (parts: unknown[], stateZip: [unknown, unknown]) =>
  [...parts.slice(0, 2).map(text), [text(stateZip[0]), text(stateZip[1])].filter(Boolean).join(' '), ...parts.slice(2).map(text)]
    .filter(Boolean)
    .join(', ');

const toDate = (value: unknown): Date | null => {
  if (!value) return null;
  const maybeTimestamp = value as { toDate?: () => Date };
  if (typeof maybeTimestamp?.toDate === 'function') {
    const dt = maybeTimestamp.toDate();
    return isValid(dt) ? dt : null;
  }
  if (value instanceof Date) return isValid(value) ? value : null;
  const raw = String(value).trim();
  if (!raw) return null;
  if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(raw)) {
    const dt = parse(raw, 'MM/dd/yyyy', new Date());
    return isValid(dt) ? dt : null;
  }
  // Date-only ISO strings are calendar dates; parsing them as UTC would shift the day.
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const dt = parse(raw, 'yyyy-MM-dd', new Date());
    return isValid(dt) ? dt : null;
  }
  const dt = new Date(raw);
  return isValid(dt) ? dt : null;
};

export const formatQuickViewDate = (value: unknown): string => {
  const dt = toDate(value);
  return dt ? format(dt, 'PPP') : text(value);
};

export const formatQuickViewDateTime = (value: unknown): string => {
  const dt = toDate(value);
  return dt ? format(dt, 'PPP p') : '';
};

export const getCapacityStatus = (hasLegalRep: unknown): string => {
  const value = text(hasLegalRep);
  if (CAPACITY_YES.has(value)) return 'Yes, member has capacity';
  if (CAPACITY_NO.has(value)) return 'No, member lacks capacity';
  return 'Unknown';
};

export const getRoomAndBoardAgreementLabel = (application: QuickViewRecord): string => {
  const forms = Array.isArray(application.forms) ? (application.forms as QuickViewRecord[]) : [];
  const form = forms.find((f) => ROOM_AND_BOARD_FORM_NAMES.has(text(f?.name)));
  const ack = form?.ackRoomAndBoard ?? application.ackRoomAndBoard;
  if (ack === true) return 'Agrees';
  if (ack === false) return 'Does not agree';
  return 'Not provided';
};

function Field({
  label,
  value,
  fullWidth = false,
  preserveLines = false,
}: {
  label: string;
  value: unknown;
  fullWidth?: boolean;
  preserveLines?: boolean;
}) {
  const display = text(value);
  return (
    <div className={fullWidth ? 'md:col-span-2' : ''}>
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className={`font-semibold break-words ${preserveLines ? 'whitespace-pre-wrap' : ''}`}>
        {display || <span className="font-normal text-gray-400">N/A</span>}
      </p>
    </div>
  );
}

function Section({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <div>
      <h3 className="text-lg font-semibold mb-2 text-primary">{title}</h3>
      {description ? <p className="mb-2 text-xs text-muted-foreground">{description}</p> : null}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-4">{children}</div>
      <Separator className="my-6" />
    </div>
  );
}

export function ApplicationQuickViewContent({
  application: rawApplication,
  variant = 'staff',
  healthPlanLabel,
  kaiserRegion,
}: {
  application: object;
  variant?: ApplicationQuickViewVariant;
  /** Overrides the plain health plan (e.g. "Kaiser (North)"). */
  healthPlanLabel?: string;
  kaiserRegion?: string;
}) {
  const app = rawApplication as QuickViewRecord;
  const isStaff = variant === 'staff';
  const currentAddress = joinAddress(
    [app.currentAddress, app.currentCity, app.currentCounty],
    [app.currentState, app.currentZip]
  );

  return (
    <div className="space-y-6 py-4 px-2">
      <Section title="Member Information">
        <Field label="First Name" value={app.memberFirstName} />
        <Field label="Last Name" value={app.memberLastName} />
        <Field label="Date of Birth" value={formatQuickViewDate(app.memberDob)} />
        {isStaff ? <Field label="Age" value={app.memberAge} /> : null}
        <Field label="Medi-Cal Number" value={app.memberMediCalNum} />
        <Field label="Medical Record Number (MRN)" value={app.memberMrn} />
        <Field label="Preferred Language" value={app.memberLanguage} />
        {isStaff ? <Field label="County" value={app.currentCounty} /> : null}
      </Section>

      <div>
        <QuickViewMcpAddressSection application={app} />
        <Separator className="my-6" />
      </div>

      <Section title={isStaff ? 'Referrer Information' : 'Submitting User Information'}>
        <Field label={isStaff ? 'Name' : 'Submitting User Name'} value={joinName(app.referrerFirstName, app.referrerLastName)} />
        <Field label={isStaff ? 'Email' : 'Submitting User Email'} value={app.referrerEmail} />
        <Field label={isStaff ? 'Phone' : 'Submitting User Phone'} value={app.referrerPhone} />
        {isStaff ? <Field label="Relationship" value={app.referrerRelationship} /> : null}
        <Field label="Agency" value={app.agency} />
        <Field label="Submitting Placement Agency" value={app.placementAgency} />
        <Field label="Placement Agency Contact" value={app.placementAgencyContact} />
        <Field label="Placement Agency Phone" value={app.placementAgencyPhone} />
        <Field label="Placement Agency Email" value={app.placementAgencyEmail} />
      </Section>

      {isStaff ? (
        <>
          <Section title="Primary Contact">
            <Field label="Name" value={joinName(app.bestContactFirstName, app.bestContactLastName)} />
            <Field label="Relationship" value={app.bestContactRelationship} />
            <Field label="Phone" value={app.bestContactPhone} />
            <Field label="Email" value={app.bestContactEmail} />
            <Field label="Language" value={app.bestContactLanguage} />
          </Section>

          <Section title="Legal Representative">
            <Field label="Member Has Capacity" value={getCapacityStatus(app.hasLegalRep)} />
            <Field label="Has Legal Representative" value={app.hasLegalRep} />
            <Field label="Rep Name" value={joinName(app.repFirstName, app.repLastName)} />
            <Field label="Rep Relationship" value={app.repRelationship} />
            <Field label="Rep Phone" value={app.repPhone} />
            <Field label="Rep Email" value={app.repEmail} />
          </Section>
        </>
      ) : null}

      <Section
        title={CURRENT_LOCATION_LABEL}
        description={CURRENT_LOCATION_HINT}
      >
        <Field label="Current Location Type" value={app.currentLocation} />
        <Field label="Current Location Name" value={app.currentLocationName} />
        <Field label="Current Address" value={currentAddress} fullWidth />
      </Section>

      <Section title="Health Plan & Pathway">
        <Field label="Health Plan" value={healthPlanLabel || app.healthPlan} />
        {kaiserRegion ? <Field label="Kaiser Region" value={kaiserRegion} /> : null}
        <Field label="Pathway" value={app.pathway} />
        {isStaff && app.pathway === 'SNF Diversion' ? (
          <Field label="Reason for Diversion" value={app.snfDiversionReason} fullWidth />
        ) : null}
      </Section>

      {isStaff ? (
        <>
          <Section title="ISP Information">
            <Field label="ISP Contact Name" value={joinName(app.ispFirstName, app.ispLastName)} />
            <Field label="ISP Contact Phone" value={app.ispPhone} />
            <Field label="Also Contact Primary for ISP" value={app.ispSecondaryContactSameAsPrimary ? 'Yes' : 'No'} />
            <Field label="Secondary ISP Contact Name" value={joinName(app.ispSecondaryFirstName, app.ispSecondaryLastName)} />
            <Field label="Secondary ISP Contact Phone" value={app.ispSecondaryPhone} />
            <Field label="Secondary ISP Contact Email" value={app.ispSecondaryEmail} />
            <Field label="Secondary ISP Relationship" value={app.ispSecondaryRelationship} fullWidth />
            <Field
              label="ISP Assessment Location"
              value={joinAddress([app.ispAddress, app.ispCity], [app.ispState, app.ispZip])}
              fullWidth
            />
          </Section>

          <Section title="RCFE Information">
            <Field label="On ALW Waitlist?" value={app.onALWWaitlist} />
            <Field label="Has Preferred RCFE?" value={app.hasPrefRCFE} />
            <Field label="RCFE Name" value={app.rcfeName} fullWidth />
            <Field label="RCFE Address" value={app.rcfeAddress} fullWidth />
            <Field label="Preferred RCFE Cities" value={app.rcfePreferredCities} fullWidth />
            <Field label="RCFE Admin First Name" value={app.rcfeAdminFirstName} />
            <Field label="RCFE Admin Last Name" value={app.rcfeAdminLastName} />
            <Field label="RCFE Admin Phone" value={app.rcfeAdminPhone} />
            <Field label="RCFE Admin Email" value={app.rcfeAdminEmail} />
          </Section>

          <Section title="Financial Information">
            <Field label="Income Source" value={app.incomeSource} />
            <Field label="Has Medi-Cal" value={app.hasMediCal ? 'Yes' : 'No'} />
            <Field label="Medi-Cal Number" value={app.memberMediCalNum} />
            <Field label="Share of Cost" value={app.shareOfCost} />
            <Field label="Room & Board Agreement" value={getRoomAndBoardAgreementLabel(app)} />
          </Section>

          <Section title="Application Status & Tracking">
            <Field label="Submission Status" value={app.status} />
            <Field label="Submitted Date" value={formatQuickViewDateTime(app.submissionDate)} />
            <Field label="Last Updated" value={formatQuickViewDateTime(app.lastUpdated)} />
            <Field label="Submitted By" value={app.referrerName} />
            <Field label="Application ID" value={app.id} fullWidth />
            <Field
              label="Client_ID2"
              value={text(app.client_ID2) || text(app.clientId2) || 'Pending (set after Caspio push)'}
              fullWidth
            />
          </Section>

          {text(app.additionalNotes) || text(app.specialInstructions) ? (
            <Section title="Additional Information">
              {text(app.additionalNotes) ? (
                <Field label="Additional Notes" value={app.additionalNotes} fullWidth preserveLines />
              ) : null}
              {text(app.specialInstructions) ? (
                <Field label="Special Instructions" value={app.specialInstructions} fullWidth preserveLines />
              ) : null}
            </Section>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

export function ApplicationQuickViewDialog({
  application,
  trigger,
  variant = 'staff',
  headerActions,
  healthPlanLabel,
  kaiserRegion,
}: {
  application: object;
  trigger: ReactNode;
  variant?: ApplicationQuickViewVariant;
  headerActions?: ReactNode;
  healthPlanLabel?: string;
  kaiserRegion?: string;
}) {
  const app = application as QuickViewRecord;
  const memberName = joinName(app.memberFirstName, app.memberLastName);
  const description =
    variant === 'staff'
      ? `Complete CS Member Summary form data • ${text(app.healthPlan)} • ${text(app.pathway)}`
      : 'Quick view of CS Summary details.';

  return (
    <Dialog>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="w-[95vw] sm:max-w-5xl max-h-[90vh] flex flex-col">
        <DialogHeader className="flex-shrink-0">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <DialogTitle className="text-xl">CS Summary: {memberName}</DialogTitle>
              <DialogDescription>{description}</DialogDescription>
            </div>
            {headerActions ? <div className="flex flex-wrap items-center gap-2">{headerActions}</div> : null}
          </div>
        </DialogHeader>
        <div className="flex-grow overflow-y-auto">
          <ApplicationQuickViewContent
            application={application}
            variant={variant}
            healthPlanLabel={healthPlanLabel}
            kaiserRegion={kaiserRegion}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}
