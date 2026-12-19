// Decline-email composer for the ILS MIF consolidator (Northern bulk decline + resend flows).
// Extracted from page.tsx; handler bodies are unchanged. Page state is passed in explicitly.
import { useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { Firestore } from 'firebase/firestore';
import type { useToast } from '@/hooks/use-toast';
import type { useUser } from '@/firebase';
import { isNorthernCounty, IlsMifMasterRow, annotateIlsMifRowsWithCaspioMembers, isIlsMifRowInCaspio, NORTHERN_DECLINE_CONFIRM_THRESHOLD, ILS_MIF_FIRESTORE_DECLINE_BATCH_SIZE, ILS_MIF_DECLINED_COLLECTION, ILS_MIF_NORTHERN_DECLINE_BATCHES_COLLECTION, type IlsMifAuditAction } from '@/lib/ils-mif-parse';
import { memberKey, stubMasterRowFromDeclinedIdentity } from './consolidator-helpers';
import { fetchKaiserMembers } from '@/lib/fetch-kaiser-members';
import { buildIlsBulkOutOfCountyDeclineSubject, buildIlsBulkOutOfCountyDeclineTextBody, buildIlsDecisionTextBody, buildIlsDecisionSubject, ILS_DECISION_TO, ILS_DECISION_CC } from '@/lib/ils-decision-email';
import { NorthernDeclineBatchRecord, DeclinedMemberRecord, buildIlsMifDedupeKey, FilterMode } from './consolidator-types';
import { writeBatch, commitWriteBatchThrottled } from '@/lib/firestore-batch-throttle';
import { doc, serverTimestamp, addDoc, collection } from 'firebase/firestore';
import { firebaseAuthHeaders } from '@/lib/admin-fetch';

type Toast = ReturnType<typeof useToast>['toast'];
type AuthUser = ReturnType<typeof useUser>['user'];

export type UseDeclineComposerParams = {
  toast: Toast;
  user: AuthUser;
  firestore: Firestore | null;
  rows: IlsMifMasterRow[];
  setRows: Dispatch<SetStateAction<IlsMifMasterRow[]>>;
  hasCheckedCaspio: boolean;
  setHasCheckedCaspio: (value: boolean) => void;
  selectedNorthernForDecline: IlsMifMasterRow[];
  declinedKeys: Set<string>;
  declinedMembers: DeclinedMemberRecord[];
  selectedDeclinedMemberIds: Record<string, boolean>;
  setSelectedDeclinedMemberIds: (value: Record<string, boolean>) => void;
  setViewedNorthernBatch: (value: NorthernDeclineBatchRecord | null) => void;
  setFilter: (value: FilterMode) => void;
  setNorthernOnly: (value: boolean) => void;
  activeRunId: string;
  loadRunsAndDeclined: () => Promise<unknown>;
  writeIlsMifAudit: (action: IlsMifAuditAction, summary: string, extra?: Record<string, unknown>) => Promise<void>;
};

export function useDeclineComposer({
  toast,
  user,
  firestore,
  rows,
  setRows,
  hasCheckedCaspio,
  setHasCheckedCaspio,
  selectedNorthernForDecline,
  declinedKeys,
  declinedMembers,
  selectedDeclinedMemberIds,
  setSelectedDeclinedMemberIds,
  setViewedNorthernBatch,
  setFilter,
  setNorthernOnly,
  activeRunId,
  loadRunsAndDeclined,
  writeIlsMifAudit,
}: UseDeclineComposerParams) {
  const [isSendingDeclines, setIsSendingDeclines] = useState(false);
  const [declineComposerOpen, setDeclineComposerOpen] = useState(false);
  const [declineComposerRows, setDeclineComposerRows] = useState<IlsMifMasterRow[]>([]);
  const [declineComposerSubject, setDeclineComposerSubject] = useState('');
  const [declineComposerBody, setDeclineComposerBody] = useState('');
  const [declineComposerIsResend, setDeclineComposerIsResend] = useState(false);
  /** false = read-only preview; true = editable subject/body */
  const [declineComposerShowEditor, setDeclineComposerShowEditor] = useState(false);
  const [declineComposerCaspioBlocked, setDeclineComposerCaspioBlocked] = useState<IlsMifMasterRow[]>([]);
  const [isCheckingDeclineCaspio, setIsCheckingDeclineCaspio] = useState(false);
  const [declinePreviewApproved, setDeclinePreviewApproved] = useState(false);
  const [viewedDeclineEmail, setViewedDeclineEmail] = useState<DeclinedMemberRecord | null>(null);
  const [declineConfirmTyped, setDeclineConfirmTyped] = useState('');

  const openNorthernDeclineComposer = () => {
    if (!hasCheckedCaspio) {
      toast({
        variant: 'destructive',
        title: 'Consolidate / Check Caspio first',
        description: 'Upload MIFs and wait for the Caspio check so New vs existing is known before sending northern denials.',
      });
      return;
    }
    const toSend =
      selectedNorthernForDecline.length > 0
        ? selectedNorthernForDecline
        : rows.filter(
            (row) =>
              isNorthernCounty(row.memberCounty) &&
              !row.caspioExists &&
              !row.caspioOtherPlanExists &&
              row.mergeStatus !== 'already_in_caspio' &&
              row.mergeStatus !== 'duplicate_in_batch' &&
              !declinedKeys.has(memberKey(row))
          );
    if (!toSend.length) {
      toast({
        variant: 'destructive',
        title: 'No northern members to decline',
        description:
          'Only Northern California members not already in Caspio (and not previously declined) are eligible. Check Caspio, then filter Northern not in Caspio.',
      });
      return;
    }
    void prepareDeclineComposer(toSend, { isResend: false });
  };

  const prepareDeclineComposer = async (
    candidates: IlsMifMasterRow[],
    options: {
      isResend: boolean;
      subject?: string;
      body?: string;
    }
  ) => {
    if (!candidates.length) {
      toast({
        variant: 'destructive',
        title: 'Nothing to decline',
        description: 'No members were provided for the denial email.',
      });
      return;
    }

    setIsCheckingDeclineCaspio(true);
    try {
      const authHeaders = await firebaseAuthHeaders().catch(() => ({}));
      const { members: kaiserMembers } = await fetchKaiserMembers({
        requireNonEmpty: true,
        headers: authHeaders,
        retryAction: 'try Bulk Email Denial again',
      });
      const annotated = annotateIlsMifRowsWithCaspioMembers(candidates, kaiserMembers);

      // Keep master list Caspio flags current for anyone we just probed.
      setRows((prev) => {
        const byRowId = new Map(annotated.map((row) => [row.rowId, row]));
        const byKey = new Map(annotated.map((row) => [memberKey(row), row]));
        let changed = false;
        const next = prev.map((row): IlsMifMasterRow => {
          const hit = byRowId.get(row.rowId) || byKey.get(memberKey(row));
          if (!hit) return row;
          if (
            Boolean(row.caspioExists) === Boolean(hit.caspioExists) &&
            row.mergeStatus === hit.mergeStatus &&
            String(row.caspioMatchLabel || '') === String(hit.caspioMatchLabel || '') &&
            String(row.caspioMatchedClientId2 || '') === String(hit.caspioMatchedClientId2 || '')
          ) {
            return row;
          }
          changed = true;
          return {
            ...row,
            caspioExists: Boolean(hit.caspioExists),
            mergeStatus:
              hit.mergeStatus === 'already_in_caspio' || hit.caspioExists
                ? 'already_in_caspio'
                : row.mergeStatus === 'duplicate_in_batch'
                  ? row.mergeStatus
                  : hit.mergeStatus || row.mergeStatus,
            caspioMatchLabel: hit.caspioMatchLabel || row.caspioMatchLabel,
            caspioMatchedClientId2: hit.caspioMatchedClientId2 || row.caspioMatchedClientId2,
            caspioMatchedBy: hit.caspioMatchedBy || row.caspioMatchedBy,
            caspioCalAIMStatus: hit.caspioCalAIMStatus || row.caspioCalAIMStatus,
            caspioKaiserStatus: hit.caspioKaiserStatus || row.caspioKaiserStatus,
          };
        });
        return changed ? next : prev;
      });
      setHasCheckedCaspio(true);

      const blocked = annotated.filter((row) => isIlsMifRowInCaspio(row));
      const eligible = annotated.filter((row) => !isIlsMifRowInCaspio(row));

      if (!eligible.length) {
        toast({
          variant: 'destructive',
          title: 'All selected members are already in Caspio',
          description:
            blocked.length === 1
              ? `${blocked[0].memberLastName}, ${blocked[0].memberFirstName} matched Kaiser Caspio — denial skipped.`
              : `${blocked.length} members matched Kaiser Caspio — none left to decline.`,
        });
        setDeclineComposerCaspioBlocked([]);
        return;
      }

      const members = eligible.map((row) => ({
        memberName: `${row.memberFirstName} ${row.memberLastName}`.trim(),
        memberMrn: row.memberMrn,
        memberCounty: row.memberCounty,
      }));
      const defaultSubject = buildIlsBulkOutOfCountyDeclineSubject(members.length);
      const defaultBody = buildIlsBulkOutOfCountyDeclineTextBody({ members });

      // If the prior subject/body still matches the original candidate count, rebuild for eligible set.
      const priorSubject = String(options.subject || '').trim();
      const priorBody = String(options.body || '').trim();
      const shouldRebuildDefaults =
        !options.isResend ||
        !priorSubject ||
        !priorBody ||
        blocked.length > 0 ||
        candidates.length !== eligible.length;

      setViewedDeclineEmail(null);
      setViewedNorthernBatch(null);
      setDeclineComposerIsResend(options.isResend);
      setDeclineComposerShowEditor(false);
      setDeclineComposerRows(eligible);
      setDeclineComposerCaspioBlocked(blocked);
      setDeclineComposerSubject(
        shouldRebuildDefaults
          ? defaultSubject
          : priorSubject || defaultSubject
      );
      setDeclineComposerBody(shouldRebuildDefaults ? defaultBody : priorBody || defaultBody);
      setDeclinePreviewApproved(false);
      setDeclineConfirmTyped('');
      setDeclineComposerOpen(true);

      if (blocked.length) {
        toast({
          title: `Excluded ${blocked.length} already in Caspio`,
          description: `Live Kaiser check flagged ${blocked.length} member(s). They are listed in the preview and left out of this denial email.`,
          className: 'bg-amber-100 text-amber-950 border-amber-200',
        });
      }
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Unable to verify Caspio before denial',
        description: String(error?.message || 'Unknown error'),
      });
    } finally {
      setIsCheckingDeclineCaspio(false);
    }
  };

  const openResendNorthernBatchComposer = (batch: NorthernDeclineBatchRecord) => {
    const toSend = (batch.members || []).map((member, index) =>
      stubMasterRowFromDeclinedIdentity({
        ...member,
        rowId: `resend_batch_${batch.id}_${index}`,
        sourceFileName: batch.runId || 'northern_resend',
      })
    );
    if (!toSend.length) {
      toast({
        variant: 'destructive',
        title: 'Nothing to resend',
        description: 'This bulk send has no stored members.',
      });
      return;
    }
    void prepareDeclineComposer(toSend, {
      isResend: true,
      subject: String(batch.subject || '').trim(),
      body: String(batch.emailBodyText || '').trim(),
    });
  };

  const openResendDeclinedMemberComposer = (row: DeclinedMemberRecord) => {
    const memberName = `${row.memberFirstName} ${row.memberLastName}`.trim();
    const rebuiltBody =
      row.emailBodyText ||
      buildIlsDecisionTextBody({
        choice: 'decline',
        memberName,
        memberMrn: row.memberMrn,
        memberCounty: row.memberCounty,
        customText: row.customText,
        declineReason: 'out_of_county',
      });
    const rebuiltSubject = row.emailSubject || buildIlsDecisionSubject(memberName, row.memberMrn);
    void prepareDeclineComposer(
      [
        stubMasterRowFromDeclinedIdentity({
          memberFirstName: row.memberFirstName,
          memberLastName: row.memberLastName,
          memberMrn: row.memberMrn,
          memberCounty: row.memberCounty,
          memberMediCalNum: row.memberMediCalNum,
          sourceFileName: row.sourceFileName,
          rowId: `resend_${row.id}`,
        }),
      ],
      {
        isResend: true,
        subject: rebuiltSubject,
        body: rebuiltBody,
      }
    );
  };

  const openResendSelectedDeclinedMembersComposer = () => {
    const selectedRows = declinedMembers.filter((row) => selectedDeclinedMemberIds[row.id]);
    if (!selectedRows.length) {
      toast({
        title: 'No declined members selected',
        description: 'Check one or more Declined members, then Bulk Email Denial.',
      });
      return;
    }
    const toSend = selectedRows.map((row, index) =>
      stubMasterRowFromDeclinedIdentity({
        memberFirstName: row.memberFirstName,
        memberLastName: row.memberLastName,
        memberMrn: row.memberMrn,
        memberCounty: row.memberCounty,
        memberMediCalNum: row.memberMediCalNum,
        sourceFileName: row.sourceFileName,
        rowId: `resend_selected_${row.id}_${index}`,
      })
    );
    const sharedBodies = Array.from(
      new Set(selectedRows.map((row) => String(row.emailBodyText || '').trim()).filter(Boolean))
    );
    const sharedSubjects = Array.from(
      new Set(selectedRows.map((row) => String(row.emailSubject || '').trim()).filter(Boolean))
    );
    void prepareDeclineComposer(toSend, {
      isResend: true,
      subject:
        sharedSubjects.length === 1
          ? sharedSubjects[0]
          : buildIlsBulkOutOfCountyDeclineSubject(toSend.length),
      body:
        sharedBodies.length === 1
          ? sharedBodies[0]
          : buildIlsBulkOutOfCountyDeclineTextBody({
              members: toSend.map((row) => ({
                memberName: `${row.memberFirstName} ${row.memberLastName}`.trim(),
                memberMrn: row.memberMrn,
                memberCounty: row.memberCounty,
              })),
            }),
    });
  };

  const bulkSendNorthernDeclines = async () => {
    const toSend = declineComposerRows;
    if (!toSend.length) {
      toast({
        variant: 'destructive',
        title: 'No northern members to decline',
        description: 'Only Northern California members not already in Caspio (and not previously declined) are eligible.',
      });
      return;
    }
    if (!user) {
      toast({ variant: 'destructive', title: 'Sign in required' });
      return;
    }
    if (!declinePreviewApproved) {
      toast({
        variant: 'destructive',
        title: 'Approve the preview',
        description: 'Check the required box to confirm you reviewed the email before sending.',
      });
      return;
    }
    const subject = String(declineComposerSubject || '').trim();
    const emailBodyText = String(declineComposerBody || '').trim();
    if (!subject || !emailBodyText) {
      toast({
        variant: 'destructive',
        title: 'Message incomplete',
        description: 'Subject and email body are required before sending.',
      });
      return;
    }
    if (toSend.length >= NORTHERN_DECLINE_CONFIRM_THRESHOLD) {
      if (String(declineConfirmTyped || '').trim() !== String(toSend.length)) {
        toast({
          variant: 'destructive',
          title: 'Confirm the send count',
          description: `Type ${toSend.length} in the confirmation box before sending one decline email covering ${toSend.length} members.`,
        });
        return;
      }
    }

    const idempotencyKey =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

    setIsSendingDeclines(true);
    try {
      const idToken = await user.getIdToken();
      const response = await fetch('/api/admin/ils-service-delivery-decision', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          sourceType: 'mif_consolidator_bulk',
          sourceFileName: activeRunId || toSend[0]?.sourceFileName || '',
          choice: 'decline',
          declineReason: 'out_of_county',
          emailSubject: subject,
          emailBodyText,
          idempotencyKey,
          members: toSend.map((row) => ({
            rowId: row.rowId,
            memberName: `${row.memberFirstName} ${row.memberLastName}`.trim(),
            memberFirstName: row.memberFirstName,
            memberLastName: row.memberLastName,
            memberMrn: row.memberMrn,
            memberCounty: row.memberCounty,
            memberClientId: row.clientId2 || row.caspioMatchedClientId2 || '',
            sourceFileName: row.sourceFileName,
          })),
        }),
      });
      const body = await response.json().catch(() => ({} as any));
      if (!response.ok || !body?.success) {
        throw new Error(body?.error || `HTTP ${response.status}`);
      }

      const sharedSubject = String(body?.log?.subject || subject);
      const sharedBody = String(body?.log?.message || emailBodyText);

      if (firestore) {
        const CHUNK = ILS_MIF_FIRESTORE_DECLINE_BATCH_SIZE;
        for (let i = 0; i < toSend.length; i += CHUNK) {
          const chunk = toSend.slice(i, i + CHUNK);
          const batch = writeBatch(firestore);
          chunk.forEach((row) => {
            const key = buildIlsMifDedupeKey(row).replace(/[\/#?[\]]/g, '_').slice(0, 700);
            const memberName = `${row.memberFirstName} ${row.memberLastName}`.trim();
            const skeletonApplicationId = String(row.skeletonApplicationId || '').trim();
            batch.set(
              doc(firestore, ILS_MIF_DECLINED_COLLECTION, key || row.rowId),
              {
                rowId: row.rowId,
                dedupeKey: key,
                sourceFileName: row.sourceFileName || '',
                memberName,
                memberFirstName: row.memberFirstName || '',
                memberLastName: row.memberLastName || '',
                memberMrn: row.memberMrn || '',
                memberMediCalNum: row.memberMediCalNum || '',
                memberDob: row.memberDob || '',
                memberCounty: row.memberCounty || '',
                clientId2: row.clientId2 || '',
                caspioMatchedClientId2: row.caspioMatchedClientId2 || '',
                caspioExists: Boolean(row.caspioExists),
                mergeStatus: row.mergeStatus || 'unique',
                declinedAtIso: new Date().toISOString(),
                declinedAtServer: serverTimestamp(),
                emailSubject: sharedSubject,
                emailBodyText: sharedBody,
                customText: '',
                declineReason: 'out_of_county',
                sourceType: 'mif_consolidator_bulk',
                bulkDecline: true,
                bulkMemberCount: toSend.length,
                actedByEmail: user.email || '',
                actedByUid: user.uid || '',
                to: [...ILS_DECISION_TO],
                cc: [...ILS_DECISION_CC],
                ...(skeletonApplicationId ? { skeletonApplicationId } : {}),
              },
              { merge: true }
            );
          });
          await commitWriteBatchThrottled(firestore, batch);
        }

        const sentAtIso = new Date().toISOString();
        try {
          await addDoc(collection(firestore, ILS_MIF_NORTHERN_DECLINE_BATCHES_COLLECTION), {
            sentAtIso,
            sentAtServer: serverTimestamp(),
            subject: sharedSubject,
            emailSubject: sharedSubject,
            emailBodyText: sharedBody,
            customText: '',
            memberCount: toSend.length,
            members: toSend.map((row) => ({
              memberFirstName: row.memberFirstName,
              memberLastName: row.memberLastName,
              memberMrn: row.memberMrn,
              memberCounty: row.memberCounty,
              memberMediCalNum: row.memberMediCalNum || '',
              dedupeKey: buildIlsMifDedupeKey(row),
            })),
            actedByEmail: user.email || '',
            actedByUid: user.uid || '',
            to: [...ILS_DECISION_TO],
            cc: [...ILS_DECISION_CC],
            runId: activeRunId || '',
            apiLogId: String(body?.log?.id || ''),
            resend: declineComposerIsResend,
          });
        } catch (batchLogError) {
          console.warn('Northern decline batch log write failed (deploy firestore rules if needed):', batchLogError);
        }
      }

      await loadRunsAndDeclined();
      const wasResend = declineComposerIsResend;
      if (!wasResend) {
        setFilter('northern');
        setNorthernOnly(true);
      }
      setDeclineComposerOpen(false);
      setDeclineComposerRows([]);
      setDeclineComposerSubject('');
      setDeclineComposerBody('');
      setDeclineComposerIsResend(false);
      setDeclineComposerShowEditor(false);
      setDeclineComposerCaspioBlocked([]);
      setDeclinePreviewApproved(false);
      setDeclineConfirmTyped('');
      if (wasResend) {
        setSelectedDeclinedMemberIds({});
      }
      await writeIlsMifAudit(
        wasResend ? 'northern_decline_resend' : 'northern_decline_bulk',
        wasResend
          ? `Resent northern decline email covering ${toSend.length} member(s)`
          : `Sent 1 northern decline email covering ${toSend.length} member(s)`,
        { sent: 1, failed: 0, count: toSend.length, bulk: true, resend: wasResend }
      );
      toast({
        title: wasResend ? 'Northern decline email resent' : 'Northern decline email sent',
        description: wasResend
          ? `Re-emailed ${toSend.length} member(s) to ${ILS_DECISION_TO[0]} (CC ${ILS_DECISION_CC[0]}).`
          : `Logged and emailed ${toSend.length} member(s) to ${ILS_DECISION_TO[0]} (CC ${ILS_DECISION_CC[0]}). They stay on Northern / monthly MIF lists as Denied service with the denial date.`,
        className: 'bg-green-100 text-green-900 border-green-200',
      });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Unable to send northern decline email',
        description: String(error?.message || 'Unknown error'),
      });
    } finally {
      setIsSendingDeclines(false);
    }
  };

  const openDeclinedEmailViewer = (row: DeclinedMemberRecord) => {
    const memberName = `${row.memberFirstName} ${row.memberLastName}`.trim();
    const rebuiltBody =
      row.emailBodyText ||
      buildIlsDecisionTextBody({
        choice: 'decline',
        memberName,
        memberMrn: row.memberMrn,
        memberCounty: row.memberCounty,
        customText: row.customText,
        declineReason: 'out_of_county',
      });
    const rebuiltSubject = row.emailSubject || buildIlsDecisionSubject(memberName, row.memberMrn);
    setViewedDeclineEmail({
      ...row,
      emailSubject: rebuiltSubject,
      emailBodyText: rebuiltBody,
    });
  };

  return {
    isSendingDeclines,
    declineComposerOpen,
    setDeclineComposerOpen,
    declineComposerRows,
    setDeclineComposerRows,
    declineComposerSubject,
    setDeclineComposerSubject,
    declineComposerBody,
    setDeclineComposerBody,
    declineComposerIsResend,
    setDeclineComposerIsResend,
    declineComposerShowEditor,
    setDeclineComposerShowEditor,
    declineComposerCaspioBlocked,
    setDeclineComposerCaspioBlocked,
    isCheckingDeclineCaspio,
    declinePreviewApproved,
    setDeclinePreviewApproved,
    viewedDeclineEmail,
    setViewedDeclineEmail,
    declineConfirmTyped,
    setDeclineConfirmTyped,
    openNorthernDeclineComposer,
    prepareDeclineComposer,
    openResendNorthernBatchComposer,
    openResendDeclinedMemberComposer,
    openResendSelectedDeclinedMembersComposer,
    bulkSendNorthernDeclines,
    openDeclinedEmailViewer,
  };
}
