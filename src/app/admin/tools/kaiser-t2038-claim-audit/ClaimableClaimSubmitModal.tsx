'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useToast } from '@/hooks/use-toast';
import { Loader2, ChevronLeft, ChevronRight, Download, Send } from 'lucide-react';
import { CONNECTIONS_CLAIM_SUBMIT_TABLE } from '@/lib/kaiser-t2038-connections-claim-submit';
import { formatUsDate, parseDateOnly, startOfToday } from '@/lib/t2038-claims';

export type ClaimSubmitTarget = {
  clientId2: string;
  monthKey: string;
  memberName?: string;
  /** When set, modal opens read-only for this month (already pushed). */
  alreadyPushed?: boolean;
  caspioDateOfService?: string;
};

type PreviewField = { label: string; value: string };

type ClaimPreview = {
  id: string;
  clientId2: string;
  monthKey: string;
  monthLabel: string;
  dateOfService: string;
  lastDateOfService?: string;
  dosAdjustedForLastClaim?: boolean;
  memberName: string;
  blockers: string[];
  displayFields: PreviewField[];
  caspioBody: Record<string, string | number>;
  alreadyPushed?: boolean;
};

export type ClaimPushResult = {
  clientId2: string;
  monthKey: string;
  caspioPushedAt: string;
  caspioClaimPkId?: string;
  caspioDateOfService?: string;
  alreadyPushed?: boolean;
};

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  targets: ClaimSubmitTarget[];
  getIdToken: () => Promise<string>;
  /** Called after each successful Caspio push so the member grid can mark the month. */
  onPushed?: (results: ClaimPushResult[]) => void;
};

/** Fields that change per claim month — always show. Member/Connections fields show once per member. */
const PER_CLAIM_FIELDS = new Set([
  'Date_of_Service',
  'Claim_Status',
  'Total_Charges',
  'Connections_Monthly_PMPM_Rate',
  'MCO_T2038_Amount',
  'Connections_or_RCFE_Claim',
]);

function downloadTextFile(filename: string, contents: string) {
  const blob = new Blob([contents], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

/** HTML date input value (yyyy-mm-dd) from MM/DD/YYYY or Date. */
function toDateInputValue(value: string): string {
  const parsed = parseDateOnly(value);
  if (!parsed) return '';
  const y = parsed.getFullYear();
  const m = String(parsed.getMonth() + 1).padStart(2, '0');
  const d = String(parsed.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function fromDateInputValue(value: string): string {
  const match = String(value || '')
    .trim()
    .match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return '';
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return formatUsDate(date);
}

function todayInputMax(): string {
  const today = startOfToday();
  const y = today.getFullYear();
  const m = String(today.getMonth() + 1).padStart(2, '0');
  const d = String(today.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function ClaimableClaimSubmitModal({
  open,
  onOpenChange,
  targets,
  getIdToken,
  onPushed,
}: Props) {
  const { toast } = useToast();
  const [isLoading, setIsLoading] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const [isPushing, setIsPushing] = useState(false);
  const [previews, setPreviews] = useState<ClaimPreview[]>([]);
  const [index, setIndex] = useState(0);
  const [pushedIds, setPushedIds] = useState<Set<string>>(new Set());
  /** Staff-selected DOS overrides keyed by preview id (MM/DD/YYYY). */
  const [dosOverrides, setDosOverrides] = useState<Record<string, string>>({});
  const [lastEdi, setLastEdi] = useState('');
  const [showAllFields, setShowAllFields] = useState(false);
  const [allowRepushOverride, setAllowRepushOverride] = useState(false);
  const [repushOverrideReason, setRepushOverrideReason] = useState('');

  const alreadyPushedTargetKeys = useMemo(() => {
    const set = new Set<string>();
    for (const target of targets) {
      if (target.alreadyPushed) set.add(`${target.clientId2}__${target.monthKey}`);
    }
    return set;
  }, [targets]);

  // Keep the latest callbacks without re-running the preview fetch on every parent re-render.
  // The page used to pass a new getIdToken each render, which restarted "Building previews…" forever.
  const getIdTokenRef = useRef(getIdToken);
  getIdTokenRef.current = getIdToken;
  const onOpenChangeRef = useRef(onOpenChange);
  onOpenChangeRef.current = onOpenChange;
  const toastRef = useRef(toast);
  toastRef.current = toast;
  const targetsRef = useRef(targets);
  targetsRef.current = targets;
  const alreadyPushedRef = useRef(alreadyPushedTargetKeys);
  alreadyPushedRef.current = alreadyPushedTargetKeys;
  const previewRequestId = useRef(0);

  const targetsKey = useMemo(
    () =>
      targets
        .map((target) => `${target.clientId2}__${target.monthKey}__${target.alreadyPushed ? 1 : 0}`)
        .join('|'),
    [targets]
  );

  const loadPreviews = useCallback(async () => {
    const requestTargets = targetsRef.current;
    const alreadyPushedTargetKeys = alreadyPushedRef.current;
    const toast = toastRef.current;
    const onOpenChange = onOpenChangeRef.current;
    if (!requestTargets.length) {
      setPreviews([]);
      return;
    }
    const requestId = ++previewRequestId.current;
    setIsLoading(true);
    setPreviewError('');
    setLastEdi('');
    setDosOverrides({});
    setShowAllFields(false);
    setAllowRepushOverride(false);
    setRepushOverrideReason('');
    // Seed from targets that are already locked as pushed.
    const seeded = new Set<string>();
    for (const target of requestTargets) {
      if (target.alreadyPushed) seeded.add(`${target.clientId2}__${target.monthKey}`);
    }
    setPushedIds(seeded);
    try {
      const idToken = await getIdTokenRef.current();
      const response = await fetch('/api/admin/kaiser-t2038-claim-submit', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          action: 'preview',
          targets: requestTargets.map((target) => ({
            clientId2: target.clientId2,
            monthKey: target.monthKey,
          })),
        }),
      });
      const body = await response.json().catch(() => ({}));
      if (requestId !== previewRequestId.current) return;
      if (!response.ok || !body?.success) {
        throw new Error(String(body?.error || `HTTP ${response.status}`));
      }
      const mapped = (Array.isArray(body.previews) ? (body.previews as ClaimPreview[]) : []).map(
        (preview) => {
          const key = `${preview.clientId2}__${preview.monthKey}`;
          const target = requestTargets.find(
            (item) => item.clientId2 === preview.clientId2 && item.monthKey === preview.monthKey
          );
          const alreadyPushed = Boolean(target?.alreadyPushed) || alreadyPushedTargetKeys.has(key);
          const storedDos = String(target?.caspioDateOfService || '').trim();
          if (alreadyPushed && storedDos) {
            return {
              ...preview,
              alreadyPushed: true,
              dateOfService: storedDos,
              caspioBody: { ...preview.caspioBody, Date_of_Service: storedDos },
              displayFields: (preview.displayFields || []).map((field) =>
                field.label === 'Date_of_Service' ? { ...field, value: storedDos } : field
              ),
              blockers: [],
            };
          }
          return { ...preview, alreadyPushed };
        }
      );
      // Drop not-yet-pushable claims (future DOS / DOS gap) — no preview until ready.
      // Keep already-pushed rows so staff can open override.
      const list = mapped.filter(
        (preview) => preview.alreadyPushed || !(preview.blockers || []).length
      );
      const skipped = mapped.length - list.length;
      if (!list.length) {
        // Stay open and show why, instead of closing and looking like the preview failed.
        const reasons = mapped
          .flatMap((preview) => preview.blockers || [])
          .filter((reason, index, all) => all.indexOf(reason) === index)
          .slice(0, 4);
        toast({
          title: 'No claims ready to preview',
          description:
            reasons.length > 0
              ? reasons.join(' · ')
              : skipped > 0
                ? `${skipped} claim${skipped === 1 ? '' : 's'} still waiting on the one-DOS-per-month / DOS date rule.`
                : 'Nothing to preview.',
          variant: 'destructive',
        });
        setPreviews([]);
        setPreviewError(reasons.join(' · ') || 'No claims ready to preview.');
        return;
      }
      setPreviewError('');
      if (skipped > 0) {
        toast({
          title: 'Skipped not-ready claims',
          description: `${skipped} claim${skipped === 1 ? '' : 's'} excluded until DOS is on/before today and that service month has no existing claim.`,
        });
      }
      setPreviews(list);
      setPushedIds((prev) => {
        const next = new Set(prev);
        for (const preview of list) {
          if (preview.alreadyPushed) next.add(preview.id);
        }
        return next;
      });
      setIndex(0);
    } catch (err: unknown) {
      if (requestId !== previewRequestId.current) return;
      const message = String((err as { message?: string })?.message || err);
      toast({
        title: 'Could not build claim previews',
        description: message,
        variant: 'destructive',
      });
      setPreviews([]);
      setPreviewError(message);
    } finally {
      if (requestId === previewRequestId.current) setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) {
      previewRequestId.current += 1;
      setIsLoading(false);
      return;
    }
    void loadPreviews();
  }, [open, targetsKey, loadPreviews]);

  const current = previews[index] || null;
  const prev = index > 0 ? previews[index - 1] : null;
  const sameMemberAsPrev = Boolean(
    current && prev && current.clientId2 && current.clientId2 === prev.clientId2
  );
  const currentIsPushed = Boolean(
    current && (current.alreadyPushed || pushedIds.has(current.id))
  );
  const canEditDos = Boolean(current && (!currentIsPushed || allowRepushOverride));
  const effectiveDos = current
    ? String(dosOverrides[current.id] || current.dateOfService || '').trim()
    : '';
  const maxDosInput = todayInputMax();

  const visibleFields = useMemo(() => {
    if (!current) return [];
    const fields = current.displayFields || [];
    const withOverride = fields.map((field) => {
      if (field.label !== 'Date_of_Service') return field;
      return { ...field, value: effectiveDos || field.value };
    });
    if (showAllFields || !sameMemberAsPrev) return withOverride;
    return withOverride.filter((field) => PER_CLAIM_FIELDS.has(field.label));
  }, [current, effectiveDos, sameMemberAsPrev, showAllFields]);

  const setDosForCurrent = (isoDate: string) => {
    if (!current || !canEditDos) return;
    if (isoDate && isoDate > maxDosInput) {
      toast({
        title: 'Future Date_of_Service blocked',
        description: 'DOS cannot be after today for Caspio or SDS push.',
        variant: 'destructive',
      });
      return;
    }
    const us = fromDateInputValue(isoDate);
    if (!us) return;
    setDosOverrides((prevMap) => ({ ...prevMap, [current.id]: us }));
  };

  const pushCurrent = async () => {
    if (!current) return;
    if (currentIsPushed && !allowRepushOverride) {
      toast({
        title: 'Already pushed',
        description: `${current.memberName} · ${current.monthLabel} was already pushed. Enable override to push again.`,
        variant: 'destructive',
      });
      return;
    }
    if (currentIsPushed && allowRepushOverride && repushOverrideReason.trim().length < 8) {
      toast({
        title: 'Override reason required',
        description: 'Enter at least 8 characters explaining why this claim is being re-pushed.',
        variant: 'destructive',
      });
      return;
    }
    if (!currentIsPushed && current.blockers.length) {
      toast({
        title: 'Claim blocked',
        description: current.blockers.join('; '),
        variant: 'destructive',
      });
      return;
    }
    const dateOfService = effectiveDos || current.dateOfService;
    if (!dateOfService) {
      toast({
        title: 'Date_of_Service required',
        description: 'Select a Date of Service before pushing.',
        variant: 'destructive',
      });
      return;
    }
    const dosDate = parseDateOnly(dateOfService);
    if (dosDate && dosDate.getTime() > startOfToday().getTime()) {
      toast({
        title: 'Future Date_of_Service blocked',
        description: `${dateOfService} is after today — cannot push to Caspio or SDS until that date.`,
        variant: 'destructive',
      });
      return;
    }
    setIsPushing(true);
    try {
      const idToken = await getIdToken();
      const response = await fetch('/api/admin/kaiser-t2038-claim-submit', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          action: 'push',
          previewId: current.id,
          dateOfService,
          targets: [{ clientId2: current.clientId2, monthKey: current.monthKey }],
          ...(currentIsPushed && allowRepushOverride
            ? {
                allowRepushOverride: true,
                repushOverrideReason: repushOverrideReason.trim(),
              }
            : {}),
        }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body?.success) {
        const resultErrors = Array.isArray(body?.results)
          ? (body.results as Array<{ error?: string; ok?: boolean }>)
              .filter((row) => row && row.ok === false && row.error)
              .map((row) => String(row.error))
          : [];
        throw new Error(
          String(
            body?.error ||
              resultErrors[0] ||
              body?.message ||
              `Push failed (HTTP ${response.status})`
          )
        );
      }
      // Treat alreadyPushed API response as a hard lock (should not happen with new API).
      if (body.results?.[0]?.alreadyPushed && !body.results?.[0]?.ok) {
        setPushedIds((prevSet) => new Set([...prevSet, current.id]));
        toast({
          title: 'Already pushed',
          description: `${current.memberName} · ${current.monthLabel} was already in Caspio. Push is locked without override.`,
          variant: 'destructive',
        });
        return;
      }
      setPushedIds((prevSet) => new Set([...prevSet, current.id]));
      setAllowRepushOverride(false);
      setRepushOverrideReason('');
      if (body.edi) setLastEdi(String(body.edi));
      const pushResults: ClaimPushResult[] = (Array.isArray(body.results) ? body.results : [])
        .filter((row: { ok?: boolean }) => row?.ok)
        .map(
          (row: {
            clientId2: string;
            monthKey: string;
            caspioPushedAt?: string;
            pkId?: string;
            alreadyPushed?: boolean;
            caspioBody?: Record<string, string | number>;
          }) => ({
            clientId2: String(row.clientId2 || ''),
            monthKey: String(row.monthKey || ''),
            caspioPushedAt: String(row.caspioPushedAt || new Date().toISOString()),
            caspioClaimPkId: String(row.pkId || ''),
            caspioDateOfService: String(row.caspioBody?.Date_of_Service || dateOfService || ''),
            alreadyPushed: Boolean(row.alreadyPushed),
          })
        );
      if (pushResults.length) onPushed?.(pushResults);
      toast({
        title: currentIsPushed ? 'Claim re-pushed to Caspio' : 'Claim pushed to Caspio',
        description: `${current.memberName} · ${current.monthLabel} · DOS ${dateOfService} → ${CONNECTIONS_CLAIM_SUBMIT_TABLE}${
          body.results?.[0]?.pkId ? ` · PK_ID ${body.results[0].pkId}` : ''
        }. Locked unless override.`,
      });
      if (index < previews.length - 1) setIndex((value) => value + 1);
    } catch (err: unknown) {
      toast({
        title: 'Caspio push failed',
        description: String((err as { message?: string })?.message || err),
        variant: 'destructive',
      });
    } finally {
      setIsPushing(false);
    }
  };

  const downloadEdi = () => {
    if (!lastEdi) {
      toast({
        title: 'No EDI yet',
        description: 'Push at least one claim first, then download SDS 837P.',
        variant: 'destructive',
      });
      return;
    }
    downloadTextFile(`kaiser-t2038-sds-${new Date().toISOString().slice(0, 10)}.edi`, lastEdi);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="!fixed !left-1/2 !top-4 w-[calc(100vw-1rem)] max-w-xl !-translate-x-1/2 !translate-y-0 gap-0 overflow-y-auto overscroll-contain p-0 sm:rounded-lg [-webkit-overflow-scrolling:touch]"
        style={{ maxHeight: 'calc(100dvh - 2rem)' }}
      >
        <DialogHeader className="sticky top-0 z-20 border-b bg-background px-4 py-3 pr-10">
          <DialogTitle className="text-base">Claim preview → Caspio</DialogTitle>
          <DialogDescription className="text-xs">
            One claim at a time · {CONNECTIONS_CLAIM_SUBMIT_TABLE} · no future DOS · DOS ≥30 days after last claimed DOS (auth-end short gap allowed) · one DOS per calendar month (several claims can be submitted the same day)
          </DialogDescription>
        </DialogHeader>

        <div className="px-4 py-3">
          {isLoading ? (
            <div className="flex items-center gap-2 py-10 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              Building previews…
            </div>
          ) : !current ? (
            <p className="py-8 text-sm text-muted-foreground">
              {previewError || 'No claims to preview.'}
            </p>
          ) : (
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold">{current.memberName}</div>
                  <div className="text-xs text-muted-foreground">
                    {current.clientId2} · {current.monthLabel} · DOS {effectiveDos || '—'}
                    {currentIsPushed ? ' · pushed (locked)' : ''}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 w-7 p-0"
                    disabled={index <= 0}
                    onClick={() => {
                      setIndex((value) => Math.max(0, value - 1));
                      setAllowRepushOverride(false);
                      setRepushOverrideReason('');
                    }}
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </Button>
                  <span className="min-w-[3.25rem] text-center text-xs tabular-nums text-muted-foreground">
                    {index + 1}/{previews.length}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 w-7 p-0"
                    disabled={index >= previews.length - 1}
                    onClick={() => {
                      setIndex((value) => Math.min(previews.length - 1, value + 1));
                      setAllowRepushOverride(false);
                      setRepushOverrideReason('');
                    }}
                  >
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                </div>
              </div>

              {currentIsPushed ? (
                <div className="space-y-2 rounded border border-emerald-300 bg-emerald-50 px-2.5 py-2 text-xs text-emerald-950">
                  <p>
                    Already in Caspio — do not insert again. Use{' '}
                    <span className="font-medium">Already inputted → SDS batch</span> on the audit
                    page for 837P, then mark Claim Submitted + Claim_Submit_To_MCP. Push stays locked
                    unless you override (new Caspio row only).
                  </p>
                  <label className="flex items-start gap-2">
                    <Checkbox
                      checked={allowRepushOverride}
                      onCheckedChange={(value) => setAllowRepushOverride(value === true)}
                      className="mt-0.5"
                    />
                    <span>Override and allow another Caspio insert for this month</span>
                  </label>
                  {allowRepushOverride ? (
                    <Input
                      value={repushOverrideReason}
                      onChange={(event) => setRepushOverrideReason(event.target.value)}
                      placeholder="Reason for re-push (required)"
                      className="h-8 bg-white"
                    />
                  ) : null}
                </div>
              ) : null}

              {current.blockers.length > 0 && !currentIsPushed ? (
                <div className="rounded border border-rose-300 bg-rose-50 px-2.5 py-2 text-xs text-rose-950">
                  {current.blockers.join(' · ')}
                </div>
              ) : null}

              <div className="rounded border border-amber-200 bg-amber-50/80 px-2.5 py-2">
                <label className="flex flex-col gap-1.5 text-sm sm:flex-row sm:items-center sm:gap-3">
                  <span className="shrink-0 font-mono text-[12px] text-muted-foreground">
                    Date_of_Service
                  </span>
                  <Input
                    type="date"
                    className="h-8 w-full max-w-[11rem] bg-white"
                    value={toDateInputValue(effectiveDos)}
                    max={maxDosInput}
                    disabled={!canEditDos || isPushing}
                    onChange={(event) => setDosForCurrent(event.target.value)}
                  />
                  <span className="text-xs text-muted-foreground">
                    Max today ·{' '}
                    {current.lastDateOfService
                      ? `suggested ${current.dateOfService || '—'} · last claimed ${current.lastDateOfService}`
                      : `suggested ${current.dateOfService || '—'}`}
                  </span>
                </label>
              </div>

              {sameMemberAsPrev && !showAllFields ? (
                <button
                  type="button"
                  className="text-xs text-sky-800 underline-offset-2 hover:underline"
                  onClick={() => setShowAllFields(true)}
                >
                  Same member — showing DOS fields only. Show all fields
                </button>
              ) : sameMemberAsPrev && showAllFields ? (
                <button
                  type="button"
                  className="text-xs text-muted-foreground underline-offset-2 hover:underline"
                  onClick={() => setShowAllFields(false)}
                >
                  Hide repeated member fields
                </button>
              ) : null}

              <div className="rounded border bg-white">
                {visibleFields.map((field) => (
                  <div
                    key={`${current.id}-${field.label}`}
                    className={`flex items-baseline gap-3 border-t px-2.5 py-1.5 text-sm first:border-t-0 ${
                      field.label === 'Date_of_Service' ? 'bg-amber-50/80' : ''
                    }`}
                  >
                    <span className="w-40 shrink-0 font-mono text-[12px] text-muted-foreground sm:w-52">
                      {field.label}
                    </span>
                    <span className="min-w-0 flex-1 break-words font-medium">
                      {field.label === 'Claim_Status' && !field.value ? '(blank)' : field.value || '—'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <DialogFooter className="sticky bottom-0 z-20 flex-row flex-wrap gap-2 border-t bg-background px-4 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] shadow-[0_-4px_12px_rgba(0,0,0,0.06)] sm:justify-between">
          <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
            Close
          </Button>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button type="button" variant="outline" size="sm" disabled={!lastEdi} onClick={downloadEdi}>
              <Download className="mr-1.5 h-3.5 w-3.5" />
              SDS EDI
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={
                !current ||
                isLoading ||
                isPushing ||
                (currentIsPushed && !allowRepushOverride) ||
                (currentIsPushed &&
                  allowRepushOverride &&
                  repushOverrideReason.trim().length < 8) ||
                (!currentIsPushed && current.blockers.length > 0) ||
                !effectiveDos
              }
              onClick={() => void pushCurrent()}
            >
              {isPushing ? (
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="mr-1.5 h-3.5 w-3.5" />
              )}
              {currentIsPushed
                ? allowRepushOverride
                  ? 'Override & push'
                  : 'Already pushed'
                : 'Push this claim'}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
