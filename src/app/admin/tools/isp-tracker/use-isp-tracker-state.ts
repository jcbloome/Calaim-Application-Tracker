import { ActionNeeded, IspRow, ListSort, StageIconFilterMode } from './isp-tracker-helpers';
import { type IspLayoutMode } from '@/lib/isp-layout-mode';
import { useRef, useState } from 'react';

export function useIspTrackerState() {
  const [rows, setRows] = useState<IspRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [showPendingOnly, setShowPendingOnly] = useState(false);
  const [stepFilter, setStepFilter] = useState<string>('all');
  const [stageIconFilterMode, setStageIconFilterMode] = useState<StageIconFilterMode>('action_needed');
  const [actionFilter, setActionFilter] = useState<'all' | ActionNeeded>('all');
  const [listSort, setListSort] = useState<ListSort>('name_asc');
  const [confirmDeleteRow, setConfirmDeleteRow] = useState<IspRow | null>(null);
  const [cancelInviteRow, setCancelInviteRow] = useState<IspRow | null>(null);
  const [cancelInviteNotifySw, setCancelInviteNotifySw] = useState(true);
  const [cancelInviteReason, setCancelInviteReason] = useState('');
  const [cancellingInviteId, setCancellingInviteId] = useState('');
  const [deletingId, setDeletingId] = useState('');
  const [deletingSupportFileKey, setDeletingSupportFileKey] = useState('');
  const [expandedRows, setExpandedRows] = useState<Record<string, boolean>>({});
  const [layoutMode, setLayoutMode] = useState<IspLayoutMode>('desktop');
  const [reminderSavingId, setReminderSavingId] = useState('');
  const [bulkReminderSaving, setBulkReminderSaving] = useState(false);
  const [manualReminderSendingId, setManualReminderSendingId] = useState('');
  const [reminderPreviewLoadingId, setReminderPreviewLoadingId] = useState('');
  const [reminderCompose, setReminderCompose] = useState<{
    row: IspRow;
    targetRole: 'auto' | 'msw' | 'rn';
    role: string;
    roleLabel: string;
    recipientEmail: string;
    recipientName: string;
    memberName: string;
    mrn: string;
    stageLabel: string;
    subject: string;
    defaultSubject: string;
    nextAction: string;
    defaultNextAction: string;
    additionalNote: string;
    textPreview: string;
    actionUrl: string;
    ctaLabel: string;
    /** Optional dummy/test override of the To address. */
    overrideRecipientEmail: string;
  } | null>(null);
  const [sentToIlsRow, setSentToIlsRow] = useState<IspRow | null>(null);
  const [sentToIlsDate, setSentToIlsDate] = useState('');
  const [sentToIlsConfirmChecked, setSentToIlsConfirmChecked] = useState(false);
  const [sentToIlsSaving, setSentToIlsSaving] = useState(false);
  const [refreshingSwRnContacts, setRefreshingSwRnContacts] = useState(false);
  /** Ignore stale loadRows results when Refresh / deps re-trigger mid-flight. */
  const loadGenRef = useRef(0);

  return {
    rows,
    setRows,
    loading,
    setLoading,
    error,
    setError,
    search,
    setSearch,
    showPendingOnly,
    setShowPendingOnly,
    stepFilter,
    setStepFilter,
    stageIconFilterMode,
    setStageIconFilterMode,
    actionFilter,
    setActionFilter,
    listSort,
    setListSort,
    confirmDeleteRow,
    setConfirmDeleteRow,
    cancelInviteRow,
    setCancelInviteRow,
    cancelInviteNotifySw,
    setCancelInviteNotifySw,
    cancelInviteReason,
    setCancelInviteReason,
    cancellingInviteId,
    setCancellingInviteId,
    deletingId,
    setDeletingId,
    deletingSupportFileKey,
    setDeletingSupportFileKey,
    expandedRows,
    setExpandedRows,
    layoutMode,
    setLayoutMode,
    reminderSavingId,
    setReminderSavingId,
    bulkReminderSaving,
    setBulkReminderSaving,
    manualReminderSendingId,
    setManualReminderSendingId,
    reminderPreviewLoadingId,
    setReminderPreviewLoadingId,
    reminderCompose,
    setReminderCompose,
    sentToIlsRow,
    setSentToIlsRow,
    sentToIlsDate,
    setSentToIlsDate,
    sentToIlsConfirmChecked,
    setSentToIlsConfirmChecked,
    sentToIlsSaving,
    setSentToIlsSaving,
    refreshingSwRnContacts,
    setRefreshingSwRnContacts,
    loadGenRef,
  };
}

export type IspTrackerState = ReturnType<typeof useIspTrackerState>;
