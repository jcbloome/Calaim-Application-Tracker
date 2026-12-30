const normalizeIdentity = (value: unknown) =>
  String(value || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');

const hasAliasHit = (value: string, aliases: string[]) => {
  const normalized = normalizeIdentity(value);
  if (!normalized) return false;
  return aliases.some((alias) => {
    const aliasValue = normalizeIdentity(alias);
    return Boolean(aliasValue) && (normalized === aliasValue || normalized.includes(aliasValue));
  });
};

export const isNotCalaimEligibleApplication = (app: any) =>
  String(app?.calaimTrackingStatus || '').trim() === 'Not CalAIM Eligible';

export const isKaiserManagerStaff = (staffLabel: unknown, staffKey?: unknown) => {
  const aliases = [
    'jason',
    'jason@carehomefinders.com',
    'deydry',
    'dedry',
    'deydry@carehomefinders.com',
  ];
  return hasAliasHit(String(staffLabel || ''), aliases) || hasAliasHit(String(staffKey || ''), aliases);
};

const getAssignedStaffLabel = (app: any) => {
  const candidates = [
    app?.assignedStaffName,
    app?.assignedStaff,
    app?.assignedToName,
    app?.assignedTo,
    app?.staffName,
  ];
  return (
    candidates
      .map((value) => String(value ?? '').trim())
      .find((value) => value.length > 0) || ''
  );
};

const getAssignedStaffKey = (app: any, fallbackLabel: string) => {
  const candidates = [app?.assignedStaffId, app?.assignedToId, app?.staffUid];
  return (
    candidates
      .map((value) => String(value ?? '').trim())
      .find((value) => value.length > 0) || fallbackLabel
  );
};

/** Kaiser manager queue: Jason/Deydry assigned, pending docs, referral not sent, member still eligible. */
export const isKaiserManagerActionRequired = (app: any, unacknowledgedDocsCount: number) => {
  if (isNotCalaimEligibleApplication(app)) return false;
  const isKaiserPlan = String(app?.healthPlan || '')
    .trim()
    .toLowerCase()
    .includes('kaiser');
  if (!isKaiserPlan) return false;
  if (unacknowledgedDocsCount <= 0) return false;
  const staffLabel = getAssignedStaffLabel(app);
  const staffKey = getAssignedStaffKey(app, staffLabel);
  if (!isKaiserManagerStaff(staffLabel, staffKey)) return false;
  const forms = Array.isArray(app?.forms) ? app.forms : [];
  const isRequiresRevision = String(app?.status || '').trim().toLowerCase() === 'requires revision';
  const hasRevisionPhase = forms.some((form: any) => {
    const formStatus = String(form?.status || '').trim().toLowerCase();
    if (formStatus === 'requires revision') return true;
    return Boolean(String(form?.revisionRequestedAt || '').trim() || String(form?.revisionRequestedReason || '').trim());
  });
  if (isRequiresRevision || hasRevisionPhase) return false;
  const kaiserStatus = String(app?.kaiserStatus || app?.Kaiser_Status || '')
    .trim()
    .toLowerCase();
  if (kaiserStatus === 'r&b sent pending ils contract') return false;
  const kaiserAuthorizationMode = String(app?.kaiserAuthorizationMode || '')
    .trim()
    .toLowerCase();
  const authAlreadyReceived =
    kaiserAuthorizationMode === 'authorization_received'
      ? true
      : kaiserAuthorizationMode === 'authorization_needed'
        ? false
        : Boolean(app?.kaiserAuthReceivedViaIls) ||
          String(app?.intakeType || '').trim().toLowerCase() === 'kaiser_auth_received_via_ils' ||
          String(app?.status || '').trim().toLowerCase() === 'authorization received (doc collection)';
  if (authAlreadyReceived) return false;
  const referral = app?.kaiserReferralSubmission || {};
  const step5 = app?.kaiserReferralStep5 || {};
  const referralSent = Boolean(
    referral?.submitted ||
      referral?.submittedAt ||
      referral?.submittedAtIso ||
      referral?.providerMessageId ||
      step5?.acknowledged ||
      step5?.acknowledgedAt ||
      step5?.acknowledgedAtIso
  );
  return !referralSent;
};
