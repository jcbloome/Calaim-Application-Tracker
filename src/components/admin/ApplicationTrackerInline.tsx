import React from 'react';
import { CheckCircle2, XCircle, Circle } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import type { Application } from '@/lib/definitions';
import type { FormValues } from '@/app/forms/cs-summary-form/schema';
import type { WithId } from '@/firebase';
import { requiresSnfFacesheet } from '@/lib/snf-residency';

export type TrackedComponent = { key: string; abbreviation: string };

export const TRACKED_COMPONENTS: TrackedComponent[] = [
  { key: 'Authorization Already Received', abbreviation: 'Auth Recvd' },
  { key: 'CS Member Summary', abbreviation: 'CS' },
  { key: 'Waivers & Authorizations', abbreviation: 'Waivers' },
  { key: 'Proof of Income', abbreviation: 'POI' },
  { key: "LIC 602A - Physician's Report", abbreviation: '602' },
  { key: 'Medicine List', abbreviation: 'Meds' },
  { key: 'Change in Condition Documentation', abbreviation: 'CIC' },
  { key: 'SNF Facesheet', abbreviation: 'SNF' },
  { key: 'Eligibility Check Pending', abbreviation: 'Elig Pending' },
  { key: 'Sent to Caspio', abbreviation: 'Caspio' },
  { key: 'Room and Board/Tier Level Agreement', abbreviation: 'R&B/Tier' },
];

export type ComponentStatus = 'Completed' | 'Pending' | 'Not Applicable';

export function getComponentStatus(
  app: (Application & FormValues) | WithId<Application & FormValues>,
  componentKey: string
): ComponentStatus {
  const forms = (app as any)?.forms as any[] | undefined;
  const form = forms?.find((f) => {
    const name = String(f?.name || '').trim();
    if (name === componentKey) return true;
    // Backward compatibility with legacy naming.
    if (
      componentKey === 'Room and Board/Tier Level Agreement' &&
      (name === 'Room and Board/Tier Level Commitment' || name === 'Room and Board Commitment')
    ) {
      return true;
    }
    return false;
  });

  if (componentKey === 'Eligibility Check' || componentKey === 'Eligibility Check Pending') {
    const hasEligibilityUpload = Boolean(
      forms?.some((f) => String(f?.name || '').trim() === 'Eligibility Screenshot' && String(f?.status || '').trim() === 'Completed')
    );
    const status = String((app as any)?.calaimTrackingStatus || '').trim().toLowerCase();
    const isMemberEligible = status === 'calaim eligible';
    return hasEligibilityUpload && isMemberEligible ? 'Completed' : 'Pending';
  }
  if (componentKey === 'Authorization Already Received') {
    const isAuthReceived = Boolean(
      (app as any)?.kaiserAuthReceivedViaIls ||
      String((app as any)?.intakeType || '').trim() === 'kaiser_auth_received_via_ils' ||
      String((app as any)?.status || '').trim() === 'Authorization Received (Doc Collection)' ||
      String((app as any)?.kaiserStatus || '').trim() === 'Authorization Received (Doc Collection)'
    );
    return isAuthReceived ? 'Completed' : 'Pending';
  }
  if (componentKey === 'Sent to Caspio') {
    return (app as any)?.caspioSent ? 'Completed' : 'Pending';
  }
  if (
    componentKey === 'Change in Condition Documentation' &&
    String((app as any)?.pathway || '').trim() !== 'SNF Diversion'
  ) {
    return 'Not Applicable';
  }
  if (
    componentKey === 'SNF Facesheet' &&
    !requiresSnfFacesheet({
      pathway: (app as any)?.pathway,
      currentLocation: (app as any)?.currentLocation,
    })
  ) {
    return 'Not Applicable';
  }

  if (form?.status === 'Completed') return 'Completed';
  return 'Pending';
}

function StatusIcon({
  status,
  label,
  className,
}: {
  status: ComponentStatus;
  label: string;
  className?: string;
}) {
  const cfg =
    status === 'Completed'
      ? { Icon: CheckCircle2, color: 'text-green-600', statusLabel: 'Completed' }
      : status === 'Pending'
        ? { Icon: XCircle, color: 'text-orange-500', statusLabel: 'Pending' }
        : { Icon: Circle, color: 'text-gray-300', statusLabel: 'Not Applicable' };

  const { Icon, color, statusLabel } = cfg;

  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <div
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md border bg-muted/30 px-2 py-1',
              className
            )}
          >
            <Icon className={cn('h-3.5 w-3.5 shrink-0', color)} />
            <span className="text-[11px] font-mono text-muted-foreground whitespace-nowrap">{label}</span>
          </div>
        </TooltipTrigger>
        <TooltipContent>
          <p className="text-xs">
            {label}: {statusLabel}
          </p>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

export function ApplicationTrackerInline({
  application,
  components = TRACKED_COMPONENTS,
  className,
}: {
  application: (Application & FormValues) | WithId<Application & FormValues>;
  components?: TrackedComponent[];
  className?: string;
}) {
  return (
    <div className={cn('flex flex-wrap items-center gap-x-2 gap-y-2', className)}>
      {components.map((c) => (
        <StatusIcon
          key={c.key}
          status={getComponentStatus(application as any, c.key)}
          label={c.abbreviation}
        />
      ))}
    </div>
  );
}

