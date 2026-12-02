'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { format } from 'date-fns';
import { ChevronDown, ChevronRight, CloudDownload, Download, Loader2, RefreshCw, Save, X } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { useToast } from '@/hooks/use-toast';
import {
  isAuthorizationOnHoldCalaimStatus,
  isMemberDiedCalaimStatus,
  type BatchEligibilityMember,
} from '@/lib/batch-eligibility';
import {
  DEFAULT_EDI_270_SETTINGS,
  build270,
  edi270Problems,
  missingEdiSettings,
  payerIdForMember,
  type Edi270Settings,
} from '@/lib/x12-270';
import { EligibilityResultsCard } from './eligibility-results-card';

type TextSettingKey = Exclude<
  {
    [K in keyof Edi270Settings]-?: Edi270Settings[K] extends string ? K : never;
  }[keyof Edi270Settings],
  'usage' | 'memberIdSource' | 'updatedAtIso' | 'updatedByEmail'
>;

const SETTING_FIELDS: Array<{ key: TextSettingKey; label: string; hint?: string; required?: boolean }> = [
  { key: 'senderId', label: 'Sender / submitter ID (ISA06)', hint: 'Assigned to us by Smart Data Solutions', required: true },
  { key: 'senderQualifier', label: 'Sender ID qualifier (ISA05)', hint: 'Usually ZZ' },
  { key: 'receiverId', label: 'Receiver ID (ISA08)', hint: "Smart Data Solutions' ID from their companion guide", required: true },
  { key: 'receiverQualifier', label: 'Receiver ID qualifier (ISA07)', hint: 'Usually ZZ' },
  { key: 'gsSenderId', label: 'GS sender code (GS02)', hint: 'Blank = same as sender ID' },
  { key: 'gsReceiverId', label: 'GS receiver code (GS03)', hint: 'Blank = same as receiver ID' },
  { key: 'payerName', label: 'Payer name (NM1*PR)' },
  { key: 'payerIdNorth', label: 'Kaiser payer ID — Northern California', required: true },
  { key: 'payerIdSouth', label: 'Kaiser payer ID — Southern California', hint: 'Blank = use the Northern ID for everyone' },
  { key: 'providerName', label: 'Provider / organization name (NM1*1P)', required: true },
  { key: 'providerNpi', label: 'Provider NPI', required: true },
  { key: 'originatorId', label: 'Trace originator ID (TRN03)', hint: 'Blank = 9 + first 9 digits of NPI' },
  { key: 'serviceType', label: 'Service type code (EQ01)', hint: '30 = health benefit plan coverage' },
];

export function KaiserBatchEligibility({
  getIdToken,
  mode = 'standalone',
}: {
  getIdToken: () => Promise<string>;
  /** When embedded under Claim.MD, hide the 271 decode card (Claim.MD already has one). */
  mode?: 'standalone' | 'sds-optional';
}) {
  const hideResults = mode === 'sds-optional';
  const { toast } = useToast();
  const [settings, setSettings] = useState<Edi270Settings>(DEFAULT_EDI_270_SETTINGS);
  const [settingsDirty, setSettingsDirty] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [isSavingSettings, setIsSavingSettings] = useState(false);
  const [members, setMembers] = useState<BatchEligibilityMember[]>([]);
  const [matchMembers, setMatchMembers] = useState<BatchEligibilityMember[]>([]);
  const [membersSyncedIso, setMembersSyncedIso] = useState<string | null>(null);
  /** False until the user clicks Reload from Firestore (or Pull latest). Never auto-loads. */
  const [membersLoaded, setMembersLoaded] = useState(false);
  const [isLoadingMembers, setIsLoadingMembers] = useState(false);
  const [isPullingCaspio, setIsPullingCaspio] = useState(false);
  const [membersActionStatus, setMembersActionStatus] = useState('');
  const pullAbortRef = useRef<AbortController | null>(null);
  const [includedStatuses, setIncludedStatuses] = useState<Set<string>>(new Set());
  const [isSavingRun, setIsSavingRun] = useState(false);

  const authedFetch = useCallback(
    async (url: string, init?: RequestInit) => {
      const res = await fetch(url, {
        ...init,
        headers: { ...(init?.headers || {}), Authorization: `Bearer ${await getIdToken()}` },
        cache: 'no-store',
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) throw new Error(data?.error || `HTTP ${res.status}`);
      return data;
    },
    [getIdToken]
  );

  const loadMembers = useCallback(async () => {
    setIsLoadingMembers(true);
    setMembersActionStatus('Loading Kaiser members from Firestore…');
    try {
      const data = await authedFetch('/api/admin/batch-eligibility/members?plan=kaiser');
      const loaded: BatchEligibilityMember[] = data.members || [];
      setMembers(loaded);
      setMatchMembers(loaded);
      setMembersLoaded(true);
      setMembersSyncedIso(data.lastPulledAt || data.lastSyncedIso || null);
      // Default: all living CalAIM statuses (Member Died already excluded by API).
      setIncludedStatuses(
        new Set(
          loaded
            .filter((m) => !isMemberDiedCalaimStatus(m.calaimStatus))
            .map((m) => m.calaimStatus)
            .filter(Boolean)
        )
      );
      void authedFetch('/api/admin/batch-eligibility/members?plan=all')
        .then((allData) => {
          const all = Array.isArray(allData?.members) ? allData.members : [];
          if (all.length) setMatchMembers(all);
        })
        .catch(() => {});
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'Could not load Kaiser members', description: error?.message });
    } finally {
      setIsLoadingMembers(false);
      setMembersActionStatus('');
    }
  }, [authedFetch, toast]);

  useEffect(() => {
    authedFetch('/api/admin/batch-eligibility/edi-settings')
      .then((data) => setSettings({ ...DEFAULT_EDI_270_SETTINGS, ...(data.settings || {}) }))
      .catch((error) => toast({ variant: 'destructive', title: 'Could not load EDI settings', description: error?.message }));
    // Members stay unloaded until Reload from Firestore or Pull latest (both on demand).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const missingSettings = useMemo(() => missingEdiSettings(settings), [settings]);
  const showSettings = settingsOpen || settingsDirty || missingSettings.length > 0;

  const updateSetting = <K extends keyof Edi270Settings>(key: K, value: Edi270Settings[K]) => {
    setSettings((prev) => ({ ...prev, [key]: value }));
    setSettingsDirty(true);
  };

  const saveSettings = async () => {
    setIsSavingSettings(true);
    try {
      const data = await authedFetch('/api/admin/batch-eligibility/edi-settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settings),
      });
      setSettings({ ...DEFAULT_EDI_270_SETTINGS, ...data.settings });
      setSettingsDirty(false);
      toast({ title: 'EDI settings saved' });
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'Could not save EDI settings', description: error?.message });
    } finally {
      setIsSavingSettings(false);
    }
  };

  const cancelPullLatest = () => {
    pullAbortRef.current?.abort();
  };

  const pullLatestFromCaspio = async () => {
    pullAbortRef.current?.abort();
    const controller = new AbortController();
    pullAbortRef.current = controller;
    const timeoutId = window.setTimeout(() => controller.abort(), 180_000);
    setIsPullingCaspio(true);
    setMembersActionStatus('Pulling latest Kaiser changes from Caspio…');
    try {
      const idToken = await getIdToken();
      const res = await fetch('/api/admin/batch-eligibility/pull-caspio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
        body: JSON.stringify({ plan: 'kaiser' }),
        signal: controller.signal,
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        throw new Error(
          data?.error ||
            (res.status === 503
              ? 'Caspio pull timed out (HTTP 503). Use Load from Firestore for the current cache, or try again.'
              : `HTTP ${res.status}`)
        );
      }
      if (data.lastPulledAt) setMembersSyncedIso(String(data.lastPulledAt));
      const pulled: BatchEligibilityMember[] = Array.isArray(data.members) ? data.members : [];
      if (pulled.length) {
        setMembers(pulled);
        setMatchMembers(pulled);
        setMembersLoaded(true);
        setIncludedStatuses(
          new Set(
            pulled
              .filter((m) => !isMemberDiedCalaimStatus(m.calaimStatus))
              .map((m) => m.calaimStatus)
              .filter(Boolean)
          )
        );
        void authedFetch('/api/admin/batch-eligibility/members?plan=all')
          .then((allData) => {
            const all = Array.isArray(allData?.members) ? allData.members : [];
            if (all.length) setMatchMembers(all);
          })
          .catch(() => {});
      } else {
        setMembersActionStatus('Caspio pull done — loading Kaiser list from Firestore…');
        await loadMembers();
      }
      const totalSec = data?.timing?.totalMs ? Math.round(Number(data.timing.totalMs) / 1000) : null;
      toast({
        title: 'Pulled latest Kaiser from Caspio',
        description: `${Number(data?.upserted || data?.fetched || pulled.length || 0).toLocaleString()} member record(s) updated${
          totalSec != null ? ` in ${totalSec}s` : ''
        }.`,
      });
    } catch (error: any) {
      if (error?.name === 'AbortError') {
        toast({
          title: 'Caspio pull cancelled',
          description: 'Use Load from Firestore for the current cache, or try Pull latest again.',
        });
      } else {
        toast({ variant: 'destructive', title: 'Caspio sync failed', description: error?.message });
      }
    } finally {
      window.clearTimeout(timeoutId);
      if (pullAbortRef.current === controller) pullAbortRef.current = null;
      setIsPullingCaspio(false);
      setMembersActionStatus('');
    }
  };

  const statusCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const m of members) {
      if (isMemberDiedCalaimStatus(m.calaimStatus)) continue;
      const status = m.calaimStatus || '(no status)';
      counts.set(status, (counts.get(status) || 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [members]);

  const { included, excluded, regionCounts } = useMemo(() => {
    // Always include Authorization / Authorized on Hold so we can flag reauth when 271 is active.
    const byStatus = members.filter(
      (m) =>
        !isMemberDiedCalaimStatus(m.calaimStatus) &&
        (includedStatuses.has(m.calaimStatus) || isAuthorizationOnHoldCalaimStatus(m.calaimStatus))
    );
    const ok: BatchEligibilityMember[] = [];
    const bad: Array<{ member: BatchEligibilityMember; problems: string[] }> = [];
    for (const m of byStatus) {
      const problems = edi270Problems(m, settings);
      if (problems.length) bad.push({ member: m, problems });
      else ok.push(m);
    }
    const regions = new Map<string, number>();
    for (const m of ok) {
      const key = m.region || 'Region unknown';
      regions.set(key, (regions.get(key) || 0) + 1);
    }
    return { included: ok, excluded: bad, regionCounts: [...regions.entries()] };
  }, [members, includedStatuses, settings]);

  const unknownRegionWithTwoPayers =
    Boolean(settings.payerIdNorth.trim() && settings.payerIdSouth.trim()) &&
    included.some((m) => m.region !== 'Kaiser North' && m.region !== 'Kaiser South');

  const preview = useMemo(() => {
    if (missingSettings.length || !included.length) return '';
    return build270(included.slice(0, 3), { ...settings, segmentPerLine: true });
  }, [included, settings, missingSettings]);

  const download270 = async () => {
    const edi = build270(included, settings);
    const statusesForRun = [
      ...new Set([
        ...includedStatuses,
        ...members
          .filter((m) => isAuthorizationOnHoldCalaimStatus(m.calaimStatus))
          .map((m) => m.calaimStatus)
          .filter(Boolean),
      ]),
    ].sort();
    const statusLabel =
      statusesForRun.length > 3
        ? `${statusesForRun.length} statuses`
        : statusesForRun.join(' + ') || 'all living';
    const fileName = `Kaiser 270 eligibility - ${statusLabel} - ${format(new Date(), 'yyyy-MM-dd')}.edi`;
    const blob = new Blob([edi], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.click();
    URL.revokeObjectURL(url);

    setIsSavingRun(true);
    try {
      const form = new FormData();
      form.append('kind', 'batch');
      form.append('plan', 'kaiser');
      form.append('list', 'statuses');
      form.append(
        'summary',
        JSON.stringify({
          memberCount: included.length,
          listLabel: statusLabel,
          statuses: statusesForRun,
          skippedIncomplete: excluded.length,
          regions: Object.fromEntries(regionCounts),
          format: 'X12 270 (005010X279A1)',
          memberIdSource: settings.memberIdSource,
          membersSyncedIso,
        })
      );
      form.append('files', new File([blob], fileName, { type: 'text/plain' }));
      await authedFetch('/api/admin/batch-eligibility/runs', { method: 'POST', body: form });
      toast({ title: '270 file saved to the Batch Eligibility Log' });
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'Downloaded, but could not save to the log', description: error?.message });
    } finally {
      setIsSavingRun(false);
    }
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="cursor-pointer select-none" onClick={() => setSettingsOpen((open) => !open)}>
          <CardTitle className="flex items-center gap-2">
            {showSettings ? <ChevronDown className="h-5 w-5" /> : <ChevronRight className="h-5 w-5" />}
            {hideResults ? 'A' : '1'}. Smart Data Solutions EDI settings
            {!showSettings ? (
              <Badge variant="secondary" className="font-normal">
                Saved
              </Badge>
            ) : null}
          </CardTitle>
          <CardDescription>
            {showSettings
              ? 'IDs for the X12 270 envelope. Use the values from Smart Data Solutions’ companion guide / enrollment. Saved for next time.'
              : `Sender ${settings.senderId} → receiver ${settings.receiverId} · payer ${[settings.payerIdNorth, settings.payerIdSouth]
                  .filter(Boolean)
                  .join(' / ')} · NPI ${settings.providerNpi} · member ID = ${
                  settings.memberIdSource === 'mrn' ? 'Kaiser MRN' : 'Medi-Cal CIN'
                } · ${settings.usage === 'P' ? 'production' : 'test'}. Click to view or change.`}
          </CardDescription>
        </CardHeader>
        <CardContent className={`space-y-4 ${showSettings ? '' : 'hidden'}`}>
          {missingSettings.length ? (
            <div className="rounded-md border border-amber-200 bg-amber-50 p-2 text-sm text-amber-900">
              Still needed: {missingSettings.join(', ')}.
            </div>
          ) : null}
          <div className="grid gap-3 md:grid-cols-2">
            {SETTING_FIELDS.map((field) => (
              <div key={field.key} className="space-y-1">
                <Label htmlFor={`edi-${field.key}`}>
                  {field.label}
                  {field.required ? <span className="text-destructive"> *</span> : null}
                </Label>
                <Input
                  id={`edi-${field.key}`}
                  value={String(settings[field.key] ?? '')}
                  onChange={(e) => updateSetting(field.key, e.target.value)}
                />
                {field.hint ? <div className="text-xs text-muted-foreground">{field.hint}</div> : null}
              </div>
            ))}
            <div className="space-y-1">
              <Label htmlFor="edi-member-id">Member ID sent (NM1*IL)</Label>
              <select
                id="edi-member-id"
                className="h-10 w-full rounded-md border border-input bg-background px-2 text-sm"
                value={settings.memberIdSource}
                onChange={(e) => updateSetting('memberIdSource', e.target.value as Edi270Settings['memberIdSource'])}
              >
                <option value="mrn">Kaiser MRN</option>
                <option value="medicalId">Medi-Cal CIN</option>
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="edi-usage">Usage (ISA15)</Label>
              <select
                id="edi-usage"
                className="h-10 w-full rounded-md border border-input bg-background px-2 text-sm"
                value={settings.usage}
                onChange={(e) => updateSetting('usage', e.target.value as Edi270Settings['usage'])}
              >
                <option value="P">P — production</option>
                <option value="T">T — test</option>
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="edi-max">Max members per transaction (ST)</Label>
              <Input
                id="edi-max"
                type="number"
                min={1}
                value={settings.maxPerTransaction}
                onChange={(e) => updateSetting('maxPerTransaction', Number(e.target.value) || 1)}
              />
            </div>
            <label className="flex items-center gap-2 self-end pb-2 text-sm">
              <Checkbox
                checked={settings.segmentPerLine}
                onCheckedChange={(value) => updateSetting('segmentPerLine', Boolean(value))}
              />
              One segment per line (line break after each ~)
            </label>
          </div>
          <Button size="sm" onClick={() => void saveSettings()} disabled={isSavingSettings || !settingsDirty}>
            {isSavingSettings ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
            {settingsDirty ? 'Save EDI settings' : 'Settings saved'}
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{hideResults ? 'B' : '2'}. Kaiser members</CardTitle>
          <CardDescription>
            From the Firestore members cache (synced from Caspio). All living Kaiser members (except Member
            Died). Authorization / Authorized on Hold is always included. Untick other statuses to leave them
            out. After decode: inactive→active flags H2022 visits; on-hold→active flags reauthorization visits.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="rounded-md border bg-muted/30 px-3 py-2 text-sm">
            <div className="font-medium">
              {membersLoaded
                ? `Last pulled from Caspio: ${
                    membersSyncedIso
                      ? format(new Date(membersSyncedIso), 'MMM d, yyyy h:mm a')
                      : 'not available — use Pull latest'
                  }`
                : 'Members not loaded yet'}
            </div>
            <div className="mt-0.5 text-xs text-muted-foreground">
              Load from Firestore reads the cache only. Pull latest fetches recent Kaiser Caspio
              changes into that cache (on demand — neither runs on page load).
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant={membersLoaded ? 'outline' : 'default'}
              onClick={() => void loadMembers()}
              disabled={isLoadingMembers || isPullingCaspio}
            >
              {isLoadingMembers ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
              {membersLoaded ? 'Reload from Firestore' : 'Load from Firestore'}
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => void pullLatestFromCaspio()}
              disabled={isPullingCaspio || isLoadingMembers}
            >
              {isPullingCaspio ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <CloudDownload className="mr-2 h-4 w-4" />
              )}
              Pull latest from Caspio
            </Button>
            {isPullingCaspio ? (
              <Button size="sm" variant="ghost" onClick={cancelPullLatest}>
                <X className="mr-1 h-4 w-4" />
                Cancel
              </Button>
            ) : null}
            <span className="text-sm text-muted-foreground">
              {membersActionStatus
                ? membersActionStatus
                : membersLoaded
                  ? `${members.length.toLocaleString()} Kaiser members`
                  : 'Click Load from Firestore to open the Kaiser list'}
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {statusCounts.map(([status, count]) => {
              const alwaysInclude = isAuthorizationOnHoldCalaimStatus(status);
              const checked = alwaysInclude || includedStatuses.has(status);
              return (
                <label
                  key={status}
                  className={`flex items-center gap-2 rounded-md border px-2 py-1 text-sm ${
                    alwaysInclude ? 'cursor-default' : 'cursor-pointer'
                  } ${checked ? 'border-primary bg-primary/5' : ''} ${
                    alwaysInclude ? 'border-amber-300 bg-amber-50' : ''
                  }`}
                  title={
                    alwaysInclude
                      ? 'Always included — check if coverage is active again for reauthorization visits'
                      : undefined
                  }
                >
                  <Checkbox
                    checked={checked}
                    disabled={alwaysInclude}
                    onCheckedChange={(value) => {
                      if (alwaysInclude) return;
                      setIncludedStatuses((prev) => {
                        const next = new Set(prev);
                        if (value) next.add(status);
                        else next.delete(status);
                        return next;
                      });
                    }}
                  />
                  {status} <Badge variant="secondary">{count}</Badge>
                  {alwaysInclude ? (
                    <Badge variant="outline" className="border-amber-300 bg-white text-[10px] text-amber-900">
                      always
                    </Badge>
                  ) : null}
                </label>
              );
            })}
          </div>
          <div className="flex flex-wrap gap-2 text-sm">
            <Badge>{included.length.toLocaleString()} in the 270 file</Badge>
            {regionCounts.map(([region, count]) => (
              <Badge key={region} variant="outline">
                {region}: {count}
                {settings.payerIdNorth || settings.payerIdSouth
                  ? ` → payer ${payerIdForMember({ region } as BatchEligibilityMember, settings) || '?'}`
                  : ''}
              </Badge>
            ))}
          </div>
          {unknownRegionWithTwoPayers ? (
            <div className="text-xs text-amber-700">
              Members with an unknown region are sent with the Northern California payer ID.
            </div>
          ) : null}
          {excluded.length ? (
            <details className="text-sm">
              <summary className="cursor-pointer text-amber-700">
                {excluded.length} member{excluded.length === 1 ? '' : 's'} left out (missing data) — fix in Caspio, then
                Pull latest
              </summary>
              <ul className="mt-1 space-y-0.5 text-xs">
                {excluded.map(({ member, problems }) => (
                  <li key={member.clientId2}>
                    {member.lastName}, {member.firstName} (Client ID {member.clientId2}): {problems.join(', ')}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{hideResults ? 'C' : '3'}. Download 270 for Smart Data Solutions</CardTitle>
          <CardDescription>
            X12 005010X279A1 batch eligibility inquiry. Each member&apos;s trace number (TRN) is their Caspio Client_ID2,
            so the 271 response can be matched back exactly.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              onClick={() => void download270()}
              disabled={!included.length || missingSettings.length > 0 || settingsDirty || isSavingRun}
            >
              {isSavingRun ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
              Download 270 EDI ({included.length.toLocaleString()} members)
            </Button>
            {missingSettings.length ? (
              <span className="text-sm text-destructive">Fill the EDI settings in step 1 first.</span>
            ) : settingsDirty ? (
              <span className="text-sm text-muted-foreground">Save the EDI settings first.</span>
            ) : null}
          </div>
          {preview ? (
            <div>
              <div className="mb-1 text-xs text-muted-foreground">Preview (first 3 members)</div>
              <pre className="max-h-72 overflow-auto rounded-md border bg-muted/30 p-2 font-mono text-[11px]">{preview}</pre>
            </div>
          ) : null}
        </CardContent>
      </Card>

      {hideResults ? null : (
        <EligibilityResultsCard
          members={matchMembers.length ? matchMembers : members}
          plan="kaiser"
          getIdToken={getIdToken}
          title="4. Decode Smart Data Solutions 271 results"
          onNeedMembers={() => {
            if (isLoadingMembers) return;
            if (!membersLoaded || !(matchMembers.length || members.length)) void loadMembers();
          }}
        />
      )}
    </div>
  );
}
