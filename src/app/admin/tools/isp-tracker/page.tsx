'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';

import { AlertTriangle, Bell, BellOff, CheckCircle2, ChevronDown, ClipboardList, Download, FileText, Filter, Loader2, Mail, RefreshCw, RotateCcw, Search, Trash2, XCircle, ArrowDownAZ, ArrowUpAZ, ArrowDownWideNarrow, ArrowUpWideNarrow, CalendarDays } from 'lucide-react';
import { useAuth, useFirestore, useStorage } from '@/firebase';
import { useAdmin } from '@/hooks/use-admin';
import { useToast } from '@/hooks/use-toast';
import { normalizeIspAssessmentPurpose } from '@/lib/isp-visit-location';

import { IspLayoutModeToggle } from '@/components/alft/IspLayoutModeToggle';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { BackToTop } from '@/components/ui/back-to-top';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Switch } from '@/components/ui/switch';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';

import { formatSwAssignmentHistoryLabel } from '@/lib/sw-assignment-history';
import { type IspLayoutMode, readIspLayoutMode, writeIspLayoutMode } from '@/lib/isp-layout-mode';
import { ISP_STEPS, ISP_TRACKER_STEPS, TRACKER_STAGE_ICONS_WIDTH, clean, formatSentToSwDisplayDate, formatExpectedVisitDateDisplay, formatIspTrackerSwContact, formatWhen, statusBadge, formatIspPurposeShortLabel, LastActionReminderNote, MemberLogOneLine, StatusIndicator, getStepStatus, ActionNeeded, isSentToIlsRow, isCompletedRow, workflowLabel, workflowHref, coverSheetPackageHref } from './isp-tracker-helpers';
import { useIspTrackerState } from './use-isp-tracker-state';
import { useIspTrackerLoader } from './use-isp-tracker-loader';
import { useIspTrackerActions } from './use-isp-tracker-actions';
import { useIspTrackerView } from './use-isp-tracker-view';

export default function IspTrackerPage() {
  const firestore = useFirestore();
  const storage = useStorage();
  const auth = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams() ?? new URLSearchParams();
  const { toast } = useToast();
  const { isAdmin, isLoading: isAdminLoading } = useAdmin();
  const pageState = useIspTrackerState();
  const { rows, loading, error, search, setSearch, showPendingOnly, setShowPendingOnly, stepFilter, setStepFilter, stageIconFilterMode, setStageIconFilterMode, actionFilter, setActionFilter, listSort, setListSort, confirmDeleteRow, setConfirmDeleteRow, cancelInviteRow, setCancelInviteRow, cancelInviteNotifySw, setCancelInviteNotifySw, cancelInviteReason, setCancelInviteReason, cancellingInviteId, deletingId, deletingSupportFileKey, expandedRows, setExpandedRows, layoutMode, setLayoutMode, reminderSavingId, bulkReminderSaving, manualReminderSendingId, reminderPreviewLoadingId, reminderCompose, setReminderCompose, sentToIlsRow, setSentToIlsRow, sentToIlsDate, setSentToIlsDate, sentToIlsConfirmChecked, setSentToIlsConfirmChecked, sentToIlsSaving, refreshingSwRnContacts } = pageState;


  useEffect(() => {
    setLayoutMode(readIspLayoutMode());
  }, []);

  useEffect(() => {
    if (String(searchParams.get('log') || '') === '1') {
      router.replace('/admin/tools/isp-activity-log');
    }
  }, [router, searchParams]);

  const onLayoutModeChange = (mode: IspLayoutMode) => {
    setLayoutMode(mode);
    writeIspLayoutMode(mode);
  };
  const loader = useIspTrackerLoader({ state: pageState, firestore, auth, toast, isAdmin, isAdminLoading });
  const { loadRows, refreshSwRnContactsFromCaspio } = loader;

  const actions = useIspTrackerActions({ state: pageState, loader, firestore, storage, auth, toast });
  const { openSentToIlsDialog, saveSentToIlsFromTracker, clearSentToIlsFromTracker, toggleRowReminder, setBulkReminders, openActionReminderPreview, cancelSwInviteFromTracker, sendManualActionReminder, allRemindersOn, remindersOnCount, removeMemberSupportFile, deleteAndStartOver } = actions;

  const view = useIspTrackerView({ state: pageState });
  const { stageCounts, stageCompleteCounts, actionCounts, viewingSentToIls, viewingGlobal, filteredRows, stepFilterLabel, applyStageIconFilter, clearStageFilters, showGlobalIspList, showCompletedList, showSentToIlsArchive } = view;


  if (!isAdminLoading && !isAdmin) {
    return (
      <div className="container mx-auto max-w-5xl p-6">
        <Card>
          <CardHeader>
            <CardTitle>ISP Tracker</CardTitle>
            <CardDescription>Admin access is required.</CardDescription>
          </CardHeader>
        </Card>
      </div>
    );
  }

  return (
    <div className={`container mx-auto space-y-4 p-4 sm:p-6 ${layoutMode === 'mobile' ? 'max-w-xl' : 'max-w-[1200px]'}`}>
      <div className="sticky top-0 z-30 -mx-4 border-b bg-background/95 px-4 py-3 shadow-sm backdrop-blur sm:-mx-6 sm:px-6">
        <div className="rounded-lg border bg-muted/50 p-4">
          <h3 className="mb-2 text-sm font-semibold">Legend</h3>
          <div className="mb-3 flex flex-wrap gap-x-5 gap-y-2 text-xs text-muted-foreground">
            {ISP_STEPS.map((step) => (
              <span key={step.key} className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-green-500" aria-hidden />
                <span>
                  <strong className="font-mono text-slate-700">{step.abbreviation}</strong>
                  <span className="mx-1 text-slate-400">—</span>
                  {step.label}
                </span>
              </span>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 text-green-500" /> Completed
            </span>
            <span className="inline-flex items-center gap-1.5">
              <XCircle className="h-4 w-4 text-orange-500" /> Pending / action needed
            </span>
            <span className="inline-flex items-center gap-1.5">
              <RotateCcw className="h-4 w-4 text-orange-700" /> Sent back to SW
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Mail className="h-4 w-4 text-violet-700" /> Resent to RN
            </span>
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 text-teal-600" /> Sent to ILS
            </span>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <IspLayoutModeToggle mode={layoutMode} onChange={onLayoutModeChange} />
        <Button variant="outline" size="sm" asChild>
          <Link href="/admin/email-logs">
            <Mail className="mr-2 h-4 w-4" />
            Email Logs
          </Link>
        </Button>
        <Button variant="outline" size="sm" asChild>
          <Link href="/admin/tools/isp-activity-log">ISP Activity Log</Link>
        </Button>
        <Button variant="outline" size="sm" asChild>
          <Link href="/admin/tools/isp-workflow">ISP Workflow</Link>
        </Button>
        <Button variant="outline" size="sm" asChild>
          <Link href="/admin/tools/isp-assignment">SW ISP Assignments</Link>
        </Button>
        <Button variant="outline" size="sm" asChild>
          <Link href="/admin/tools/isp-downloads">
            <Download className="mr-2 h-4 w-4" />
            ISP Download Archive
          </Link>
        </Button>
        <Button variant="outline" size="sm" asChild>
          <Link href="/admin/tools/alft-cover-sheet-package">ILS Member Package Checklist</Link>
        </Button>
        <Button variant="outline" size="sm" onClick={() => void loadRows()} disabled={loading}>
          {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
          Refresh
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void refreshSwRnContactsFromCaspio()}
          disabled={loading || refreshingSwRnContacts || rows.length === 0}
          title="Pull latest social worker and RN emails from Caspio and update tracker contacts"
          className="border-blue-300 bg-blue-50 text-blue-950 hover:bg-blue-100"
        >
          {refreshingSwRnContacts ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <RefreshCw className="mr-2 h-4 w-4" />
          )}
          Refresh SW/RN emails
        </Button>
      </div>

      <div className="space-y-1 text-sm">
        <div className="flex flex-wrap items-center gap-x-1 gap-y-1 text-slate-700">
          <button
            type="button"
            onClick={clearStageFilters}
            className={`rounded px-1.5 py-0.5 hover:bg-slate-100 ${
              stepFilter === 'all' &&
              actionFilter === 'all' &&
              !showPendingOnly &&
              !viewingSentToIls &&
              !viewingGlobal
                ? 'bg-slate-100 font-semibold'
                : ''
            }`}
          >
            Total <span className="tabular-nums">{stageCounts.all}</span>
          </button>
          <span className="text-slate-300">·</span>
          <button
            type="button"
            onClick={showGlobalIspList}
            title="Show all ISPs including Sent to ILS"
            className={`rounded px-1.5 py-0.5 hover:bg-sky-50 ${
              viewingGlobal && !viewingSentToIls ? 'bg-sky-50 font-semibold text-sky-950' : ''
            }`}
          >
            Global <span className="tabular-nums">{rows.length}</span>
          </button>
          {ISP_TRACKER_STEPS.map((step) => {
            const count =
              stageIconFilterMode === 'complete'
                ? stageCompleteCounts[step.key] || 0
                : stageCounts[step.key] || 0;
            const active = stepFilter === step.key;
            return (
              <React.Fragment key={step.key}>
                <span className="text-slate-300">·</span>
                <button
                  type="button"
                  title={
                    stageIconFilterMode === 'complete'
                      ? `${step.label} — completed`
                      : `${step.label} — action needed`
                  }
                  onClick={() => applyStageIconFilter(step.key)}
                  className={`rounded px-1.5 py-0.5 hover:bg-slate-100 ${active ? 'bg-slate-100 font-semibold' : ''}`}
                >
                  {step.abbreviation} <span className="tabular-nums">{count}</span>
                </button>
              </React.Fragment>
            );
          })}
          <span className="text-slate-300">·</span>
          <button
            type="button"
            title="Final approved + downloaded (hidden from active tracker)"
            onClick={showCompletedList}
            className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-green-800 hover:bg-green-50 ${
              stepFilter === 'completed' ? 'bg-green-50 font-semibold' : ''
            }`}
          >
            <CheckCircle2 className="h-3.5 w-3.5 text-green-600" />
            Completed <span className="tabular-nums">{stageCounts.completed}</span>
          </button>
          <span className="text-slate-300">·</span>
          <button
            type="button"
            title="Completed ISPs sent to ILS (archive — hidden from default tracker)"
            onClick={() => showSentToIlsArchive('ils_newest')}
            className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-teal-800 hover:bg-teal-50 ${
              viewingSentToIls && stepFilter !== 'completed' ? 'bg-teal-50 font-semibold' : ''
            }`}
          >
            <CheckCircle2 className="h-3.5 w-3.5 text-teal-600" />
            Sent to ILS <span className="tabular-nums">{stageCounts.sent_to_ils}</span>
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-x-1 gap-y-1 text-slate-600">
          <span className="pr-1 text-xs font-medium text-slate-500">Action Needed</span>
          {(
            [
              ['msw', 'MSW'],
              ['admin', 'Admin'],
              ['rn', 'RN'],
              ['none', 'None'],
            ] as Array<[ActionNeeded, string]>
          ).map(([key, label], idx) => (
            <React.Fragment key={key}>
              {idx > 0 ? <span className="text-slate-300">·</span> : null}
              <button
                type="button"
                onClick={() => {
                  setActionFilter(key);
                  setStepFilter('all');
                  setShowPendingOnly(false);
                }}
                className={`rounded px-1.5 py-0.5 hover:bg-slate-100 ${
                  actionFilter === key ? 'bg-slate-100 font-semibold' : ''
                }`}
              >
                {label} <span className="tabular-nums">{actionCounts[key]}</span>
              </button>
            </React.Fragment>
          ))}
        </div>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle>ISP Tracker</CardTitle>
            <Badge variant="outline">Workflow progress</Badge>
          </div>
          <CardDescription className="mt-1.5">
            Member info on the left, workflow stages aligned in a fixed column, Details on the second line. Full
            timelines live on the ISP Activity Log.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative min-w-[220px] flex-1 max-w-md">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Global search: member, MRN, SW, staff, RN…"
                className="border-green-500 pl-9 focus-visible:border-green-600 focus-visible:ring-green-500/40"
                title="Searches all ISPs, including Sent to ILS archive"
              />
            </div>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" className="h-9 gap-1.5">
                  <Filter className="h-3.5 w-3.5" />
                  Stage:{' '}
                  {viewingGlobal && !viewingSentToIls
                    ? clean(search)
                      ? 'Global search'
                      : 'Global'
                    : stepFilter === 'all' && !viewingSentToIls
                    ? 'Active'
                    : stepFilter === 'completed'
                    ? 'Completed'
                    : viewingSentToIls
                      ? 'Sent to ILS'
                      : stepFilter === 'returned'
                        ? 'Sent back'
                        : ISP_STEPS.find((s) => s.key === stepFilter)?.abbreviation ||
                          stepFilterLabel}
                  <ChevronDown className="h-3.5 w-3.5 opacity-60" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-56">
                <DropdownMenuLabel>Filter by stage</DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={clearStageFilters}
                  className={stepFilter === 'all' && !viewingSentToIls && !clean(search) ? 'bg-accent' : ''}
                >
                  <ClipboardList className="mr-2 h-4 w-4 text-slate-500" />
                  Active tracker
                  <span className="ml-auto tabular-nums text-muted-foreground">{stageCounts.all}</span>
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={showGlobalIspList}
                  className={stepFilter === 'global' || clean(search) ? 'bg-accent' : ''}
                >
                  <Search className="mr-2 h-4 w-4 text-sky-600" />
                  All ISPs (global)
                  <span className="ml-auto tabular-nums text-muted-foreground">{rows.length}</span>
                </DropdownMenuItem>
                {ISP_TRACKER_STEPS.map((step) => (
                  <DropdownMenuItem
                    key={step.key}
                    onClick={() => applyStageIconFilter(step.key)}
                    className={stepFilter === step.key ? 'bg-accent' : ''}
                  >
                    <XCircle className="mr-2 h-4 w-4 text-orange-500" />
                    <span className="font-mono text-xs font-semibold">{step.abbreviation}</span>
                    <span className="ml-1.5 truncate text-muted-foreground">{step.label}</span>
                    <span className="ml-auto tabular-nums text-muted-foreground">
                      {stageIconFilterMode === 'complete'
                        ? stageCompleteCounts[step.key] || 0
                        : stageCounts[step.key] || 0}
                    </span>
                  </DropdownMenuItem>
                ))}
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={showCompletedList}
                  className={stepFilter === 'completed' ? 'bg-accent' : ''}
                >
                  <CheckCircle2 className="mr-2 h-4 w-4 text-green-600" />
                  Completed (Final done)
                  <span className="ml-auto tabular-nums text-muted-foreground">
                    {stageCounts.completed}
                  </span>
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => showSentToIlsArchive('ils_newest')}
                  className={viewingSentToIls && stepFilter !== 'completed' ? 'bg-accent' : ''}
                >
                  <CheckCircle2 className="mr-2 h-4 w-4 text-teal-600" />
                  Sent to ILS (archive)
                  <span className="ml-auto tabular-nums text-muted-foreground">
                    {stageCounts.sent_to_ils}
                  </span>
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => {
                    setStepFilter('returned');
                    setShowPendingOnly(false);
                  }}
                  className={stepFilter === 'returned' ? 'bg-accent' : ''}
                >
                  <RotateCcw className="mr-2 h-4 w-4 text-orange-700" />
                  Sent back to SW
                  <span className="ml-auto tabular-nums text-muted-foreground">
                    {stageCounts.returned}
                  </span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <select
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value as 'all' | ActionNeeded)}
              className="h-9 rounded-md border border-input bg-background px-2 text-sm"
              aria-label="Filter by action needed"
            >
              <option value="all">Action: All</option>
              <option value="msw">MSW action needed</option>
              <option value="admin">Admin action needed</option>
              <option value="rn">RN action needed</option>
              <option value="none">No action needed</option>
            </select>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" className="h-9 gap-1.5">
                  {listSort === 'requested_newest' || listSort === 'ils_newest' ? (
                    <ArrowDownWideNarrow className="h-3.5 w-3.5" />
                  ) : listSort === 'requested_oldest' || listSort === 'ils_oldest' ? (
                    <ArrowUpWideNarrow className="h-3.5 w-3.5" />
                  ) : listSort === 'name_desc' ? (
                    <ArrowUpAZ className="h-3.5 w-3.5" />
                  ) : (
                    <ArrowDownAZ className="h-3.5 w-3.5" />
                  )}
                  Sort:{' '}
                  {listSort === 'name_asc'
                    ? 'Name A–Z'
                    : listSort === 'name_desc'
                      ? 'Name Z–A'
                      : listSort === 'requested_newest'
                        ? 'Requested newest'
                        : listSort === 'requested_oldest'
                          ? 'Requested oldest'
                          : listSort === 'ils_newest'
                            ? 'ILS sent newest'
                            : listSort === 'ils_oldest'
                              ? 'ILS sent oldest'
                              : 'Default'}
                  <ChevronDown className="h-3.5 w-3.5 opacity-60" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-56">
                <DropdownMenuLabel>Sort list</DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={() => {
                    if (viewingSentToIls && stepFilter !== 'completed') clearStageFilters();
                    setListSort('name_asc');
                  }}
                  className={listSort === 'name_asc' ? 'bg-accent' : ''}
                >
                  <ArrowDownAZ className="mr-2 h-4 w-4" />
                  Name A–Z
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => {
                    if (viewingSentToIls && stepFilter !== 'completed') clearStageFilters();
                    setListSort('name_desc');
                  }}
                  className={listSort === 'name_desc' ? 'bg-accent' : ''}
                >
                  <ArrowUpAZ className="mr-2 h-4 w-4" />
                  Name Z–A
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={() => {
                    if (viewingSentToIls && stepFilter !== 'completed') clearStageFilters();
                    setListSort('requested_newest');
                  }}
                  className={listSort === 'requested_newest' ? 'bg-accent' : ''}
                >
                  <CalendarDays className="mr-2 h-4 w-4" />
                  Requested date (newest)
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => {
                    if (viewingSentToIls && stepFilter !== 'completed') clearStageFilters();
                    setListSort('requested_oldest');
                  }}
                  className={listSort === 'requested_oldest' ? 'bg-accent' : ''}
                >
                  <CalendarDays className="mr-2 h-4 w-4" />
                  Requested date (oldest)
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
                  Sent to ILS archive
                </DropdownMenuLabel>
                <DropdownMenuItem
                  onClick={() => showSentToIlsArchive('ils_newest')}
                  className={listSort === 'ils_newest' ? 'bg-accent' : ''}
                >
                  <CheckCircle2 className="mr-2 h-4 w-4 text-teal-600" />
                  ILS sent date (newest)
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => showSentToIlsArchive('ils_oldest')}
                  className={listSort === 'ils_oldest' ? 'bg-accent' : ''}
                >
                  <CheckCircle2 className="mr-2 h-4 w-4 text-teal-600" />
                  ILS sent date (oldest)
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={() => {
                    if (viewingSentToIls && stepFilter !== 'completed') clearStageFilters();
                    setListSort('none');
                  }}
                  className={listSort === 'none' ? 'bg-accent' : ''}
                >
                  Default order
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <label className="flex items-center gap-2 text-sm text-muted-foreground">
              <input
                type="checkbox"
                checked={showPendingOnly}
                onChange={(e) => {
                  const hideComplete = e.target.checked;
                  setShowPendingOnly(hideComplete);
                  if (hideComplete && stepFilter === 'completed') setStepFilter('all');
                }}
                className="h-4 w-4 rounded border"
              />
              Hide complete
            </label>
            <div className="flex items-center gap-2 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-sm text-amber-950">
              <Bell className="h-4 w-4 shrink-0 text-amber-700" />
              <span className="whitespace-nowrap font-medium">Daily reminders</span>
              <Switch
                checked={allRemindersOn}
                disabled={bulkReminderSaving || loading || rows.length === 0}
                onCheckedChange={(checked) => void setBulkReminders(Boolean(checked))}
                aria-label="Bulk toggle daily action reminders"
              />
              <span className="text-xs text-amber-900/80">
                {bulkReminderSaving
                  ? 'Saving…'
                  : `${remindersOnCount}/${rows.length || 0} on · 9 AM PT`}
              </span>
            </div>
            <span className="text-sm text-muted-foreground">
              {filteredRows.length}{' '}
              {clean(search)
                ? 'matching packets'
                : stepFilter === 'completed'
                  ? 'completed ISPs'
                  : viewingSentToIls
                  ? 'Sent to ILS packets'
                  : stepFilter === 'global'
                    ? 'ISPs (global)'
                    : 'active ISP packets'}
              {viewingGlobal && !viewingSentToIls ? (
                <span className="ml-1 text-sky-800">
                  {clean(search)
                    ? '· global search includes Completed / Sent to ILS'
                    : '· includes Completed / Sent to ILS'}
                </span>
              ) : null}
            </span>
          </div>

          <div className="rounded-lg border bg-muted/50 p-3">
            <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
              <span className="font-medium text-slate-700">Stage icons filter:</span>
              <button
                type="button"
                onClick={clearStageFilters}
                className={`rounded px-2 py-0.5 ${
                  stepFilter === 'all' &&
                  actionFilter === 'all' &&
                  !showPendingOnly &&
                  !viewingSentToIls &&
                  !viewingGlobal
                    ? 'bg-slate-200 font-semibold text-slate-900'
                    : 'text-muted-foreground hover:bg-white/80'
                }`}
              >
                Active tracker
              </button>
              <button
                type="button"
                onClick={showGlobalIspList}
                className={`rounded px-2 py-0.5 ${
                  viewingGlobal && !viewingSentToIls
                    ? 'bg-sky-100 font-semibold text-sky-950'
                    : 'text-muted-foreground hover:bg-white/80'
                }`}
                title="Show all ISPs including Sent to ILS"
              >
                Global
              </button>
              <button
                type="button"
                disabled={
                  stepFilter === 'all' ||
                  stepFilter === 'global' ||
                  !ISP_TRACKER_STEPS.some((s) => s.key === stepFilter)
                }
                onClick={() => setStageIconFilterMode('action_needed')}
                className={`rounded px-2 py-0.5 disabled:cursor-not-allowed disabled:opacity-40 ${
                  stepFilter !== 'all' &&
                  stepFilter !== 'global' &&
                  stageIconFilterMode === 'action_needed'
                    ? 'bg-orange-100 font-semibold text-orange-900'
                    : 'text-muted-foreground hover:bg-white/80'
                }`}
              >
                Action needed
              </button>
              <button
                type="button"
                disabled={
                  stepFilter === 'all' ||
                  stepFilter === 'global' ||
                  !ISP_TRACKER_STEPS.some((s) => s.key === stepFilter)
                }
                onClick={() => setStageIconFilterMode('complete')}
                className={`rounded px-2 py-0.5 disabled:cursor-not-allowed disabled:opacity-40 ${
                  stepFilter !== 'all' &&
                  stepFilter !== 'global' &&
                  stageIconFilterMode === 'complete'
                    ? 'bg-green-100 font-semibold text-green-900'
                    : 'text-muted-foreground hover:bg-white/80'
                }`}
              >
                Complete
              </button>
              <span className="text-muted-foreground">
                Active hides Completed (Final done) and Sent to ILS · Global / name search shows everyone
              </span>
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
              {ISP_TRACKER_STEPS.map((step) => (
                <button
                  key={step.key}
                  type="button"
                  title={`Filter: ${step.label}`}
                  onClick={() => applyStageIconFilter(step.key)}
                  className={`rounded px-1 py-0.5 hover:bg-white/80 ${
                    stepFilter === step.key ? 'bg-white font-semibold text-slate-800 shadow-sm' : ''
                  }`}
                >
                  <strong className="font-mono">{step.abbreviation}:</strong> {step.label}
                </button>
              ))}
              <button
                type="button"
                title="Show Sent to ILS archive (sorted by newest ILS date)"
                onClick={() => showSentToIlsArchive('ils_newest')}
                className={`rounded px-1 py-0.5 hover:bg-white/80 ${
                  viewingSentToIls && stepFilter !== 'completed'
                    ? 'bg-white font-semibold text-slate-800 shadow-sm'
                    : ''
                }`}
              >
                <strong className="font-mono">ILS:</strong> Sent to ILS
              </button>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
              <button
                type="button"
                title="Show Sent to ILS archive"
                onClick={() => showSentToIlsArchive('ils_newest')}
                className={`inline-flex items-center gap-1 rounded px-1 py-0.5 hover:bg-white/80 ${
                  viewingSentToIls && stepFilter !== 'completed'
                    ? 'bg-white font-semibold text-slate-800 shadow-sm'
                    : ''
                }`}
              >
                <CheckCircle2 className="h-4 w-4 text-teal-600" /> Sent to ILS
              </button>
              <button
                type="button"
                title="Hide complete packets"
                onClick={() => {
                  setShowPendingOnly(true);
                  if (stepFilter === 'completed' || stepFilter === 'sent_to_ils') setStepFilter('all');
                }}
                className={`inline-flex items-center gap-1 rounded px-1 py-0.5 hover:bg-white/80 ${
                  showPendingOnly ? 'bg-white font-semibold text-slate-800 shadow-sm' : ''
                }`}
              >
                <XCircle className="h-4 w-4 text-orange-500" /> Pending
              </button>
              <button
                type="button"
                title="Show packets sent back to SW"
                onClick={() => {
                  setStepFilter('returned');
                  setShowPendingOnly(false);
                }}
                className={`inline-flex items-center gap-1 rounded px-1 py-0.5 hover:bg-white/80 ${
                  stepFilter === 'returned' ? 'bg-white font-semibold text-slate-800 shadow-sm' : ''
                }`}
              >
                <RotateCcw className="h-4 w-4 text-orange-700" /> Sent back to SW
              </button>
            </div>
          </div>

          {error ? <p className="text-sm text-destructive">{error}</p> : null}

          {loading || isAdminLoading ? (
            <div className="flex h-48 items-center justify-center">
              <Loader2 className="h-8 w-8 animate-spin text-primary" />
              <p className="ml-4">Loading ISP Tracker data…</p>
            </div>
          ) : filteredRows.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">
              {clean(search)
                ? `No packets match “${clean(search)}”.`
                : stepFilter === 'completed'
                  ? 'No completed ISPs yet. ISPs appear here once Final is approved and downloaded.'
                  : viewingSentToIls
                    ? 'No Sent to ILS packets yet. Mark completed ISPs as Sent to ILS to archive them here.'
                    : 'No active ISP packets. Completed ISPs are hidden — open Completed or use Global search to view them.'}
            </p>
          ) : (
            <div>
              {layoutMode === 'desktop' ? (
                <div className="sticky top-0 z-20 mb-2 flex items-start gap-3 rounded-md border bg-white/95 px-3 py-2 shadow-sm backdrop-blur">
                  <div className="min-w-0 flex-1 self-center text-xs text-muted-foreground">
                    <button
                      type="button"
                      onClick={clearStageFilters}
                      className="font-medium text-slate-700 hover:underline"
                      title="Clear stage filter — show active tracker"
                    >
                      Stages
                    </button>
                    <span className="ml-2">
                      {stepFilter === 'completed'
                        ? 'Completed ISPs (Final approved + downloaded)'
                        : viewingSentToIls
                        ? `Sent to ILS archive · sorted ${
                            listSort === 'ils_oldest' ? 'oldest first' : 'newest first'
                          }`
                        : viewingGlobal
                          ? clean(search)
                            ? `Global search “${clean(search)}” · Completed included`
                            : 'All ISPs (global) · Completed included'
                        : stepFilter === 'all' || !ISP_TRACKER_STEPS.some((s) => s.key === stepFilter)
                          ? 'Active packets (Completed hidden)'
                          : `Filter: ${
                              stageIconFilterMode === 'action_needed' ? 'action needed' : 'complete'
                            } · ${ISP_TRACKER_STEPS.find((s) => s.key === stepFilter)?.abbreviation}`}
                    </span>
                  </div>
                  <div
                    className={`shrink-0 self-center ${TRACKER_STAGE_ICONS_WIDTH} flex flex-nowrap items-end justify-between gap-0`}
                  >
                    {ISP_TRACKER_STEPS.map((step) => {
                      const active = stepFilter === step.key;
                      const count =
                        stepFilter !== 'all' && stageIconFilterMode === 'complete'
                          ? stageCompleteCounts[step.key] || 0
                          : stageCounts[step.key] || 0;
                      return (
                        <button
                          key={`sticky-step-${step.key}`}
                          type="button"
                          title={
                            active
                              ? `${step.label} — click again to clear filter`
                              : `${step.label} — click to filter action needed (${count})`
                          }
                          onClick={() => applyStageIconFilter(step.key)}
                          className={`inline-flex w-[3.25rem] flex-col items-center gap-0.5 rounded sm:w-14 ${
                            active
                              ? 'bg-slate-100 ring-2 ring-slate-300'
                              : 'hover:bg-slate-50'
                          }`}
                        >
                          <span className="text-center text-[10px] font-semibold leading-tight text-slate-600 sm:text-xs">
                            {step.abbreviation}
                          </span>
                          {stepFilter !== 'all' && stageIconFilterMode === 'complete' ? (
                            <CheckCircle2
                              className={`h-5 w-5 sm:h-6 sm:w-6 ${
                                active ? 'text-green-600' : 'text-green-500'
                              }`}
                            />
                          ) : (
                            <XCircle
                              className={`h-5 w-5 sm:h-6 sm:w-6 ${
                                active ? 'text-orange-600' : 'text-orange-500'
                              }`}
                            />
                          )}
                          <span className="text-[9px] font-medium tabular-nums text-slate-500">
                            {count}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <div className="w-[9.5rem] shrink-0" aria-hidden />
                </div>
              ) : null}
              <ul className="space-y-2">
              {filteredRows.map((row) => {
                const badge = statusBadge(row);
                const rowOpen = Boolean(expandedRows[row.id]);
                const swContact = formatIspTrackerSwContact(row);
                const stageIcons = (
                  <div
                    className={`${TRACKER_STAGE_ICONS_WIDTH} flex flex-nowrap items-end justify-between gap-0`}
                  >
                    {ISP_TRACKER_STEPS.map((step) => (
                      <StatusIndicator
                        key={`${row.id}-step-${step.key}`}
                        status={getStepStatus(row, step.key)}
                        formName={step.label}
                        shortLabel={step.abbreviation}
                        showLabel
                      />
                    ))}
                  </div>
                );
                return (
                  <li key={row.id} className="rounded-md border bg-white px-3 py-2.5">
                    <div className="flex items-start gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
                          {isCompletedRow(row) ? (
                            <CheckCircle2
                              className="h-5 w-5 shrink-0 text-green-500"
                              aria-label="ISP complete"
                            />
                          ) : null}
                          <Link
                            href={workflowHref(row)}
                            className="truncate text-base font-semibold text-slate-900 hover:underline"
                            title="Open ISP Workflow"
                          >
                            {row.memberName}
                          </Link>
                          {(viewingGlobal || viewingSentToIls) && isSentToIlsRow(row) ? (
                            <Badge className="shrink-0 bg-teal-700 text-xs">Sent to ILS</Badge>
                          ) : (viewingGlobal || viewingSentToIls) && isCompletedRow(row) ? (
                            <Badge className="shrink-0 bg-green-700 text-xs">Completed</Badge>
                          ) : null}
                          <Badge
                            variant={badge.className ? 'outline' : 'secondary'}
                            className={`shrink-0 text-xs ${badge.className}`}
                          >
                            {badge.label}
                          </Badge>
                          {formatIspPurposeShortLabel(row.assessmentPurpose) ? (
                            <Badge
                              variant="outline"
                              className={`shrink-0 text-xs ${
                                normalizeIspAssessmentPurpose(row.assessmentPurpose) === 'initial'
                                  ? 'border-blue-300 bg-blue-50 text-blue-900'
                                  : normalizeIspAssessmentPurpose(row.assessmentPurpose) === 'review'
                                    ? 'border-violet-300 bg-violet-50 text-violet-900'
                                    : 'border-amber-300 bg-amber-50 text-amber-950'
                              }`}
                            >
                              {formatIspPurposeShortLabel(row.assessmentPurpose)}
                            </Badge>
                          ) : null}
                          {row.h2022EndWarning && row.h2022WarningLabel ? (
                            <Badge
                              variant="outline"
                              className={`shrink-0 gap-1 text-xs ${
                                (row.h2022DaysUntilEnd ?? 0) < 0
                                  ? 'border-red-400 bg-red-50 text-red-900'
                                  : 'border-amber-400 bg-amber-50 text-amber-950'
                              }`}
                              title={
                                row.h2022EndDate
                                  ? `H2022 end ${row.h2022EndDate}`
                                  : row.h2022WarningLabel
                              }
                            >
                              <AlertTriangle className="h-3 w-3" aria-hidden />
                              {row.h2022WarningLabel}
                            </Badge>
                          ) : null}
                          <span className="shrink-0 text-sm text-muted-foreground">
                            MRN {row.memberMrn}
                          </span>
                          {swContact ? (
                            <span
                              className="min-w-0 truncate text-sm text-muted-foreground"
                              title={swContact}
                            >
                              SW: {swContact}
                            </span>
                          ) : null}
                          {row.staffName && row.staffName !== '—' ? (
                            <span
                              className="min-w-0 truncate text-sm text-muted-foreground"
                              title={`Assigned admin for review (change in ISP Workflow): ${row.staffName}`}
                            >
                              Admin: {row.staffName}
                            </span>
                          ) : null}
                        </div>
                        <div className="mt-1.5 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                          <button
                            type="button"
                            className="shrink-0 text-sm font-medium text-blue-700 hover:underline"
                            onClick={() =>
                              setExpandedRows((prev) => ({ ...prev, [row.id]: !prev[row.id] }))
                            }
                          >
                            {rowOpen ? 'Hide' : 'Details'}
                          </button>
                          {row.sentToSwAtMs > 0 ? (
                            <span
                              className="shrink-0 text-sm tabular-nums text-slate-600"
                              title={
                                row.sentToSwLabel ||
                                `Sent to SW ${new Date(row.sentToSwAtMs).toLocaleString()}`
                              }
                            >
                              Sent {formatSentToSwDisplayDate(row.sentToSwAtMs)}
                            </span>
                          ) : null}
                          {row.expectedVisitDate ? (
                            <span
                              className="shrink-0 text-sm font-medium tabular-nums text-emerald-800"
                              title={`Schedule visit date: ${row.expectedVisitDate}`}
                            >
                              Schedule visit date {formatExpectedVisitDateDisplay(row.expectedVisitDate)}
                            </span>
                          ) : null}
                          {getStepStatus(row, 'final_download') === 'Completed' ? (
                            <button
                              type="button"
                              className={`shrink-0 text-sm font-medium hover:underline ${
                                row.sentToIls
                                  ? 'text-teal-800'
                                  : 'text-emerald-800'
                              }`}
                              onClick={() => openSentToIlsDialog(row)}
                              title={
                                row.sentToIls && row.sentToIlsAtIso
                                  ? `Sent to ILS ${new Date(row.sentToIlsAtIso).toLocaleDateString()}`
                                  : 'Mark Sent to ILS'
                              }
                            >
                              {row.sentToIls
                                ? `ILS ${
                                    row.sentToIlsAtIso
                                      ? (() => {
                                          const d = new Date(row.sentToIlsAtIso);
                                          if (Number.isNaN(d.getTime())) return '';
                                          return d.toLocaleDateString([], {
                                            month: 'numeric',
                                            day: 'numeric',
                                          });
                                        })()
                                      : 'sent'
                                  }`
                                : 'Mark ILS'}
                            </button>
                          ) : null}
                          {getStepStatus(row, 'final_download') === 'Completed' && !row.sentToIls ? (
                            <Link
                              href={coverSheetPackageHref(row)}
                              className="shrink-0 text-sm font-medium text-emerald-800 hover:underline"
                            >
                              Send to ILS
                            </Link>
                          ) : row.sentToIls ? (
                            <Link
                              href={coverSheetPackageHref(row)}
                              className="shrink-0 text-sm font-medium text-muted-foreground hover:underline"
                            >
                              ILS package
                            </Link>
                          ) : null}
                          <LastActionReminderNote row={row} />
                        </div>
                      </div>
                      {/* Fixed-width stage column in Desktop layout so icons align across rows. */}
                      {layoutMode === 'desktop' ? (
                        <div className="shrink-0 self-center">{stageIcons}</div>
                      ) : null}
                      <div className="flex shrink-0 flex-nowrap items-center gap-1.5 pt-0.5">
                        <TooltipProvider>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className={`h-9 w-9 shrink-0 p-0 ${
                                  row.dailyActionReminderEnabled
                                    ? 'border-amber-300 text-amber-700'
                                    : 'text-muted-foreground'
                                }`}
                                onClick={() => void toggleRowReminder(row)}
                                disabled={
                                  reminderSavingId === row.id ||
                                  bulkReminderSaving ||
                                  !clean(row.memberId)
                                }
                                aria-label={
                                  row.dailyActionReminderEnabled
                                    ? 'Turn off daily reminder'
                                    : 'Turn on daily reminder'
                                }
                              >
                                {reminderSavingId === row.id ? (
                                  <Loader2 className="h-4 w-4 animate-spin" />
                                ) : row.dailyActionReminderEnabled ? (
                                  <Bell className="h-4 w-4" />
                                ) : (
                                  <BellOff className="h-4 w-4" />
                                )}
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>
                              {row.dailyActionReminderEnabled
                                ? 'Daily reminder on (click to turn off)'
                                : 'Daily reminder off (click to turn on)'}
                            </TooltipContent>
                          </Tooltip>
                        </TooltipProvider>
                        <DropdownMenu>
                          <TooltipProvider>
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <DropdownMenuTrigger asChild>
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    className="h-9 w-9 shrink-0 border-sky-300 p-0 text-sky-800"
                                    disabled={
                                      manualReminderSendingId === row.id ||
                                      reminderPreviewLoadingId === row.id ||
                                      bulkReminderSaving ||
                                      !clean(row.memberId)
                                    }
                                    aria-label="Send action-needed reminder"
                                  >
                                    {manualReminderSendingId === row.id ||
                                    reminderPreviewLoadingId === row.id ? (
                                      <Loader2 className="h-4 w-4 animate-spin" />
                                    ) : (
                                      <Mail className="h-4 w-4" />
                                    )}
                                  </Button>
                                </DropdownMenuTrigger>
                              </TooltipTrigger>
                              <TooltipContent>Preview &amp; send action reminder</TooltipContent>
                            </Tooltip>
                          </TooltipProvider>
                          <DropdownMenuContent align="end" className="w-56">
                            <DropdownMenuLabel>Re-send action reminder</DropdownMenuLabel>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              onClick={() => void openActionReminderPreview(row, 'auto')}
                            >
                              Current next actor
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() => void openActionReminderPreview(row, 'msw')}
                            >
                              Social worker
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() => void openActionReminderPreview(row, 'rn')}
                            >
                              RN
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                        <TooltipProvider>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button asChild variant="outline" size="sm" className="h-9 w-9 shrink-0 p-0">
                                <Link href={workflowHref(row)} aria-label="ISP Workflow">
                                  <ClipboardList className="h-4 w-4" />
                                </Link>
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>ISP Workflow</TooltipContent>
                          </Tooltip>
                        </TooltipProvider>
                        <TooltipProvider>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                type="button"
                                variant="destructive"
                                size="sm"
                                className="h-9 w-9 shrink-0 p-0"
                                onClick={() => setConfirmDeleteRow(row)}
                                disabled={deletingId === row.id}
                                aria-label="Delete"
                              >
                                {deletingId === row.id ? (
                                  <Loader2 className="h-4 w-4 animate-spin" />
                                ) : (
                                  <Trash2 className="h-4 w-4" />
                                )}
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>Delete</TooltipContent>
                          </Tooltip>
                        </TooltipProvider>
                      </div>
                    </div>
                    {layoutMode === 'mobile' ? (
                      <div className="mt-2 flex justify-start">{stageIcons}</div>
                    ) : null}
                    {rowOpen ? (
                      <div className="mt-2 space-y-2 border-t pt-2 text-sm text-muted-foreground">
                        <div>
                          {row.healthPlan} · MRN {row.memberMrn}
                        </div>
                        <div>
                          MSW: {row.uploaderName} · Admin: {row.staffName} · RN: {row.rnName}
                        </div>
                        <div className="font-medium text-slate-700">{workflowLabel(row)}</div>
                        {row.rejectionReason ? (
                          <div className="rounded border border-orange-200 bg-orange-50 px-2 py-1.5 text-orange-950">
                            <span className="font-medium">Return comments: </span>
                            {row.rejectionReason}
                          </div>
                        ) : null}
                        {row.swViewedAtMs ? (
                          <div className="text-sky-800">
                            SW logged in and viewed member
                            {row.swViewedBy ? ` · ${row.swViewedBy}` : ''}
                            {formatWhen(row.swViewedAtMs) ? ` · ${formatWhen(row.swViewedAtMs)}` : ''}
                          </div>
                        ) : null}
                        {row.expectedVisitDate ? (
                          <div className="rounded border border-emerald-200 bg-emerald-50 px-2 py-1.5 text-emerald-950">
                            <span className="font-medium">Schedule visit date: </span>
                            {formatExpectedVisitDateDisplay(row.expectedVisitDate)}
                            <span className="text-emerald-800">
                              {' '}
                              (entered by social worker in SW Portal)
                            </span>
                          </div>
                        ) : null}
                        <MemberLogOneLine row={row} />
                        {row.swAssignmentHistory?.length ? (
                          <div className="rounded border border-violet-200 bg-violet-50/70 p-2">
                            <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-violet-900">
                              SW assignment history
                            </div>
                            <ul className="space-y-1 text-xs text-violet-950">
                              {[...row.swAssignmentHistory].reverse().map((entry, idx) => (
                                <li key={`${row.id}-sw-hist-${entry.atIso}-${idx}`}>
                                  {formatSwAssignmentHistoryLabel(entry)}
                                </li>
                              ))}
                            </ul>
                          </div>
                        ) : null}
                        <div className="flex flex-wrap gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-8 border-sky-300 text-sky-800"
                            disabled={
                              manualReminderSendingId === row.id ||
                              reminderPreviewLoadingId === row.id ||
                              !clean(row.memberId)
                            }
                            onClick={() => void openActionReminderPreview(row, 'msw')}
                          >
                            {reminderPreviewLoadingId === row.id ? (
                              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Mail className="mr-1.5 h-3.5 w-3.5" />
                            )}
                            Follow-up to SW
                          </Button>
                          {row.canCancelSwInvite ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="h-8 border-red-300 text-red-800"
                              disabled={cancellingInviteId === row.id || !clean(row.memberId)}
                              onClick={() => {
                                setCancelInviteNotifySw(true);
                                setCancelInviteReason('');
                                setCancelInviteRow(row);
                              }}
                            >
                              {cancellingInviteId === row.id ? (
                                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <XCircle className="mr-1.5 h-3.5 w-3.5" />
                              )}
                              Cancel SW invite
                            </Button>
                          ) : null}
                        </div>
                        <div className="rounded border bg-slate-50/80 p-2">
                          <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-700">
                            <FileText className="h-3.5 w-3.5" />
                            Member files
                            <span className="font-normal normal-case text-muted-foreground">
                              ({row.supportFiles?.length || 0})
                            </span>
                          </div>
                          {row.supportFiles?.length ? (
                            <ul className="space-y-1.5">
                              {row.supportFiles.map((file) => {
                                const fileKey = `${row.id}:${file.id}`;
                                const removing = deletingSupportFileKey === fileKey;
                                return (
                                  <li
                                    key={fileKey}
                                    className="flex flex-wrap items-center justify-between gap-2 rounded border bg-white px-2 py-1.5 text-xs text-slate-800"
                                  >
                                    <span className="min-w-0 flex-1">
                                      <a
                                        href={file.downloadURL}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="font-medium text-blue-700 hover:underline"
                                      >
                                        {file.label || file.fileName || 'Clinical file'}
                                      </a>
                                      {file.label && file.fileName && file.label !== file.fileName
                                        ? ` · ${file.fileName}`
                                        : ''}
                                      {file.uploadedAtLabel ? ` · ${file.uploadedAtLabel}` : ''}
                                    </span>
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="outline"
                                      className="h-7 shrink-0 px-2 text-red-700 hover:bg-red-50 hover:text-red-800"
                                      disabled={removing || Boolean(deletingSupportFileKey)}
                                      onClick={() => void removeMemberSupportFile(row, file)}
                                      title="Remove file"
                                    >
                                      {removing ? (
                                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                      ) : (
                                        <Trash2 className="h-3.5 w-3.5" />
                                      )}
                                      <span className="ml-1">Remove</span>
                                    </Button>
                                  </li>
                                );
                              })}
                            </ul>
                          ) : (
                            <div className="text-xs text-muted-foreground">
                              No clinical files on this member yet. Upload from ISP Workflow → Member clinical
                              uploads.
                            </div>
                          )}
                        </div>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
            </div>
          )}
        </CardContent>
      </Card>

      <AlertDialog
        open={Boolean(sentToIlsRow)}
        onOpenChange={(open) => {
          if (!open && !sentToIlsSaving) setSentToIlsRow(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Sent to ILS</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3 text-sm text-muted-foreground">
                <p>
                  Mark{' '}
                  <span className="font-medium text-foreground">
                    {sentToIlsRow?.memberName || 'this member'}
                  </span>
                  {sentToIlsRow?.memberMrn && sentToIlsRow.memberMrn !== '—'
                    ? ` (MRN ${sentToIlsRow.memberMrn})`
                    : ''}{' '}
                  as Sent to ILS when the ISP was already sent outside the ILS Member Package Checklist.
                </p>
                <div className="space-y-2 rounded-md border border-teal-200 bg-teal-50/80 p-3 text-teal-950">
                  <label className="flex items-start gap-2 text-sm font-medium">
                    <Checkbox
                      checked={sentToIlsConfirmChecked}
                      onCheckedChange={(v) => setSentToIlsConfirmChecked(Boolean(v))}
                      disabled={sentToIlsSaving}
                      className="mt-0.5"
                    />
                    <span>I confirm this ISP was sent to ILS</span>
                  </label>
                  <div className="space-y-1">
                    <Label htmlFor="isp-tracker-sent-to-ils-date">Sent date</Label>
                    <Input
                      id="isp-tracker-sent-to-ils-date"
                      type="date"
                      value={sentToIlsDate}
                      onChange={(e) => setSentToIlsDate(e.target.value)}
                      disabled={sentToIlsSaving}
                    />
                  </div>
                </div>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-col gap-2 sm:flex-row sm:justify-between">
            <div className="flex w-full flex-wrap gap-2 sm:w-auto">
              {sentToIlsRow?.sentToIls ? (
                <Button
                  type="button"
                  variant="outline"
                  disabled={sentToIlsSaving}
                  onClick={() => void clearSentToIlsFromTracker()}
                >
                  Clear ILS mark
                </Button>
              ) : null}
            </div>
            <div className="flex w-full flex-wrap justify-end gap-2 sm:w-auto">
              <AlertDialogCancel disabled={sentToIlsSaving}>Cancel</AlertDialogCancel>
              <AlertDialogAction
                disabled={sentToIlsSaving || !sentToIlsConfirmChecked}
                onClick={(e) => {
                  e.preventDefault();
                  void saveSentToIlsFromTracker();
                }}
              >
                {sentToIlsSaving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                Save Sent to ILS
              </AlertDialogAction>
            </div>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog
        open={Boolean(reminderCompose)}
        onOpenChange={(open) => {
          if (!open && !manualReminderSendingId) setReminderCompose(null);
        }}
      >
        <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Preview action reminder</DialogTitle>
            <DialogDescription>
              Review and customize the message before sending to the{' '}
              {reminderCompose?.role === 'msw'
                ? 'social worker'
                : reminderCompose?.role === 'rn'
                  ? 'RN'
                  : 'next actor'}
              .
            </DialogDescription>
          </DialogHeader>
          {reminderCompose ? (
            <div className="space-y-4 text-sm">
              <div className="rounded-md border bg-slate-50 p-3 space-y-1">
                <div>
                  <span className="text-muted-foreground">To:</span>{' '}
                  <span className="font-medium">
                    {reminderCompose.recipientName || 'Recipient'} &lt;{reminderCompose.recipientEmail}
                    &gt;
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground">Role:</span>{' '}
                  {reminderCompose.roleLabel || reminderCompose.role}
                </div>
                <div>
                  <span className="text-muted-foreground">Member:</span>{' '}
                  {reminderCompose.memberName}
                  {reminderCompose.mrn ? ` · MRN ${reminderCompose.mrn}` : ''}
                </div>
                <div>
                  <span className="text-muted-foreground">Stage:</span> {reminderCompose.stageLabel}
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="reminder-override-to">
                  Test override To (optional dummy email)
                </Label>
                <Input
                  id="reminder-override-to"
                  type="email"
                  value={reminderCompose.overrideRecipientEmail}
                  onChange={(e) =>
                    setReminderCompose((prev) =>
                      prev ? { ...prev, overrideRecipientEmail: e.target.value } : prev
                    )
                  }
                  placeholder="Leave blank to use assigned SW/RN email"
                />
                <p className="text-[11px] text-muted-foreground">
                  If filled, the reminder is sent only to this address (for delivery testing).
                </p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="reminder-subject">Subject</Label>
                <Input
                  id="reminder-subject"
                  value={reminderCompose.subject}
                  onChange={(e) =>
                    setReminderCompose((prev) => (prev ? { ...prev, subject: e.target.value } : prev))
                  }
                />
                <button
                  type="button"
                  className="text-xs text-sky-700 underline underline-offset-2"
                  onClick={() =>
                    setReminderCompose((prev) =>
                      prev ? { ...prev, subject: prev.defaultSubject } : prev
                    )
                  }
                >
                  Reset subject
                </button>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="reminder-next-action">Next action (shown in email)</Label>
                <Textarea
                  id="reminder-next-action"
                  rows={3}
                  value={reminderCompose.nextAction}
                  onChange={(e) =>
                    setReminderCompose((prev) =>
                      prev ? { ...prev, nextAction: e.target.value } : prev
                    )
                  }
                />
                <button
                  type="button"
                  className="text-xs text-sky-700 underline underline-offset-2"
                  onClick={() =>
                    setReminderCompose((prev) =>
                      prev ? { ...prev, nextAction: prev.defaultNextAction } : prev
                    )
                  }
                >
                  Reset next action
                </button>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="reminder-note">Additional note (optional)</Label>
                <Textarea
                  id="reminder-note"
                  rows={3}
                  placeholder="Optional custom note for the MSW or RN…"
                  value={reminderCompose.additionalNote}
                  onChange={(e) =>
                    setReminderCompose((prev) =>
                      prev ? { ...prev, additionalNote: e.target.value } : prev
                    )
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label>Live preview</Label>
                <div className="rounded-md border bg-white p-3 whitespace-pre-wrap text-xs text-slate-700">
                  {[
                    `Hi ${reminderCompose.recipientName || 'Team member'},`,
                    '',
                    `You are the ${reminderCompose.roleLabel || 'recipient'} with the next step for ${
                      reminderCompose.memberName
                    }${reminderCompose.mrn ? ` (MRN: ${reminderCompose.mrn})` : ''}.`,
                    `Current stage: ${reminderCompose.stageLabel}`,
                    `Next action: ${reminderCompose.nextAction}`,
                    reminderCompose.additionalNote.trim()
                      ? `\n${reminderCompose.additionalNote.trim()}`
                      : '',
                    '',
                    `${reminderCompose.ctaLabel}: ${reminderCompose.actionUrl}`,
                  ]
                    .filter(Boolean)
                    .join('\n')}
                </div>
              </div>
            </div>
          ) : null}
          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              disabled={Boolean(manualReminderSendingId)}
              onClick={() => setReminderCompose(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={
                Boolean(manualReminderSendingId) ||
                !reminderCompose?.recipientEmail ||
                !clean(reminderCompose?.subject) ||
                !clean(reminderCompose?.nextAction)
              }
              onClick={() => void sendManualActionReminder()}
            >
              {manualReminderSendingId ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Sending…
                </>
              ) : (
                'Send reminder'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={Boolean(cancelInviteRow)}
        onOpenChange={(open) => {
          if (!open && !cancellingInviteId) {
            setCancelInviteRow(null);
            setCancelInviteReason('');
            setCancelInviteNotifySw(true);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cancel SW invite?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3 text-sm text-muted-foreground">
                <p>
                  Cancel the outstanding invite for{' '}
                  <span className="font-medium text-foreground">
                    {cancelInviteRow?.memberName || 'this member'}
                  </span>
                  {cancelInviteRow?.swEmail || cancelInviteRow?.sentToSwRecipient
                    ? ` (sent to ${cancelInviteRow.swEmail || cancelInviteRow.sentToSwRecipient})`
                    : ''}
                  . The social worker will no longer see this member in their portal queue.
                </p>
                <div className="space-y-2 rounded border bg-slate-50 p-3 text-left">
                  <label className="flex items-start gap-2 text-sm text-foreground">
                    <Checkbox
                      checked={cancelInviteNotifySw}
                      onCheckedChange={(checked) => setCancelInviteNotifySw(Boolean(checked))}
                      disabled={Boolean(cancellingInviteId)}
                    />
                    <span>Email cancellation notice to the social worker</span>
                  </label>
                  <div className="space-y-1">
                    <Label htmlFor="isp-tracker-cancel-reason">Optional note</Label>
                    <Textarea
                      id="isp-tracker-cancel-reason"
                      value={cancelInviteReason}
                      onChange={(e) => setCancelInviteReason(e.target.value)}
                      disabled={Boolean(cancellingInviteId) || !cancelInviteNotifySw}
                      placeholder="e.g. Reassigned to another social worker"
                      className="min-h-[72px]"
                    />
                  </div>
                </div>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={Boolean(cancellingInviteId)}>Keep invite</AlertDialogCancel>
            <AlertDialogAction
              className="bg-red-700 text-white hover:bg-red-800"
              disabled={Boolean(cancellingInviteId)}
              onClick={(e) => {
                e.preventDefault();
                void cancelSwInviteFromTracker();
              }}
            >
              {cancellingInviteId ? 'Cancelling…' : 'Cancel SW invite'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={Boolean(confirmDeleteRow)}
        onOpenChange={(open) => {
          if (!open && !deletingId) setConfirmDeleteRow(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirmDeleteRow?.source === 'invite'
                ? 'Remove member from ISP Tracker?'
                : 'Delete ISP record and start over?'}
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm text-muted-foreground">
                <p>
                  {confirmDeleteRow?.source === 'invite'
                    ? 'This removes the pending invite for '
                    : 'This soft-deletes the current ISP / ALFT workflow for '}
                  <span className="font-medium text-foreground">
                    {confirmDeleteRow?.memberName || 'this member'}
                  </span>
                  {confirmDeleteRow?.memberMrn && confirmDeleteRow.memberMrn !== '—'
                    ? ` (MRN ${confirmDeleteRow.memberMrn})`
                    : ''}
                  {confirmDeleteRow?.source === 'invite' ? ' from the ISP Tracker list.' : '.'}
                </p>
                <p>
                  {confirmDeleteRow?.source === 'invite'
                    ? 'You can undelete from ISP Activity Log, or send a new SW invite from ISP Workflow. Clinical files stay on the assignment.'
                    : 'Signature links are cancelled so the member can start over. Undelete from ISP Activity Log if this was accidental. Download logs are kept.'}
                </p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={Boolean(deletingId)}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={Boolean(deletingId)}
              onClick={(e) => {
                e.preventDefault();
                void deleteAndStartOver();
              }}
            >
              {deletingId ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              {confirmDeleteRow?.source === 'invite' ? 'Remove from tracker' : 'Delete & start over'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <BackToTop variant="both" />
    </div>
  );
}
