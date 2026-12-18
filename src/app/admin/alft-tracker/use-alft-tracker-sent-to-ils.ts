import type { AlftTrackerState } from './use-alft-tracker-state';
import type { useAlftTrackerQueue } from './use-alft-tracker-queue';
import { StandaloneUpload, ispProgressForUpload, toLabel } from './components/alft-tracker-helpers';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { useEffect, useMemo } from 'react';
import { useFirestore } from '@/firebase';
import { useToast } from '@/hooks/use-toast';

export function useAlftTrackerSentToIls({ state, queue, firestore, toast }: { state: AlftTrackerState; queue: ReturnType<typeof useAlftTrackerQueue>; firestore: ReturnType<typeof useFirestore>; toast: ReturnType<typeof useToast>['toast'] }) {
  const { swEmailPreviewOpen, swEmailPreviewRow, setSwEmailPreviewRow, swEmailPreviewEditableBody, setSwEmailPreviewEditableBody, editRow, setSentToIlsDate, setSentToIlsConfirmChecked, setSentToIlsDialogOpen, sentToIlsConfirmChecked, sentToIlsDate, setSentToIlsSaving, setRows, setEditRow, dummySendRnEmail, approvePreviewRow, rejectRow } = state;
  const { isEditRoute, editAssignmentRow, swEmailPreview, managerActionsOnly, rnActionsOnly, editRowLive, findAssignmentForUpload } = queue;

  useEffect(() => {
    if (!swEmailPreviewOpen || !isEditRoute || !editAssignmentRow) return;
    const currentMemberKey = String(swEmailPreviewRow?.memberId || swEmailPreviewRow?.id || '').trim();
    const editMemberKey = String(editAssignmentRow.memberId || editAssignmentRow.id || '').trim();
    if (currentMemberKey !== editMemberKey) {
      setSwEmailPreviewRow(editAssignmentRow);
    }
  }, [editAssignmentRow, isEditRoute, swEmailPreviewOpen, swEmailPreviewRow]);
  useEffect(() => {
    if (!swEmailPreviewOpen) return;
    if (String(swEmailPreviewEditableBody || '').trim()) return;
    const baseBody = String(swEmailPreview?.body || '').trim();
    if (baseBody) setSwEmailPreviewEditableBody(baseBody);
  }, [swEmailPreviewOpen, swEmailPreview?.body, swEmailPreviewEditableBody]);

  const workflowPageDescription = isEditRoute
    ? managerActionsOnly
      ? 'Review the full ISP below. Approve to notify RN, or reject back to SW with comments (email preview first).'
      : rnActionsOnly
        ? 'Editable ALFT for this member. Review, edit if needed, then complete RN signature.'
        : 'Single-member workflow page. Complete edits and actions for this member only.'
    : managerActionsOnly
      ? 'Select a member name to review their submitted ISP / ALFT.'
      : rnActionsOnly
        ? 'Members ready for RN review/signature only. Open a name to view and edit the ALFT in ALFT Detail Tracker.'
        : 'Plan A + Plan B workflow: SW submits/signs, ALFT manager reviews, sends to Leslie for final RN changes/signature, then John final review, then send/print to Jocelyn.';

  const editIspProgress = useMemo(() => {
    const base = editRowLive || editRow;
    const assignment = editRow ? findAssignmentForUpload(editRow) : null;
    const merged = {
      ...(base || {}),
      sentToIls: Boolean(
        (base as any)?.sentToIls ||
          (base as any)?.coverSheetPackageSentAt ||
          (base as any)?.coverSheetPackageSentAtIso ||
          (assignment as any)?.sentToIls ||
          (assignment as any)?.coverSheetPackageSentAt ||
          (assignment as any)?.coverSheetPackageSentAtIso
      ),
      sentToIlsAtIso:
        toLabel((base as any)?.sentToIlsAtIso) ||
        toLabel((base as any)?.coverSheetPackageSentAtIso) ||
        toLabel((assignment as any)?.sentToIlsAtIso) ||
        toLabel((assignment as any)?.coverSheetPackageSentAtIso) ||
        null,
      sentToIlsManual: Boolean((base as any)?.sentToIlsManual || (assignment as any)?.sentToIlsManual),
    };
    return ispProgressForUpload(merged);
  }, [editRow, editRowLive, findAssignmentForUpload]);

  const sentToIlsStatusMeta = useMemo(() => {
    const base = editRowLive || editRow;
    const assignment = editRow ? findAssignmentForUpload(editRow) : null;
    const iso =
      toLabel((base as any)?.sentToIlsAtIso) ||
      toLabel((assignment as any)?.sentToIlsAtIso) ||
      toLabel((base as any)?.coverSheetPackageSentAtIso) ||
      toLabel((assignment as any)?.coverSheetPackageSentAtIso);
    const sent = Boolean(
      (base as any)?.sentToIls ||
        (assignment as any)?.sentToIls ||
        (base as any)?.coverSheetPackageSentAt ||
        (assignment as any)?.coverSheetPackageSentAt ||
        iso
    );
    const manual = Boolean((base as any)?.sentToIlsManual || (assignment as any)?.sentToIlsManual);
    let dateLabel = '';
    if (iso) {
      const d = new Date(iso);
      if (!Number.isNaN(d.getTime())) {
        dateLabel = d.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
      } else if (iso.length >= 10) {
        dateLabel = iso.slice(0, 10);
      }
    }
    return { sent, manual, dateLabel, iso };
  }, [editRow, editRowLive, findAssignmentForUpload]);

  const openSentToIlsDialog = () => {
    const base = editRowLive || editRow;
    const assignment = editRow ? findAssignmentForUpload(editRow) : null;
    const existingIso =
      toLabel((base as any)?.sentToIlsAtIso) ||
      toLabel((assignment as any)?.sentToIlsAtIso) ||
      toLabel((base as any)?.coverSheetPackageSentAtIso) ||
      toLabel((assignment as any)?.coverSheetPackageSentAtIso);
    const alreadySent = Boolean(
      (base as any)?.sentToIls ||
        (assignment as any)?.sentToIls ||
        (base as any)?.coverSheetPackageSentAt ||
        (assignment as any)?.coverSheetPackageSentAt
    );
    setSentToIlsDate(existingIso ? existingIso.slice(0, 10) : new Date().toISOString().slice(0, 10));
    setSentToIlsConfirmChecked(alreadySent);
    setSentToIlsDialogOpen(true);
  };

  const saveSentToIlsFromAlft = async () => {
    if (!firestore || !editRow?.id) return;
    if (!sentToIlsConfirmChecked) {
      toast({
        variant: 'destructive',
        title: 'Confirmation required',
        description: 'Check the box to confirm this ISP was sent to ILS.',
      });
      return;
    }
    const memberId =
      toLabel(findAssignmentForUpload(editRow)?.memberId) ||
      toLabel((editRow as any)?.memberId) ||
      '';
    const ymd = toLabel(sentToIlsDate) || new Date().toISOString().slice(0, 10);
    const iso = `${ymd}T12:00:00.000Z`;
    setSentToIlsSaving(true);
    try {
      const stamp = {
        sentToIls: true,
        sentToIlsAt: serverTimestamp(),
        sentToIlsAtIso: iso,
        sentToIlsManual: true,
        sentToIlsMarkedAt: serverTimestamp(),
        // Clear admin action queue — workflow is past Final / Download.
        workflowStatus: 'completed_sent_to_ils',
        updatedAt: serverTimestamp(),
      };
      if (memberId) {
        await setDoc(doc(firestore, 'alft_assignments', memberId), stamp, { merge: true });
      }
      await setDoc(doc(firestore, 'standalone_upload_submissions', editRow.id), stamp, { merge: true });
      const patch = {
        sentToIls: true,
        sentToIlsAtIso: iso,
        sentToIlsManual: true,
        workflowStatus: 'completed_sent_to_ils',
      };
      setRows((prev) => prev.map((r) => (r.id === editRow.id ? ({ ...r, ...patch } as StandaloneUpload) : r)));
      setEditRow((prev) => (prev?.id === editRow.id ? ({ ...prev, ...patch } as StandaloneUpload) : prev));
      setSentToIlsDialogOpen(false);
      toast({
        title: 'Marked Sent to ILS',
        description: `Removed from admin action queue. Status updated as of ${ymd}.`,
        className: 'bg-green-100 text-green-900 border-green-200',
      });
      if (managerActionsOnly) {
        window.location.assign('/admin/alft-tracker?managerActions=1');
      }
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
  const approveRnEmail =
    String(dummySendRnEmail || '').trim() ||
    String((approvePreviewRow || editRow)?.alftRnEmail || '').trim() ||
    'leslie@carehomefinders.com';
  const approveRnName =
    String((approvePreviewRow || editRow)?.alftRnName || '').trim() ||
    (String(dummySendRnEmail || '').trim() ? 'Dummy Recipient' : 'Leslie (RN)');
  const rejectAssignment = rejectRow ? findAssignmentForUpload(rejectRow) : null;
  const rejectSwEmail =
    String(rejectRow?.uploaderEmail || '').trim() ||
    String(rejectAssignment?.assignedSwEmail || '').trim() ||
    '(no SW email on file)';
  const rejectSwName =
    String(rejectRow?.uploaderName || '').trim() ||
    String(rejectAssignment?.assignedSwName || '').trim() ||
    'Social Worker';

  return {
    workflowPageDescription,
    editIspProgress,
    sentToIlsStatusMeta,
    openSentToIlsDialog,
    saveSentToIlsFromAlft,
    approveRnEmail,
    approveRnName,
    rejectAssignment,
    rejectSwEmail,
    rejectSwName,
  } as const;
}
