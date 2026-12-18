import { getKaiserStatusByName, normalizeKaiserStatusName } from './kaiser-status-progression';

export const RN_VISIT_COMPLETE_STATUS = 'RN Visit Complete';

/** Statuses after "RN Visit Complete, Pending Signatures" (tier request onward) or inactive ones are never overwritten. */
const RN_COMPLETE_PENDING_SIG_RANK =
  getKaiserStatusByName('RN Visit Complete, Pending Signatures')?.sortOrder ?? 8.5;

/** Whether the ISP final approval may set Caspio Kaiser_Status to "RN Visit Complete" from the current value. */
export function shouldSetRnVisitComplete(currentStatusRaw: string): { set: boolean; reason?: string } {
  const normalized = normalizeKaiserStatusName(currentStatusRaw);
  if (!normalized) return { set: true };
  if (normalized.toLowerCase() === RN_VISIT_COMPLETE_STATUS.toLowerCase()) {
    return { set: false, reason: `Kaiser_Status is already "${RN_VISIT_COMPLETE_STATUS}"` };
  }
  const known = getKaiserStatusByName(normalized);
  if (!known) return { set: true }; // unrecognized label: follow the explicit approval
  if (known.category === 'inactive') {
    return { set: false, reason: `Kaiser_Status is "${known.status}" (inactive) — not changed` };
  }
  if (known.sortOrder > RN_COMPLETE_PENDING_SIG_RANK) {
    return { set: false, reason: `Kaiser_Status is already further along ("${known.status}") — not changed` };
  }
  return { set: true };
}
