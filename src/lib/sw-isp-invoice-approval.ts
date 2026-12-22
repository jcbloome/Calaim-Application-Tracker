/**
 * Social worker invoices can be SUBMITTED as soon as the ISP is submitted, but they only become
 * PAYABLE once Connections admin has approved the social worker's ISP (first admin review done).
 * If admin rejects the ISP / requests revisions, the invoice stays on hold until the SW resubmits
 * and admin approves.
 */
import { overlayAlftAssignmentWorkflow } from '@/lib/alft-workflow-status';
import { SW_ISP_VISITS_COLLECTION } from '@/lib/sw-isp-invoice';

/** Workflow statuses that mean admin has already approved the SW's ISP (it moved on to RN / final review / done). */
const APPROVED_WORKFLOW_MARKERS = [
  'awaiting_sw_signature',
  'awaiting_rn',
  'manager_pre_review_complete',
  'awaiting_kaiser_manager_final',
  'manager_review_complete',
  'ready_to_send',
  'completed',
];

/** Workflow statuses that mean the SW still owes work or admin has not approved yet. */
const NOT_APPROVED_WORKFLOW_MARKERS = [
  'returned_to_sw',
  'waiting_sw_revision',
  'awaiting_manager_review_pre_rn',
  'superseded',
  'removed_from',
  'cancelled',
];

export function isIspApprovedForPayment(workflowStatus: unknown, opts?: { needsSwRevision?: boolean }): boolean {
  if (opts?.needsSwRevision) return false;
  const ws = String(workflowStatus ?? '').trim().toLowerCase();
  if (!ws) return false;
  if (NOT_APPROVED_WORKFLOW_MARKERS.some((m) => ws.includes(m))) return false;
  return APPROVED_WORKFLOW_MARKERS.some((m) => ws.includes(m)) || ws.includes('returned_to_rn') || ws.includes('waiting_rn_revision');
}

export type IspApprovalInfo = { approved: boolean; workflowStatus: string };

const chunk = <T,>(arr: T[], size: number): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
};

async function getAllDocs(adminDb: any, refs: any[]): Promise<any[]> {
  const out: any[] = [];
  for (const part of chunk(refs, 300)) {
    if (part.length === 0) continue;
    const snaps = await adminDb.getAll(...part);
    out.push(...snaps);
  }
  return out;
}

/** Invoice id === visit id. Returns approval info per visit id (missing visit/intake = not approved). */
export async function loadIspApprovalByVisitId(
  adminDb: any,
  visitIds: string[]
): Promise<Map<string, IspApprovalInfo>> {
  const result = new Map<string, IspApprovalInfo>();
  const ids = Array.from(new Set(visitIds.filter(Boolean)));
  if (ids.length === 0) return result;

  const visitSnaps = await getAllDocs(
    adminDb,
    ids.map((id) => adminDb.collection(SW_ISP_VISITS_COLLECTION).doc(id))
  );
  const visits = visitSnaps.map((s: any) => ({
    id: s.id as string,
    intakeId: String(s.data()?.intakeId || '').trim(),
    memberId: String(s.data()?.memberId || '').trim(),
  }));

  const intakeIds = Array.from(new Set(visits.map((v) => v.intakeId).filter(Boolean)));
  const memberIds = Array.from(new Set(visits.map((v) => v.memberId).filter(Boolean)));
  const [intakeSnaps, assignmentSnaps] = await Promise.all([
    getAllDocs(
      adminDb,
      intakeIds.map((id) => adminDb.collection('standalone_upload_submissions').doc(id))
    ),
    getAllDocs(
      adminDb,
      memberIds.map((id) => adminDb.collection('alft_assignments').doc(id))
    ),
  ]);
  const intakes = new Map<string, any>();
  intakeSnaps.forEach((s: any) => {
    if (s.exists) intakes.set(s.id, s.data() || {});
  });
  const assignments = new Map<string, any>();
  assignmentSnaps.forEach((s: any) => {
    if (s.exists) assignments.set(s.id, s.data() || {});
  });

  for (const v of visits) {
    const intake = v.intakeId ? intakes.get(v.intakeId) : null;
    const assignment = v.memberId ? assignments.get(v.memberId) : null;
    // Live assignment state wins when the SW resubmitted but the intake doc still says "returned".
    const merged = intake ? overlayAlftAssignmentWorkflow(intake, assignment) : assignment;
    const workflowStatus = String(merged?.workflowStatus || '').trim();
    const needsSwRevision = Boolean(assignment?.needsSwRevision) && !workflowStatus.includes('awaiting_');
    result.set(v.id, {
      approved: Boolean(merged) && isIspApprovedForPayment(workflowStatus, { needsSwRevision }),
      workflowStatus,
    });
  }
  ids.forEach((id) => {
    if (!result.has(id)) result.set(id, { approved: false, workflowStatus: '' });
  });
  return result;
}
