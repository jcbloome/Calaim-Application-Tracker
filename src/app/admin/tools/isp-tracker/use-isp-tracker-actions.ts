import type { IspTrackerState } from './use-isp-tracker-state';
import type { useIspTrackerLoader } from './use-isp-tracker-loader';
import { IspMemberSupportFile, IspRow, clean, formatLastActionReminderLabel, parseIspMemberSupportFiles } from './isp-tracker-helpers';
import { deleteObject, ref } from 'firebase/storage';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { formatIspWorkflowActivityLabel } from '@/lib/isp-workflow-activity';
import { useAuth, useFirestore, useStorage } from '@/firebase';
import { useMemo } from 'react';
import { useToast } from '@/hooks/use-toast';

export function useIspTrackerActions({ state, loader, firestore, storage, auth, toast }: { state: IspTrackerState; loader: ReturnType<typeof useIspTrackerLoader>; firestore: ReturnType<typeof useFirestore>; storage: ReturnType<typeof useStorage>; auth: ReturnType<typeof useAuth>; toast: ReturnType<typeof useToast>['toast'] }) {
  const { setSentToIlsRow, setSentToIlsDate, setSentToIlsConfirmChecked, sentToIlsRow, sentToIlsConfirmChecked, sentToIlsDate, setSentToIlsSaving, setRows, setReminderSavingId, rows, setBulkReminderSaving, setReminderPreviewLoadingId, setReminderCompose, cancelInviteRow, setCancellingInviteId, cancelInviteReason, cancelInviteNotifySw, setCancelInviteRow, setCancelInviteReason, setCancelInviteNotifySw, reminderCompose, setManualReminderSendingId, setDeletingSupportFileKey, confirmDeleteRow, setDeletingId, setConfirmDeleteRow } = state;
  const { loadRows } = loader;

  const openSentToIlsDialog = (row: IspRow) => {
    const existingIso = clean(row.sentToIlsAtIso);
    setSentToIlsRow(row);
    setSentToIlsDate(existingIso ? existingIso.slice(0, 10) : new Date().toISOString().slice(0, 10));
    setSentToIlsConfirmChecked(Boolean(row.sentToIls));
  };

  const saveSentToIlsFromTracker = async () => {
    if (!firestore || !sentToIlsRow) return;
    const memberId = clean(sentToIlsRow.memberId);
    if (!memberId) {
      toast({
        variant: 'destructive',
        title: 'Missing member id',
        description: 'Cannot update Sent to ILS without a member id.',
      });
      return;
    }
    if (!sentToIlsConfirmChecked) {
      toast({
        variant: 'destructive',
        title: 'Confirmation required',
        description: 'Check the box to confirm this ISP was sent to ILS.',
      });
      return;
    }
    const ymd = clean(sentToIlsDate) || new Date().toISOString().slice(0, 10);
    const iso = `${ymd}T12:00:00.000Z`;
    setSentToIlsSaving(true);
    try {
      const stamp = {
        sentToIls: true,
        sentToIlsAt: serverTimestamp(),
        sentToIlsAtIso: iso,
        sentToIlsManual: true,
        sentToIlsMarkedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(doc(firestore, 'alft_assignments', memberId), stamp, { merge: true });
      if (sentToIlsRow.source === 'intake' && sentToIlsRow.id && !sentToIlsRow.id.startsWith('invite:')) {
        await setDoc(doc(firestore, 'standalone_upload_submissions', sentToIlsRow.id), stamp, {
          merge: true,
        });
      }
      setRows((prev) =>
        prev.map((r) =>
          clean(r.memberId) === memberId || r.id === sentToIlsRow.id
            ? { ...r, sentToIls: true, sentToIlsAtIso: iso, sentToIlsManual: true }
            : r
        )
      );
      setSentToIlsRow(null);
      toast({
        title: 'Marked Sent to ILS',
        description: `${sentToIlsRow.memberName}: archived as of ${ymd} (hidden from active tracker).`,
        className: 'bg-green-100 text-green-900 border-green-200',
      });
    } catch (e: any) {
      toast({
        variant: 'destructive',
        title: 'Could not update Sent to ILS',
        description: String(e?.message || e),
      });
    } finally {
      setSentToIlsSaving(false);
    }
  };

  const clearSentToIlsFromTracker = async () => {
    if (!firestore || !sentToIlsRow) return;
    const memberId = clean(sentToIlsRow.memberId);
    if (!memberId) return;
    setSentToIlsSaving(true);
    try {
      const clearStamp = {
        sentToIls: false,
        sentToIlsAt: null,
        sentToIlsAtIso: null,
        sentToIlsManual: false,
        updatedAt: serverTimestamp(),
      };
      await setDoc(doc(firestore, 'alft_assignments', memberId), clearStamp, { merge: true });
      if (sentToIlsRow.source === 'intake' && sentToIlsRow.id && !sentToIlsRow.id.startsWith('invite:')) {
        await setDoc(doc(firestore, 'standalone_upload_submissions', sentToIlsRow.id), clearStamp, {
          merge: true,
        });
      }
      setRows((prev) =>
        prev.map((r) =>
          clean(r.memberId) === memberId || r.id === sentToIlsRow.id
            ? { ...r, sentToIls: false, sentToIlsAtIso: '', sentToIlsManual: false }
            : r
        )
      );
      setSentToIlsRow(null);
      toast({
        title: 'Cleared Sent to ILS',
        description: `${sentToIlsRow.memberName}: ILS status set back to pending.`,
      });
    } catch (e: any) {
      toast({
        variant: 'destructive',
        title: 'Could not clear Sent to ILS',
        description: String(e?.message || e),
      });
    } finally {
      setSentToIlsSaving(false);
    }
  };

  const persistReminderEnabled = async (memberId: string, enabled: boolean) => {
    if (!firestore || !memberId) throw new Error('Missing member');
    await setDoc(
      doc(firestore, 'alft_assignments', memberId),
      {
        memberId,
        dailyActionReminderEnabled: enabled,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  };

  const toggleRowReminder = async (row: IspRow) => {
    const memberId = clean(row.memberId);
    if (!memberId || !firestore) {
      toast({
        variant: 'destructive',
        title: 'Cannot update reminder',
        description: 'This row is missing a member id.',
      });
      return;
    }
    const next = !row.dailyActionReminderEnabled;
    setReminderSavingId(row.id);
    try {
      await persistReminderEnabled(memberId, next);
      setRows((prev) =>
        prev.map((r) =>
          clean(r.memberId) === memberId ? { ...r, dailyActionReminderEnabled: next } : r
        )
      );
      toast({
        title: next ? 'Daily reminder on' : 'Daily reminder off',
        description: `${row.memberName}: emails ${next ? 'enabled' : 'disabled'} (9 AM PT).`,
      });
    } catch (e: any) {
      toast({
        variant: 'destructive',
        title: 'Reminder update failed',
        description: String(e?.message || e),
      });
    } finally {
      setReminderSavingId('');
    }
  };

  const setBulkReminders = async (enabled: boolean) => {
    if (!firestore) return;
    const targets = rows.filter((r) => clean(r.memberId));
    if (!targets.length) return;
    setBulkReminderSaving(true);
    try {
      const uniqueMemberIds = Array.from(new Set(targets.map((r) => clean(r.memberId))));
      for (let i = 0; i < uniqueMemberIds.length; i += 20) {
        const chunk = uniqueMemberIds.slice(i, i + 20);
        await Promise.all(chunk.map((memberId) => persistReminderEnabled(memberId, enabled)));
      }
      setRows((prev) => prev.map((r) => ({ ...r, dailyActionReminderEnabled: enabled })));
      toast({
        title: enabled ? 'Reminders on for all' : 'Reminders off for all',
        description: `Updated ${uniqueMemberIds.length} member${uniqueMemberIds.length === 1 ? '' : 's'}.`,
      });
    } catch (e: any) {
      toast({
        variant: 'destructive',
        title: 'Bulk reminder update failed',
        description: String(e?.message || e),
      });
      await loadRows();
    } finally {
      setBulkReminderSaving(false);
    }
  };

  const openActionReminderPreview = async (
    row: IspRow,
    targetRole: 'auto' | 'msw' | 'rn'
  ) => {
    const memberId = clean(row.memberId);
    const user = auth?.currentUser;
    if (!memberId || !user) {
      toast({
        variant: 'destructive',
        title: 'Cannot preview reminder',
        description: !user ? 'Please sign in again.' : 'This row is missing a member id.',
      });
      return;
    }
    setReminderPreviewLoadingId(row.id);
    try {
      const idToken = await user.getIdToken();
      const res = await fetch('/api/alft/reminders/send-action-needed', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken, memberId, targetRole, preview: true }),
      });
      const data = (await res.json().catch(() => ({}))) as any;
      if (!res.ok || !data?.success) {
        throw new Error(String(data?.error || `Preview failed (HTTP ${res.status})`));
      }
      setReminderCompose({
        row,
        targetRole,
        role: String(data.role || targetRole),
        roleLabel: String(data.roleLabel || ''),
        recipientEmail: String(data.recipientEmail || ''),
        recipientName: String(data.recipientName || ''),
        memberName: String(data.memberName || row.memberName || 'Member'),
        mrn: String(data.mrn || row.memberMrn || ''),
        stageLabel: String(data.stageLabel || ''),
        subject: String(data.subject || data.defaultSubject || ''),
        defaultSubject: String(data.defaultSubject || data.subject || ''),
        nextAction: String(data.nextAction || data.defaultNextAction || ''),
        defaultNextAction: String(data.defaultNextAction || data.nextAction || ''),
        additionalNote: '',
        textPreview: String(data.textPreview || ''),
        actionUrl: String(data.actionUrl || ''),
        ctaLabel: String(data.ctaLabel || 'Open'),
        overrideRecipientEmail: '',
      });
    } catch (e: any) {
      toast({
        variant: 'destructive',
        title: 'Could not load reminder preview',
        description: String(e?.message || e),
      });
    } finally {
      setReminderPreviewLoadingId('');
    }
  };

  const cancelSwInviteFromTracker = async () => {
    const row = cancelInviteRow;
    const memberId = clean(row?.memberId);
    const user = auth?.currentUser;
    if (!row || !memberId || !user) {
      toast({
        variant: 'destructive',
        title: 'Cannot cancel invite',
        description: !user ? 'Please sign in again.' : 'This row is missing a member id.',
      });
      return;
    }
    setCancellingInviteId(row.id);
    try {
      const idToken = await user.getIdToken();
      const res = await fetch('/api/alft/assignment/cancel-sw-invite', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          memberId,
          reason: clean(cancelInviteReason) || undefined,
          notifySw: cancelInviteNotifySw,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as any;
      if (!res.ok || !data?.success) {
        throw new Error(String(data?.error || `Cancel failed (HTTP ${res.status})`));
      }
      toast({
        title: 'ISP request cancelled',
        description:
          String(data?.message || '') ||
          `${row.memberName}: social worker will no longer see this in their portal.`,
        className: 'bg-green-100 text-green-900 border-green-200',
      });
      setCancelInviteRow(null);
      setCancelInviteReason('');
      setCancelInviteNotifySw(true);
      await loadRows();
    } catch (e: any) {
      toast({
        variant: 'destructive',
        title: 'Could not cancel SW invite',
        description: String(e?.message || e),
      });
    } finally {
      setCancellingInviteId('');
    }
  };

  const sendManualActionReminder = async () => {
    const compose = reminderCompose;
    if (!compose) return;
    const memberId = clean(compose.row.memberId);
    const user = auth?.currentUser;
    if (!memberId || !user) {
      toast({
        variant: 'destructive',
        title: 'Cannot send reminder',
        description: !user ? 'Please sign in again.' : 'This row is missing a member id.',
      });
      return;
    }
    setManualReminderSendingId(compose.row.id);
    try {
      const idToken = await user.getIdToken();
      const res = await fetch('/api/alft/reminders/send-action-needed', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          idToken,
          memberId,
          targetRole: compose.targetRole,
          customSubject: clean(compose.subject),
          customNextAction: clean(compose.nextAction),
          additionalNote: clean(compose.additionalNote),
          overrideRecipientEmail: clean(compose.overrideRecipientEmail) || undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as any;
      if (!res.ok || !data?.success) {
        throw new Error(String(data?.error || `Send failed (HTTP ${res.status})`));
      }
      const roleLabel =
        data?.role === 'msw' ? 'Social worker' : data?.role === 'rn' ? 'RN' : data?.role === 'admin' ? 'Admin' : 'Recipient';
      const deliveredTo = String(data?.recipientEmail || '');
      toast({
        title: 'Email sent successfully',
        description: `${roleLabel} · ${deliveredTo}${
          data?.overrideUsed ? ' (test override)' : ''
        }${data?.stageLabel ? ` · ${data.stageLabel}` : ''}. Logged in Admin → Email Logs.`,
        className: 'bg-green-100 text-green-900 border-green-200',
      });
      const nowMs = Date.now();
      const nextLabel = formatLastActionReminderLabel(
        nowMs,
        String(data?.role || ''),
        deliveredTo
      );
      const reminderLogEntry = {
        event: 'action_needed_reminder_sent',
        atIso: new Date(nowMs).toISOString(),
        byName: clean(user.displayName) || clean(user.email) || null,
        byEmail: clean(user.email) || null,
        recipientEmail: deliveredTo || null,
        details: `Manual ${String(data?.role || 'msw')} reminder: ${String(data?.stageLabel || 'action needed')}`,
        isResend: true,
      };
      setRows((prev) =>
        prev.map((r) =>
          clean(r.memberId) === memberId
            ? {
                ...r,
                lastActionReminderAtMs: nowMs,
                lastActionReminderLabel: nextLabel,
                activityLog: [reminderLogEntry, ...(Array.isArray(r.activityLog) ? r.activityLog : [])],
                latestActivityLabel: formatIspWorkflowActivityLabel(reminderLogEntry),
              }
            : r
        )
      );
      setReminderCompose(null);
      // Refresh from Firestore so ISP log stays in sync with persisted activity.
      void loadRows();
    } catch (e: any) {
      toast({
        variant: 'destructive',
        title: 'Could not send reminder',
        description: String(e?.message || e),
      });
    } finally {
      setManualReminderSendingId('');
    }
  };

  const allRemindersOn = useMemo(
    () => rows.length > 0 && rows.every((r) => r.dailyActionReminderEnabled),
    [rows]
  );
  const remindersOnCount = useMemo(
    () => rows.filter((r) => r.dailyActionReminderEnabled).length,
    [rows]
  );

  const removeMemberSupportFile = async (row: IspRow, file: IspMemberSupportFile) => {
    const memberId = clean(row.memberId);
    if (!memberId || !firestore) {
      toast({ variant: 'destructive', title: 'Missing member assignment' });
      return;
    }
    if (
      !window.confirm(
        `Remove “${file.label || file.fileName || 'file'}” from ${row.memberName}'s files?`
      )
    ) {
      return;
    }
    const fileKey = `${row.id}:${file.id}`;
    setDeletingSupportFileKey(fileKey);
    try {
      if (storage && file.storagePath) {
        try {
          await deleteObject(ref(storage, file.storagePath));
        } catch (storageError: any) {
          const code = String(storageError?.code || '');
          if (code !== 'storage/object-not-found') {
            console.warn('ISP tracker support file storage delete:', storageError);
          }
        }
      }
      const assignmentRef = doc(firestore, 'alft_assignments', memberId);
      const snap = await getDoc(assignmentRef);
      const existing = snap.exists()
        ? parseIspMemberSupportFiles((snap.data() as any)?.swPortalSupportFiles)
        : row.supportFiles || [];
      const nextRaw = existing
        .filter((entry) => {
          if (file.id && entry.id && entry.id === file.id) return false;
          if (file.downloadURL && entry.downloadURL === file.downloadURL) return false;
          if (file.storagePath && entry.storagePath && entry.storagePath === file.storagePath) {
            return false;
          }
          return true;
        })
        .map((entry) => entry.raw);
      await setDoc(
        assignmentRef,
        {
          memberId,
          swPortalSupportFiles: nextRaw,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      const nextFiles = parseIspMemberSupportFiles(nextRaw);
      setRows((prev) =>
        prev.map((r) =>
          clean(r.memberId) === memberId ? { ...r, supportFiles: nextFiles } : r
        )
      );
      toast({
        title: 'File removed',
        description: `${file.label || file.fileName || 'File'} removed from member files.`,
        className: 'bg-green-100 text-green-900 border-green-200',
      });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Could not remove file',
        description: String(error?.message || error),
      });
    } finally {
      setDeletingSupportFileKey('');
    }
  };

  const deleteAndStartOver = async () => {
    const row = confirmDeleteRow;
    if (!row?.id) return;
    const user = auth.currentUser;
    if (!user) {
      toast({
        title: 'Sign-in required',
        description: 'Please sign in again before deleting.',
        variant: 'destructive',
      });
      return;
    }

    setDeletingId(row.id);
    try {
      const idToken = await user.getIdToken();
      if (row.source === 'invite') {
        const memberId = clean(row.memberId);
        if (!memberId) throw new Error('Missing member id for invite row');
        const res = await fetch('/api/alft/assignment/remove-from-tracker', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${idToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ memberId }),
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok || !body?.success) {
          throw new Error(String(body?.error || 'Delete failed'));
        }
        setRows((prev) => prev.filter((r) => r.id !== row.id && r.memberId !== memberId));
        setConfirmDeleteRow(null);
        toast({
          title: 'Removed from ISP Tracker',
          description: `${row.memberName} was removed. Use ISP Activity Log → Undelete if this was accidental.`,
        });
        return;
      }

      const res = await fetch('/api/alft/intake/delete', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ intakeId: row.id }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body?.success) {
        throw new Error(String(body?.error || 'Delete failed'));
      }
      // Drop every row for this member (intake + any invite ghost from assignment).
      const memberId = clean(row.memberId);
      setRows((prev) =>
        prev.filter((r) => r.id !== row.id && (!memberId || r.memberId !== memberId))
      );
      setConfirmDeleteRow(null);
      toast({
        title: 'ISP record removed',
        description: `${row.memberName} can start over. Undelete from ISP Activity Log if needed.`,
      });
    } catch (e: any) {
      toast({
        title: 'Could not delete ISP record',
        description: String(e?.message || e),
        variant: 'destructive',
      });
    } finally {
      setDeletingId('');
    }
  };

  return {
    openSentToIlsDialog,
    saveSentToIlsFromTracker,
    clearSentToIlsFromTracker,
    persistReminderEnabled,
    toggleRowReminder,
    setBulkReminders,
    openActionReminderPreview,
    cancelSwInviteFromTracker,
    sendManualActionReminder,
    allRemindersOn,
    remindersOnCount,
    removeMemberSupportFile,
    deleteAndStartOver,
  };
}
