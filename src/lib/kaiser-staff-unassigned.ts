/**
 * "Unassigned" Kaiser staff option.
 *
 * Staff can choose "Unassigned" on the application pathway so a Kaiser member can be pushed to
 * Caspio as CalAIM_Status = Pending / Kaiser_Status = T2038 Requested BEFORE any staff member is
 * assigned. Staff are assigned once the authorization is received.
 *
 * The waiver is intentionally narrow: it only applies when "Unassigned" was explicitly chosen
 * (application.kaiserStaffUnassigned) AND the statuses being pushed are Pending + T2038 Requested.
 */

export const KAISER_STAFF_UNASSIGNED_SELECT_VALUE = '__kaiser_staff_unassigned__';
export const KAISER_STAFF_UNASSIGNED_LABEL = 'Unassigned';

const token = (value: unknown) =>
  String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

export const isT2038RequestedKaiserStatus = (value: unknown) => token(value) === 't2038requested';

export const isPendingCalAimStatus = (value: unknown) => token(value) === 'pending';

export const isKaiserStaffUnassignedFlag = (value: unknown) =>
  value === true || value === 'true' || value === 1 || value === '1';

/**
 * True when a push may go to Caspio without assigned staff.
 * `calaimStatus` must already be the pushable CalAIM_Status (Pending / Authorized / …).
 */
export function canPushWithoutAssignedStaff(params: {
  unassignedChosen: unknown;
  kaiserStatus: unknown;
  calaimStatus: unknown;
}): boolean {
  return (
    isKaiserStaffUnassignedFlag(params.unassignedChosen) &&
    isT2038RequestedKaiserStatus(params.kaiserStatus) &&
    isPendingCalAimStatus(params.calaimStatus)
  );
}

export const KAISER_STAFF_UNASSIGNED_PUSH_HELP =
  'No staff assigned yet. This is allowed only when CalAIM Status is Pending and Kaiser Status is "T2038 Requested". Assign staff once the authorization is received.';
