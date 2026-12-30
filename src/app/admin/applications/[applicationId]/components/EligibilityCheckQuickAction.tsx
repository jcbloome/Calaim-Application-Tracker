'use client';

import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { CheckCircle2, Loader2, RotateCcw } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { QaDoneMeta, QaFrontCheck, toMillisSafe } from './shared';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { cn } from '@/lib/utils';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@/components/ui/select';
import {
  buildEligibilityIneligibilityExplanation,
  composeEligibilityNoteMessage,
  normalizeNotEligibleReason,
  resolveEligibilityNoteText,
  notEligibleReasonSelectOptions,
  type PathwayRequirement,
} from './application-status-config';
import { Textarea } from '@/components/ui/textarea';
import { format } from 'date-fns';
import { Checkbox } from '@/components/ui/checkbox';
import { StatusIndicator } from './StaffApplicationTracker';
import { type Application, type FormStatus } from '@/lib/definitions';
import { type Dispatch, type SetStateAction, type JSX, useEffect, useMemo, useState } from 'react';
import { type KaiserRegion } from '@/lib/kaiser-region';
import { getHealthNetTransitionBadgeText, isFormerlyHealthNet } from '@/lib/formerly-health-net';
import {
  type CommunicationNoteLogEntry,
  type EligibilityScreenshotUpload,
} from './application-detail-types';
import {
  MCP_ADDRESS_HINT,
  mcpMemberAddressToNormalHousingFields,
  resolveMcpMemberAddress,
} from '@/lib/mcp-member-address';
import { useToast } from '@/hooks/use-toast';

export type McpNormalHousingFields = {
  normalHousingName: string;
  normalHousingStreet: string;
  normalHousingCity: string;
  normalHousingState: string;
  normalHousingZip: string;
};

export interface EligibilityCheckQuickActionProps {
  isCalaimEligible: boolean;
  isCalaimNotEligible: boolean;
  isCalaimPending: boolean;
  eligibilityCompleted: boolean;
  application: Application;
  memberNameDisplay: string;
  memberMrnDisplay: string;
  healthPlanDisplay: string;
  pathwayDisplay: string;
  memberCountyDisplay: string;
  kaiserRegionDisplay: "" | "—" | KaiserRegion;
  memberDobDisplay: string;
  isUpdatingTracking: boolean;
  updateTrackingStatus: (status: string) => Promise<void>;
  hasEligibilityUploadEvidence: boolean;
  setApplication: Dispatch<SetStateAction<Application | null>>;
  updateNotEligibleFlags: (updates: { calaimNotEligibleSwitchingProviders?: boolean | undefined; calaimNotEligibleHasSoc?: boolean | undefined; calaimNotEligibleOutOfCounty?: boolean | undefined; calaimNotEligibleOther?: boolean | undefined; calaimNotEligibleReason?: string | undefined; calaimNotEligibleOtherReason?: string | undefined; }) => Promise<void>;
  eligibilityTemplateSelection: string;
  setEligibilityTemplateSelection: Dispatch<SetStateAction<string>>;
  applyEligibilityTemplate: (templateKey: string) => Promise<void>;
  updateTrackingReason: (reason: string) => Promise<void>;
  latestEligibilitySuccessNote: CommunicationNoteLogEntry | undefined;
  eligibilityNoteSendStatus: { state: "success" | "failed" | "blocked_duplicate" | "idle" | "sending"; message: string; atIso?: string | undefined; };
  isEligibilityDraftDuplicate: boolean;
  selectableEligibilityScreenshots: EligibilityScreenshotUpload[];
  setSelectedEligibilityScreenshotIds: Dispatch<SetStateAction<string[]>>;
  selectedEligibilityScreenshotIds: string[];
  sendEligibilityNote: () => Promise<void>;
  isSendingEligibilityNote: boolean;
  eligibilityNoteRecipient: 'submitter' | 'primary' | 'both';
  setEligibilityNoteRecipient: Dispatch<SetStateAction<'submitter' | 'primary' | 'both'>>;
  eligibilitySubmitterEmail: string;
  eligibilityPrimaryEmail: string;
  eligibilitySubmitterName: string;
  eligibilityPrimaryName: string;
  eligibilityNoteStaffName: string;
  eligibilityNoteStaffTitle: string;
  eligibilityNoteStaffEmail: string;
  eligibilityRequirements: PathwayRequirement[];
  resetEligibilityUploads: () => Promise<void>;
  isResettingEligibilityUploads: boolean;
  hasEligibilityUploadsToReset: boolean;
  formStatusMap: Map<string, FormStatus>;
  getFormAction: (req: PathwayRequirement) => JSX.Element | null;
  /** Kaiser: staff enter/confirm MCP Address for Member when finishing eligibility (if not on MIF). */
  showMcpNormalHousingFields?: boolean;
  saveMcpNormalHousing?: (
    fields: McpNormalHousingFields,
    options?: { silent?: boolean }
  ) => Promise<boolean>;
  isSavingMcpNormalHousing?: boolean;
}

/**
 * Prefill MCP Address for Member from saved Normal_Housing_* or MIF / create-app
 * residential snapshot. Staff confirm or correct during Kaiser portal eligibility.
 */
function readMcpHousingFromApplication(application: Application | null | undefined): McpNormalHousingFields {
  return mcpMemberAddressToNormalHousingFields(
    resolveMcpMemberAddress((application || {}) as Record<string, unknown>)
  );
}

export function EligibilityCheckQuickAction({
  isCalaimEligible,
  isCalaimNotEligible,
  isCalaimPending,
  eligibilityCompleted,
  application,
  memberNameDisplay,
  memberMrnDisplay,
  healthPlanDisplay,
  pathwayDisplay,
  memberCountyDisplay,
  kaiserRegionDisplay,
  memberDobDisplay,
  isUpdatingTracking,
  updateTrackingStatus,
  hasEligibilityUploadEvidence,
  setApplication,
  updateNotEligibleFlags,
  eligibilityTemplateSelection,
  setEligibilityTemplateSelection,
  applyEligibilityTemplate,
  updateTrackingReason,
  latestEligibilitySuccessNote,
  eligibilityNoteSendStatus,
  isEligibilityDraftDuplicate,
  selectableEligibilityScreenshots,
  setSelectedEligibilityScreenshotIds,
  selectedEligibilityScreenshotIds,
  sendEligibilityNote,
  isSendingEligibilityNote,
  eligibilityNoteRecipient,
  setEligibilityNoteRecipient,
  eligibilitySubmitterEmail,
  eligibilityPrimaryEmail,
  eligibilitySubmitterName,
  eligibilityPrimaryName,
  eligibilityNoteStaffName,
  eligibilityNoteStaffTitle,
  eligibilityNoteStaffEmail,
  eligibilityRequirements,
  resetEligibilityUploads,
  isResettingEligibilityUploads,
  hasEligibilityUploadsToReset,
  formStatusMap,
  getFormAction,
  showMcpNormalHousingFields = false,
  saveMcpNormalHousing,
  isSavingMcpNormalHousing = false,
}: EligibilityCheckQuickActionProps) {
  const { toast } = useToast();
  const seededHousing = useMemo(
    // State is pre-filled with CA (Kaiser CalAIM members are California residents; the save also defaults to CA).
    // A blank state used to leave the greyed "CA" placeholder looking filled while Save stayed disabled.
    () => {
      const seeded = readMcpHousingFromApplication(application);
      return { ...seeded, normalHousingState: seeded.normalHousingState.trim() || 'CA' };
    },
    // Re-seed when application housing fields change (e.g. after save / reload / MIF hydrate).
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      application?.id,
      (application as any)?.normalHousingName,
      (application as any)?.normalHousingStreet,
      (application as any)?.normalHousingCity,
      (application as any)?.normalHousingState,
      (application as any)?.normalHousingZip,
      (application as any)?.mcpNormalHousingSavedAt,
      (application as any)?.customaryAddress,
      (application as any)?.memberCustomaryAddress,
      (application as any)?.memberResidentialAddress,
      (application as any)?.memberAddress,
    ]
  );
  const [mcpHousing, setMcpHousing] = useState<McpNormalHousingFields>(seededHousing);
  const [isFinishingEligibility, setIsFinishingEligibility] = useState(false);
  useEffect(() => {
    setMcpHousing(seededHousing);
  }, [seededHousing]);
  // Street/city/state/ZIP required. Setting name is not collected here — Kaiser eligibility does not show it.
  const mcpHousingComplete = Boolean(
    mcpHousing.normalHousingStreet.trim() &&
      mcpHousing.normalHousingCity.trim() &&
      (mcpHousing.normalHousingState.trim() || 'CA') &&
      mcpHousing.normalHousingZip.trim()
  );
  /** CalAIM Eligible requires MCP Address when this Kaiser eligibility panel is shown. */
  const mcpRequiredToMarkEligible = showMcpNormalHousingFields;
  const canMarkEligible =
    hasEligibilityUploadEvidence &&
    (!mcpRequiredToMarkEligible || mcpHousingComplete) &&
    !isUpdatingTracking &&
    !isSavingMcpNormalHousing &&
    !isFinishingEligibility;

  const handleEligibilityStatusChange = async (status: string) => {
    const markingEligible = status === 'CalAIM Eligible';
    if (markingEligible && mcpRequiredToMarkEligible) {
      if (!mcpHousingComplete) {
        toast({
          variant: 'destructive',
          title: 'MCP Address for Member required',
          description:
            'If the address is not on the MIF, enter street, city, state, and ZIP from the Kaiser portal before marking CalAIM Eligible.',
        });
        return;
      }
      if (saveMcpNormalHousing) {
        setIsFinishingEligibility(true);
        try {
          const saved = await saveMcpNormalHousing(mcpHousing, { silent: true });
          if (!saved) {
            toast({
              variant: 'destructive',
              title: 'Could not save MCP address',
              description: 'Fix the address fields, then mark CalAIM Eligible again.',
            });
            return;
          }
        } finally {
          setIsFinishingEligibility(false);
        }
      }
    }
    await updateTrackingStatus(status);
  };

  return (
    <div className="order-[1]">
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" className="qa-trigger">
          {eligibilityCompleted || isCalaimEligible || isCalaimNotEligible ? (
            <QaFrontCheck done />
          ) : (
            <CheckCircle2 className="h-4 w-4" />
          )}
          <span className="qa-label">1. Eligibility check & uploads</span>
          <span className="ml-auto inline-flex shrink-0 items-center gap-1.5">
            {isCalaimEligible ? (
              <Badge className="border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-50">
                Eligible
              </Badge>
            ) : isCalaimNotEligible ? (
              <Badge className="border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-50">
                Not Eligible
              </Badge>
            ) : isCalaimPending ? (
              <Badge className="border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-50">
                Pending
              </Badge>
            ) : null}
            <QaDoneMeta
              done={eligibilityCompleted || isCalaimEligible || isCalaimNotEligible}
              atMs={toMillisSafe((application as any)?.lastEligibilityCheckAt) || undefined}
              showIcon={false}
            />
          </span>
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-3xl max-h-[85vh] overflow-auto">
        <DialogHeader>
          <DialogTitle>Eligibility check</DialogTitle>
          <DialogDescription>
            Track CalAIM eligibility status and supporting uploads.
            {showMcpNormalHousingFields
              ? ' Confirm or enter MCP Address for Member below (from MIF when present, otherwise from the Kaiser portal) before marking CalAIM Eligible.'
              : ''}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="rounded-md border bg-muted/30 p-3 text-sm">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div>
                <span className="font-medium">Member:</span>{' '}
                {memberNameDisplay}
              </div>
              <div>
                <span className="font-medium">MRN:</span>{' '}
                {memberMrnDisplay}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span>
                  <span className="font-medium">Health Plan:</span>{' '}
                  {healthPlanDisplay}
                </span>
                {isFormerlyHealthNet(application as any) ? (
                  <Badge variant="outline" className="bg-violet-50 border-violet-200 text-violet-900 text-[10px]">
                    {getHealthNetTransitionBadgeText(application as any)}
                  </Badge>
                ) : null}
              </div>
              <div>
                <span className="font-medium">Pathway:</span>{' '}
                {pathwayDisplay}
              </div>
              <div>
                <span className="font-medium">County:</span>{' '}
                {memberCountyDisplay}
              </div>
              {kaiserRegionDisplay ? (
                <div>
                  <span className="font-medium">Kaiser Region:</span>{' '}
                  {kaiserRegionDisplay}
                </div>
              ) : null}
              <div>
                <span className="font-medium">DOB:</span>{' '}
                {memberDobDisplay}
              </div>
            </div>
          </div>

          {showMcpNormalHousingFields ? (
            <div className="space-y-3 rounded-md border border-sky-200 bg-sky-50/50 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-sm font-medium text-sky-950">
                    MCP Address for Member
                  </div>
                  <p className="text-xs text-sky-900/80">
                    {MCP_ADDRESS_HINT} Prefills from MIF when available. If blank, enter street / city / state / ZIP from
                    the Kaiser portal as part of finishing this eligibility check. Required to mark
                    CalAIM Eligible. Maps to Caspio <span className="font-mono">Normal_Housing_*</span>.
                  </p>
                </div>
                <Badge
                  variant="outline"
                  className={
                    mcpHousingComplete
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                      : 'border-amber-300 bg-amber-50 text-amber-900'
                  }
                >
                  {mcpHousingComplete
                    ? 'Ready — can mark Eligible'
                    : 'Required before CalAIM Eligible'}
                </Badge>
              </div>
              {!mcpHousingComplete ? (
                <p className="rounded-md border border-amber-200 bg-amber-50 px-2.5 py-2 text-xs text-amber-950">
                  No MIF member address on this application. Enter the address from the Kaiser portal
                  here, then mark CalAIM Eligible (it will save with the eligibility decision).
                </p>
              ) : null}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1 sm:col-span-2">
                  <Label htmlFor="mcp-normal-housing-street">Address</Label>
                  <Input
                    id="mcp-normal-housing-street"
                    value={mcpHousing.normalHousingStreet}
                    onChange={(event) =>
                      setMcpHousing((prev) => ({
                        ...prev,
                        normalHousingStreet: event.target.value,
                      }))
                    }
                    disabled={isSavingMcpNormalHousing}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="mcp-normal-housing-city">City</Label>
                  <Input
                    id="mcp-normal-housing-city"
                    value={mcpHousing.normalHousingCity}
                    onChange={(event) =>
                      setMcpHousing((prev) => ({
                        ...prev,
                        normalHousingCity: event.target.value,
                      }))
                    }
                    disabled={isSavingMcpNormalHousing}
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label htmlFor="mcp-normal-housing-state">State</Label>
                    <Input
                      id="mcp-normal-housing-state"
                      value={mcpHousing.normalHousingState}
                      onChange={(event) =>
                        setMcpHousing((prev) => ({
                          ...prev,
                          normalHousingState: event.target.value.toUpperCase(),
                        }))
                      }
                      maxLength={2}
                      disabled={isSavingMcpNormalHousing}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="mcp-normal-housing-zip">Zip</Label>
                    <Input
                      id="mcp-normal-housing-zip"
                      value={mcpHousing.normalHousingZip}
                      onChange={(event) =>
                        setMcpHousing((prev) => ({
                          ...prev,
                          normalHousingZip: event.target.value,
                        }))
                      }
                      disabled={isSavingMcpNormalHousing}
                    />
                  </div>
                </div>
              </div>
              <Button
                type="button"
                size="sm"
                disabled={isSavingMcpNormalHousing || !saveMcpNormalHousing || !mcpHousingComplete}
                onClick={() => void saveMcpNormalHousing?.(mcpHousing)}
              >
                {isSavingMcpNormalHousing ? (
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                ) : null}
                Save MCP address
              </Button>
            </div>
          ) : null}

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <label className="text-sm font-medium">CalAIM Status</label>
              {(isUpdatingTracking || isFinishingEligibility) && (
                <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
              )}
            </div>
            <RadioGroup
              value={(application as any)?.calaimTrackingStatus || ''}
              onValueChange={(value) => void handleEligibilityStatusChange(value)}
              disabled={
                isUpdatingTracking ||
                isFinishingEligibility ||
                isSavingMcpNormalHousing ||
                !hasEligibilityUploadEvidence
              }
              className="grid grid-cols-1 gap-2 sm:grid-cols-2"
            >
              <label
                htmlFor="calaim-status-eligible"
                className={cn(
                  'flex cursor-pointer items-center gap-3 rounded-md border p-3',
                  (application as any)?.calaimTrackingStatus === 'CalAIM Eligible' && 'border-emerald-400 bg-emerald-50',
                  !canMarkEligible && 'cursor-not-allowed opacity-60'
                )}
              >
                <RadioGroupItem
                  id="calaim-status-eligible"
                  value="CalAIM Eligible"
                  disabled={!canMarkEligible}
                />
                <span className="text-sm font-medium">CalAIM Eligible</span>
              </label>
              <label
                htmlFor="calaim-status-not-eligible"
                className={cn(
                  'flex cursor-pointer items-center gap-3 rounded-md border p-3',
                  (application as any)?.calaimTrackingStatus === 'Not CalAIM Eligible' && 'border-amber-400 bg-amber-50',
                  (isUpdatingTracking ||
                    isFinishingEligibility ||
                    isSavingMcpNormalHousing ||
                    !hasEligibilityUploadEvidence) &&
                    'cursor-not-allowed opacity-60'
                )}
              >
                <RadioGroupItem id="calaim-status-not-eligible" value="Not CalAIM Eligible" />
                <span className="text-sm font-medium">Not CalAIM Eligible</span>
              </label>
            </RadioGroup>
            {!hasEligibilityUploadEvidence ? (
              <p className="text-xs text-muted-foreground">
                Upload eligibility evidence first, then check off Eligible or Not Eligible.
              </p>
            ) : null}
            {hasEligibilityUploadEvidence &&
            mcpRequiredToMarkEligible &&
            !mcpHousingComplete ? (
              <p className="text-xs text-amber-900">
                Enter MCP Address for Member above (from the Kaiser portal if not on MIF) before
                marking CalAIM Eligible.
              </p>
            ) : null}

            <div className="space-y-2">
              <Label className="text-sm font-medium">Reason</Label>
              <Select
                value={normalizeNotEligibleReason((application as any)?.calaimNotEligibleReason)}
                onValueChange={(value) => {
                  const nextReason = normalizeNotEligibleReason(value);
                  const nextFlags = {
                    calaimNotEligibleSwitchingProviders: nextReason === 'Switching Providers by end of Month',
                    calaimNotEligibleHasSoc: nextReason === 'Has SOC',
                    calaimNotEligibleOutOfCounty: nextReason === 'Not in our contracted CalAIM County',
                    calaimNotEligibleOther: nextReason === 'Other',
                    calaimNotEligibleReason: nextReason,
                    calaimNotEligibleOtherReason:
                      nextReason === 'Other' ? (application as any)?.calaimNotEligibleOtherReason || '' : '',
                  };
                  setApplication((prev) => (prev ? { ...prev, ...nextFlags } : null));
                  updateNotEligibleFlags(nextFlags);
                }}
                disabled={isUpdatingTracking || (application as any)?.calaimTrackingStatus !== 'Not CalAIM Eligible'}
              >
                <SelectTrigger className="h-auto min-h-10 w-full whitespace-normal py-2 text-left">
                  <SelectValue placeholder="Select a reason" />
                </SelectTrigger>
                <SelectContent>
                  {notEligibleReasonSelectOptions((application as any)?.calaimNotEligibleReason).map((option) => (
                    <SelectItem key={option} value={option} className="whitespace-normal">
                      {option}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {(application as any)?.calaimTrackingStatus !== 'Not CalAIM Eligible' ? (
                <p className="text-xs text-muted-foreground">
                  Reason fields are available when CalAIM Status is set to Not CalAIM Eligible.
                </p>
              ) : null}
              {(application as any)?.calaimNotEligibleReason === 'Other' && (
                <Textarea
                  id="not-eligible-other-reason"
                  rows={2}
                  placeholder="Describe the reason..."
                  value={(application as any)?.calaimNotEligibleOtherReason || ''}
                  onChange={(event) => {
                    const nextValue = event.target.value;
                    setApplication((prev) => (prev ? { ...prev, calaimNotEligibleOtherReason: nextValue } : null));
                  }}
                  onBlur={(event) =>
                    updateNotEligibleFlags({ calaimNotEligibleOtherReason: event.target.value })
                  }
                  disabled={isUpdatingTracking || (application as any)?.calaimTrackingStatus !== 'Not CalAIM Eligible'}
                />
              )}
              <div className="space-y-2 pt-2">
                <Label className="text-sm font-medium">Note to Member (optional)</Label>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
                  <Select
                    value={eligibilityTemplateSelection}
                    onValueChange={(value) => setEligibilityTemplateSelection(value)}
                    disabled={isUpdatingTracking}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Choose a template (optional)" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">No template</SelectItem>
                      <SelectItem value="no-medi-cal-assigned-plan">
                        Generic: No Medi-Cal assigned with plan
                      </SelectItem>
                    </SelectContent>
                  </Select>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => void applyEligibilityTemplate(eligibilityTemplateSelection)}
                    disabled={isUpdatingTracking || eligibilityTemplateSelection === 'none'}
                  >
                    Use Template
                  </Button>
                </div>
                <Textarea
                  rows={3}
                  placeholder="Add a message that explains the eligibility outcome..."
                  value={(application as any)?.calaimTrackingReason || ''}
                  onChange={(event) => {
                    const nextValue = event.target.value;
                    setApplication((prev) => (prev ? { ...prev, calaimTrackingReason: nextValue } : null));
                  }}
                  onBlur={(event) => updateTrackingReason(event.target.value)}
                  disabled={isUpdatingTracking}
                />
                {latestEligibilitySuccessNote ? (
                  <div className="rounded-md border bg-muted/20 p-2 text-xs text-muted-foreground">
                    Last sent:{' '}
                    {(() => {
                      try {
                        const d = new Date(latestEligibilitySuccessNote.createdAtIso || '');
                        return Number.isNaN(d.getTime()) ? 'recently' : format(d, 'MMM d, yyyy h:mm a');
                      } catch {
                        return 'recently';
                      }
                    })()}
                    {latestEligibilitySuccessNote.recipientEmail
                      ? ` to ${latestEligibilitySuccessNote.recipientEmail}`
                      : ''}
                  </div>
                ) : null}
                {eligibilityNoteSendStatus.state !== 'idle' ? (
                  <div
                    className={cn(
                      'rounded-md border p-2 text-xs',
                      eligibilityNoteSendStatus.state === 'success'
                        ? 'border-green-200 bg-green-50 text-green-800'
                        : eligibilityNoteSendStatus.state === 'sending'
                          ? 'border-blue-200 bg-blue-50 text-blue-800'
                          : eligibilityNoteSendStatus.state === 'blocked_duplicate'
                            ? 'border-amber-200 bg-amber-50 text-amber-800'
                            : 'border-red-200 bg-red-50 text-red-800'
                    )}
                  >
                    {eligibilityNoteSendStatus.message}
                    {eligibilityNoteSendStatus.atIso
                      ? ` (${format(new Date(eligibilityNoteSendStatus.atIso), 'MMM d, h:mm a')})`
                      : ''}
                  </div>
                ) : null}
                {isEligibilityDraftDuplicate ? (
                  <div className="rounded-md border border-amber-200 bg-amber-50 p-2 text-xs text-amber-800">
                    This draft matches the last sent note. Sending is blocked until you change the content.
                  </div>
                ) : null}
                {selectableEligibilityScreenshots.length > 0 ? (
                  <div className="space-y-2 rounded-md border p-3">
                    <div className="flex items-center justify-between gap-2">
                      <Label className="text-xs font-medium">Screenshots to include in email</Label>
                      <div className="flex items-center gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-7 px-2 text-xs"
                          onClick={() =>
                            setSelectedEligibilityScreenshotIds(
                              selectableEligibilityScreenshots.map((upload) => upload.id)
                            )
                          }
                        >
                          Select All
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-7 px-2 text-xs"
                          onClick={() => setSelectedEligibilityScreenshotIds([])}
                        >
                          Clear
                        </Button>
                      </div>
                    </div>
                    <div className="space-y-2">
                      {selectableEligibilityScreenshots.map((upload) => {
                        const checked = selectedEligibilityScreenshotIds.includes(upload.id);
                        return (
                          <label
                            key={upload.id}
                            className="flex items-start gap-2 rounded-md border bg-muted/20 p-2 text-xs"
                          >
                            <Checkbox
                              checked={checked}
                              onCheckedChange={(next) => {
                                const shouldCheck = next === true;
                                setSelectedEligibilityScreenshotIds((prev) => {
                                  if (shouldCheck) {
                                    if (prev.includes(upload.id)) return prev;
                                    return [...prev, upload.id];
                                  }
                                  return prev.filter((id) => id !== upload.id);
                                });
                              }}
                            />
                            <span className="min-w-0 truncate" title={upload.fileName}>
                              {upload.fileName}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Selected screenshots are appended as links in the note email.
                    </p>
                  </div>
                ) : null}
                <div className="space-y-2 rounded-md border bg-slate-50 p-3">
                  <div className="text-xs font-medium text-foreground">Send note to</div>
                  <label className="flex items-start gap-2 text-xs">
                    <input
                      type="radio"
                      name="eligibility-note-recipient"
                      className="mt-0.5"
                      checked={eligibilityNoteRecipient === 'submitter'}
                      disabled={!eligibilitySubmitterEmail || isSendingEligibilityNote}
                      onChange={() => setEligibilityNoteRecipient('submitter')}
                    />
                    <span>
                      <span className="font-medium">User submitting document — {eligibilitySubmitterName}</span>
                      <span className="block text-muted-foreground">
                        {eligibilitySubmitterEmail || 'No valid submitter email on file'}
                      </span>
                    </span>
                  </label>
                  <label className="flex items-start gap-2 text-xs">
                    <input
                      type="radio"
                      name="eligibility-note-recipient"
                      className="mt-0.5"
                      checked={eligibilityNoteRecipient === 'primary'}
                      disabled={!eligibilityPrimaryEmail || isSendingEligibilityNote}
                      onChange={() => setEligibilityNoteRecipient('primary')}
                    />
                    <span>
                      <span className="font-medium">Primary contact — {eligibilityPrimaryName}</span>
                      <span className="block text-muted-foreground">
                        {eligibilityPrimaryEmail || 'No valid primary contact email on file'}
                      </span>
                    </span>
                  </label>
                  <label className="flex items-start gap-2 text-xs">
                    <input
                      type="radio"
                      name="eligibility-note-recipient"
                      className="mt-0.5"
                      checked={eligibilityNoteRecipient === 'both'}
                      disabled={
                        !eligibilitySubmitterEmail ||
                        !eligibilityPrimaryEmail ||
                        isSendingEligibilityNote
                      }
                      onChange={() => setEligibilityNoteRecipient('both')}
                    />
                    <span>
                      <span className="font-medium">Both</span>
                      <span className="block text-muted-foreground">
                        {eligibilitySubmitterEmail && eligibilityPrimaryEmail
                          ? eligibilitySubmitterEmail.toLowerCase() === eligibilityPrimaryEmail.toLowerCase()
                            ? 'Submitter and primary contact use the same email'
                            : `${eligibilitySubmitterEmail} and ${eligibilityPrimaryEmail}`
                          : 'Both emails are required to send to both'}
                      </span>
                    </span>
                  </label>
                </div>
                {(() => {
                  const isNotEligible =
                    String((application as any)?.calaimTrackingStatus || '').trim() === 'Not CalAIM Eligible';
                  const notEligibleReason = normalizeNotEligibleReason(
                    (application as any)?.calaimNotEligibleReason
                  );
                  const explanation = isNotEligible
                    ? buildEligibilityIneligibilityExplanation({
                        reason: notEligibleReason,
                        otherReason: (application as any)?.calaimNotEligibleOtherReason,
                        templateKey: eligibilityTemplateSelection,
                        healthPlan: application?.healthPlan,
                      })
                    : '';
                  const note = resolveEligibilityNoteText(
                    (application as any)?.calaimTrackingReason,
                    explanation
                  );
                  const screenshots = selectableEligibilityScreenshots
                    .filter((upload) => selectedEligibilityScreenshotIds.includes(upload.id))
                    .map((upload) => ({
                      fileName: String(upload.fileName || 'Eligibility screenshot').trim() || 'Eligibility screenshot',
                      url: String(upload.downloadURL || '').trim(),
                    }))
                    .filter((upload) => Boolean(upload.url));
                  const previewMessage = composeEligibilityNoteMessage({
                    note,
                    screenshots,
                  });
                  const memberName = `${String(application?.memberFirstName || '').trim()} ${String(
                    application?.memberLastName || ''
                  ).trim()}`.trim();
                  const subject = `${isNotEligible ? 'CalAIM Ineligibility Notice' : 'CalAIM Eligibility Update'}${
                    memberName ? ` for ${memberName}` : ''
                  }`;
                  const greetingName =
                    eligibilityNoteRecipient === 'primary'
                      ? eligibilityPrimaryName || 'there'
                      : eligibilityNoteRecipient === 'both'
                        ? 'there'
                        : eligibilitySubmitterName || 'there';
                  const toEmail =
                    eligibilityNoteRecipient === 'primary'
                      ? eligibilityPrimaryEmail
                      : eligibilitySubmitterEmail;
                  const ccEmail =
                    eligibilityNoteRecipient === 'both' &&
                    eligibilityPrimaryEmail &&
                    eligibilityPrimaryEmail.toLowerCase() !== eligibilitySubmitterEmail.toLowerCase()
                      ? eligibilityPrimaryEmail
                      : '';
                  return (
                    <div className="space-y-2 rounded-md border bg-white p-3 text-xs">
                      <div className="font-medium text-foreground">Note preview</div>
                      <div>
                        <span className="font-medium">To:</span> {toEmail || 'No recipient selected'}
                      </div>
                      {ccEmail ? (
                        <div>
                          <span className="font-medium">Cc:</span> {ccEmail}
                        </div>
                      ) : null}
                      <div>
                        <span className="font-medium">Subject:</span> {subject}
                      </div>
                      <div className="space-y-2 rounded-md border bg-slate-50 p-2 text-foreground">
                        {previewMessage ? (
                          <>
                            <div>An Update on Your CalAIM Application</div>
                            <div>Dear {greetingName},</div>
                            <div>This email is to inform you that your CalAIM application has been updated.</div>
                            {note ? <div className="whitespace-pre-wrap">{note}</div> : null}
                            {screenshots.length > 0 ? (
                              <div className="space-y-1">
                                <div className="font-medium">Eligibility screenshots:</div>
                                {screenshots.map((item) => (
                                  <a
                                    key={`${item.fileName}-${item.url}`}
                                    href={item.url}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="block text-sky-700 underline"
                                  >
                                    {item.fileName}
                                  </a>
                                ))}
                              </div>
                            ) : null}
                            <div>
                              {eligibilityNoteStaffTitle ? <div>{eligibilityNoteStaffTitle}</div> : null}
                              <div>{eligibilityNoteStaffEmail}</div>
                              <div>connectcalaim.com</div>
                            </div>
                          </>
                        ) : (
                          'Add a note or select why the member is not eligible to preview the email.'
                        )}
                      </div>
                    </div>
                  );
                })()}
                <Button
                  variant="outline"
                  className="w-full"
                  onClick={sendEligibilityNote}
                  disabled={
                    isSendingEligibilityNote ||
                    isEligibilityDraftDuplicate ||
                    (eligibilityNoteRecipient === 'submitter' && !eligibilitySubmitterEmail) ||
                    (eligibilityNoteRecipient === 'primary' && !eligibilityPrimaryEmail) ||
                    (eligibilityNoteRecipient === 'both' && (!eligibilitySubmitterEmail || !eligibilityPrimaryEmail))
                  }
                >
                  {isSendingEligibilityNote ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Sending Note...
                    </>
                  ) : eligibilityNoteRecipient === 'primary' ? (
                    'Send Note to Primary Contact'
                  ) : eligibilityNoteRecipient === 'both' ? (
                    'Send Note to Both'
                  ) : (
                    'Send Note to User Submitting Document'
                  )}
                </Button>
              </div>
            </div>
          </div>

          {eligibilityRequirements.length > 0 && (
            <div className="space-y-3 border-t pt-4">
              <div className="flex items-center justify-between gap-2">
                <Label className="text-sm font-medium">Eligibility Uploads</Label>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void resetEligibilityUploads()}
                  disabled={isResettingEligibilityUploads || !hasEligibilityUploadsToReset}
                >
                  {isResettingEligibilityUploads ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Resetting...
                    </>
                  ) : (
                    <>
                      <RotateCcw className="mr-2 h-4 w-4" />
                      Delete All / Start Over
                    </>
                  )}
                </Button>
              </div>
              <div className="space-y-3">
                {eligibilityRequirements.map((req) => {
                  const formInfo = formStatusMap.get(req.title);
                  const status = formInfo?.status || 'Pending';
                  return (
                    <div key={req.id} className="rounded-md border p-3 space-y-3">
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <div className="text-sm font-medium">{req.title}</div>
                          <StatusIndicator status={status} />
                        </div>
                        <p className="text-xs text-muted-foreground">{req.description}</p>
                      </div>
                      {getFormAction(req)}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
    </div>
  );
}
