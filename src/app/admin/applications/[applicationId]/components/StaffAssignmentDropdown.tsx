'use client';

import { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Loader2, RefreshCw } from 'lucide-react';
import { isMifServiceRequestFormName } from '@/lib/mif-service-delivery-form';
import type { Application } from '@/lib/definitions';
import { useFirestore } from '@/firebase';
import {
  arrayUnion,
  collection,
  doc,
  setDoc,
  serverTimestamp,
  getDocs,
  query,
  where,
} from 'firebase/firestore';
import { useToast } from '@/hooks/use-toast';
import { useAdmin } from '@/hooks/use-admin';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { firebaseAuthHeaders } from '@/lib/admin-fetch';
import { buildMemberActionLogEntry, MEMBER_ACTION_KEYS, type MemberActionLogEntry } from '@/lib/member-action-log';
import { buildFirstContactAckResetFields, isNeedFirstContactKaiserStatus } from '@/lib/first-contact-ack';
import {
  isKaiserStaffUnassignedFlag,
  KAISER_STAFF_UNASSIGNED_LABEL,
  KAISER_STAFF_UNASSIGNED_SELECT_VALUE,
} from '@/lib/kaiser-staff-unassigned';

// Staff Assignment Dropdown Component
export function StaffAssignmentDropdown({ 
    application, 
    onStaffChange 
}: { 
    application: Application; 
    onStaffChange: (
      staffId: string,
      staffName: string,
      meta?: {
        assignedDate?: string;
        staffAssignmentNotifiedAt?: string | null;
        logEntries?: MemberActionLogEntry[];
        /** True when "Unassigned" was chosen (staff cleared, deferred until authorization). */
        unassigned?: boolean;
      }
    ) => void;
}) {
    const firestore = useFirestore();
    const { toast } = useToast();
    const { user: adminUser } = useAdmin();
    type StaffCandidate = {
      uid: string;
      role: 'Admin' | 'Super Admin' | 'Staff';
      firstName: string;
      lastName: string;
      email: string;
      isKaiserStaff?: boolean;
      isHealthNetStaff?: boolean;
      displayName: string;
    };
    const [staffList, setStaffList] = useState<StaffCandidate[]>([]);
    const [isLoading, setIsLoading] = useState(false);
    const [isLoadingStaff, setIsLoadingStaff] = useState(true);
    const [staffFilterLabel, setStaffFilterLabel] = useState<string>('Showing all staff');
    useEffect(() => {
        let staff: StaffCandidate[] = [];
        
        const loadStaff = async () => {
            if (!firestore) {
                setIsLoadingStaff(false);
                return;
            }
            try {
                const planLower = String(application.healthPlan || '').toLowerCase();
                const mcoLower = String(
                  (application as any)?.CalAIM_MCO ||
                    (application as any)?.calaimMco ||
                    (application as any)?.healthPlanMco ||
                    ''
                ).toLowerCase();
                const pathwayLower = String((application as any)?.pathway || '').toLowerCase();
                const isHealthNetPlan =
                  planLower.includes('health net') ||
                  planLower.includes('healthnet') ||
                  planLower === 'hn' ||
                  mcoLower.includes('health net') ||
                  mcoLower.includes('healthnet') ||
                  pathwayLower.includes('health net');
                // All plan staff marked in Staff Management (Kaiser or Health Net) — not Admin-only —
                // so reassignment can pick anyone on the team.
                const staffFlagField = isHealthNetPlan ? 'isHealthNetStaff' : 'isKaiserStaff';
                const isTruthyFlag = (value: unknown) => value === true || value === 'true' || value === 1;

                const [flaggedUsersResult, adminRolesResult, superAdminRolesResult] =
                  await Promise.allSettled([
                    getDocs(query(collection(firestore, 'users'), where(staffFlagField, '==', true))),
                    getDocs(collection(firestore, 'roles_admin')),
                    getDocs(collection(firestore, 'roles_super_admin')),
                  ]);

                if (flaggedUsersResult.status !== 'fulfilled') {
                  throw new Error(
                    `Unable to load ${isHealthNetPlan ? 'Health Net' : 'Kaiser'} staff from Firestore.`
                  );
                }

                const adminIds = new Set(
                  (adminRolesResult.status === 'fulfilled' ? adminRolesResult.value.docs : []).map(
                    (d) => d.id
                  )
                );
                const superAdminIds = new Set(
                  (superAdminRolesResult.status === 'fulfilled'
                    ? superAdminRolesResult.value.docs
                    : []
                  ).map((d) => d.id)
                );

                const filtered = flaggedUsersResult.value.docs
                  .map((d) => {
                    const data = d.data() as Record<string, unknown>;
                    if (Boolean(data?.accessSuspended)) return null;
                    if (!isTruthyFlag(data?.[staffFlagField])) return null;
                    const firstName = String(
                      data?.firstName || data?.displayName || data?.name || ''
                    ).trim();
                    const lastName = String(data?.lastName || '').trim();
                    const email = String(data?.email || '').trim();
                    const displayName = `${firstName} ${lastName}`.trim() || email;
                    if (!displayName) return null;
                    const role: StaffCandidate['role'] = superAdminIds.has(d.id)
                      ? 'Super Admin'
                      : adminIds.has(d.id)
                        ? 'Admin'
                        : 'Staff';
                    return {
                      uid: d.id,
                      role,
                      firstName,
                      lastName,
                      email: email || d.id,
                      isKaiserStaff: isTruthyFlag(data?.isKaiserStaff),
                      isHealthNetStaff: isTruthyFlag(data?.isHealthNetStaff),
                      displayName,
                    } satisfies StaffCandidate;
                  })
                  .filter(Boolean) as StaffCandidate[];

                const planLabel = isHealthNetPlan ? 'Health Net' : 'Kaiser';
                const label = filtered.length
                  ? `All ${planLabel} staff (${filtered.length}) — pick to reassign`
                  : `No users marked ${planLabel} staff in Staff Management.`;

                staff = [...filtered].sort((a, b) => a.displayName.localeCompare(b.displayName));
                setStaffFilterLabel(label);
            } catch (error) {
                console.warn('Error loading staff list:', error);
                setStaffFilterLabel('Could not load staff list — current assignee still shown when set.');
            } finally {
                setStaffList(staff);
                setIsLoadingStaff(false);
            }
        };

        loadStaff();

    }, [
      application.healthPlan,
      (application as any)?.CalAIM_MCO,
      (application as any)?.kaiserAuthReceivedViaIls,
      (application as any)?.assignedStaffId,
      firestore,
    ]);

    /**
     * "Unassigned": clear the assignee and remember that staff assignment is intentionally deferred
     * until the Kaiser authorization is received. No email / Action Item / calendar task is sent.
     * Push to Caspio then allows this only for CalAIM Pending + Kaiser T2038 Requested.
     */
    const handleUnassigned = async () => {
        if (!firestore || !application?.id) return;
        const previousStaffId = String((application as any)?.assignedStaffId || '').trim();
        const previousStaffName = String((application as any)?.assignedStaffName || '').trim();
        if (!previousStaffId && !previousStaffName && isKaiserStaffUnassignedFlag((application as any)?.kaiserStaffUnassigned)) {
          return;
        }
        setIsLoading(true);
        try {
            const isAdminStored =
              String(application.id || '').startsWith('admin_app_') ||
              !String(application.userId || '').trim();
            const docRef = isAdminStored
              ? doc(firestore, 'applications', application.id)
              : doc(firestore, `users/${application.userId}/applications/${application.id}`);
            const atIso = new Date().toISOString();
            const byName = String(adminUser?.displayName || '').trim() || 'CalAIM Team';
            const logEntry = buildMemberActionLogEntry({
              actionKey: MEMBER_ACTION_KEYS.staffAssigned,
              label: previousStaffName
                ? `Set staff to Unassigned (was ${previousStaffName})`
                : 'Set staff to Unassigned (until authorization is received)',
              atIso,
              byName,
              byEmail: String(adminUser?.email || '').trim() || null,
              byUid: String(adminUser?.uid || '').trim() || null,
              details: 'Assign staff once the Kaiser authorization is received.',
            });
            await setDoc(
              docRef,
              {
                kaiserStaffUnassigned: true,
                assignedStaffId: '',
                assignedStaffName: '',
                assignedStaffEmail: null,
                memberActionLog: arrayUnion(logEntry),
                lastUpdated: serverTimestamp(),
              },
              { merge: true }
            );
            onStaffChange('', '', { assignedDate: atIso, logEntries: [logEntry], unassigned: true });
            toast({
              title: 'Staff set to Unassigned',
              description:
                'You can push CalAIM Status Pending + Kaiser Status "T2038 Requested" to Caspio. Assign staff when the authorization is received.',
            });
        } catch (error) {
            console.error('Error setting staff to Unassigned:', error);
            toast({
              variant: 'destructive',
              title: 'Error',
              description: 'Failed to set staff to Unassigned',
            });
        } finally {
            setIsLoading(false);
        }
    };

    const handleStaffAssignment = async (
      staffId: string,
      options?: { forceResend?: boolean }
    ) => {
        const fromList = staffList.find((staff) => staff.uid === staffId);
        const currentId = String((application as any)?.assignedStaffId || '').trim();
        const currentName = String((application as any)?.assignedStaffName || '').trim();
        const currentEmail = String((application as any)?.assignedStaffEmail || '').trim();
        // Allow re-notify when the current assignee is no longer in the eligible Kaiser/HN list.
        const selectedStaff: StaffCandidate | undefined =
          fromList ||
          (staffId && staffId === currentId && currentName
            ? {
                uid: currentId,
                role: 'Staff',
                firstName: currentName.split(/\s+/)[0] || currentName,
                lastName: currentName.split(/\s+/).slice(1).join(' '),
                email: currentEmail || '',
                displayName: currentName,
              }
            : undefined);
        if (!selectedStaff || !firestore) return;
        if (!application?.id) return;

        const previousStaffId = String((application as any)?.assignedStaffId || '').trim();
        const isSameStaff = Boolean(previousStaffId && previousStaffId === staffId);
        if (isSameStaff && !options?.forceResend) {
          return;
        }
        const isResendSameStaff = Boolean(options?.forceResend && isSameStaff);
        const isReassignment = Boolean(previousStaffId) && !isResendSameStaff;

        setIsLoading(true);
        try {
            const isAdminStored =
              String(application.id || '').startsWith('admin_app_') ||
              !String(application.userId || '').trim();
            const docRef = isAdminStored
              ? doc(firestore, 'applications', application.id)
              : doc(firestore, `users/${application.userId}/applications/${application.id}`);
            const assignedAtIso = new Date().toISOString();
            const assignedByName = String(adminUser?.displayName || '').trim() || 'CalAIM Team';
            const assignLogEntry = buildMemberActionLogEntry({
              actionKey: MEMBER_ACTION_KEYS.staffAssigned,
              label: isResendSameStaff
                ? `Reassigned same staff: ${selectedStaff.displayName}`
                : isReassignment
                  ? `Reassigned staff: ${selectedStaff.displayName}`
                  : `Assigned staff: ${selectedStaff.displayName}`,
              atIso: assignedAtIso,
              byName: assignedByName,
              byEmail: String(adminUser?.email || '').trim() || null,
              byUid: String(adminUser?.uid || '').trim() || null,
              details: selectedStaff.email || null,
            });
            const updateData: Record<string, any> = {
                kaiserStaffUnassigned: false,
                assignedStaffId: staffId,
                assignedStaffName: selectedStaff.displayName,
                assignedStaffEmail: String(selectedStaff.email || '').trim() || null,
                assignedDate: assignedAtIso,
                memberActionLog: arrayUnion(assignLogEntry),
            };
            const currentKaiserStatus = String(
              (application as any)?.Kaiser_Status ||
              (application as any)?.kaiserStatus ||
              ''
            ).trim();
            if (isNeedFirstContactKaiserStatus(currentKaiserStatus)) {
              Object.assign(
                updateData,
                buildFirstContactAckResetFields({
                  assignedByName,
                })
              );
            }
            
            await setDoc(docRef, updateData, { merge: true });

            const memberName = `${application.memberFirstName || ''} ${application.memberLastName || ''}`.trim() || 'Member';
            const dueDate = new Date();
            dueDate.setHours(17, 0, 0, 0);
            const planLabel = String(application.healthPlan || '').trim() || 'Member';
            const actionUrl = application.userId
              ? `/admin/applications/${application.id}?userId=${encodeURIComponent(String(application.userId))}`
              : `/admin/applications/${application.id}`;

            // Create a tagged daily calendar task (skip duplicate task when only re-notifying same staff).
            if (!isResendSameStaff) {
              try {
                await fetch('/api/daily-tasks', {
                  method: 'POST',
                  headers: { ...(await firebaseAuthHeaders()), 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    title: `${planLabel} assignment: ${memberName}`,
                    description: `You were assigned ${memberName}. Please review and complete the next step.`,
                    memberName,
                    healthPlan: String(application.healthPlan || '').trim(),
                    assignedTo: selectedStaff.uid,
                    assignedToName: selectedStaff.displayName,
                    priority: 'high',
                    dueDate: dueDate.toISOString().split('T')[0],
                    createdBy: String(adminUser?.uid || '').trim(),
                    notes: `Assigned by ${assignedByName} from Application Pathway.`,
                    applicationId: application.id,
                    applicationLink: actionUrl,
                    source: 'caspio_assignment',
                  }),
                });
              } catch (calendarError) {
                console.warn('Failed to create calendar task for assignment:', calendarError);
              }
            }

            // Server-side email + in-app Action Item for the assignee (covers reassignment / re-notify).
            let notifyOk = false;
            let sentLogEntry: MemberActionLogEntry | null = null;
            let staffAssignmentNotifiedAt: string | null = null;
            try {
              const memberMrn = String(
                (application as any)?.memberMrn ||
                (application as any)?.Member_MRN ||
                (application as any)?.memberMRN ||
                ''
              ).trim();
              const memberCounty = String(
                (application as any)?.memberCounty ||
                (application as any)?.county ||
                ''
              ).trim();
              const kaiserStatus = String(
                (application as any)?.Kaiser_Status ||
                (application as any)?.kaiserStatus ||
                ''
              ).trim();
              const calaimStatus = String(
                (application as any)?.CalAIM_Status ||
                (application as any)?.status ||
                ''
              ).trim();
              const serviceDeliveryForm = (Array.isArray((application as any)?.forms) ? (application as any).forms : []).find(
                (form: any) => isMifServiceRequestFormName(form?.name)
              );
              const notifyRes = await fetch('/api/admin/send-staff-assignment-email', {
                method: 'POST',
                headers: { ...(await firebaseAuthHeaders()), 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  applicationId: application.id,
                  appUserId: String(application.userId || '').trim() || undefined,
                  staffId: selectedStaff.uid,
                  staffName: selectedStaff.displayName,
                  to: String(selectedStaff.email || '').trim() || undefined,
                  memberName,
                  memberMrn: memberMrn || 'N/A',
                  memberCounty: memberCounty || 'N/A',
                  healthPlan: String(application.healthPlan || '').trim() || undefined,
                  serviceDeliveryFormUrl: String(
                    serviceDeliveryForm?.downloadURL ||
                      serviceDeliveryForm?.uploadedFiles?.[0]?.downloadURL ||
                      ''
                  ).trim(),
                  serviceDeliveryFormFileName: String(
                    serviceDeliveryForm?.fileName ||
                      serviceDeliveryForm?.uploadedFiles?.[0]?.fileName ||
                      ''
                  ).trim(),
                  serviceDeliveryFormFilePath: String(
                    serviceDeliveryForm?.filePath ||
                      serviceDeliveryForm?.uploadedFiles?.[0]?.filePath ||
                      ''
                  ).trim(),
                  kaiserStatus: kaiserStatus || 'Pending',
                  calaimStatus: calaimStatus || 'Pending',
                  assignedBy: assignedByName,
                  alreadyPushedToCaspio: Boolean(
                    (application as any)?.caspioSent ||
                      (application as any)?.caspioPushed ||
                      String((application as any)?.caspioClientId2 || (application as any)?.clientId2 || '').trim()
                  ),
                }),
              });
              const notifyData = (await notifyRes.json().catch(() => ({}))) as any;
              notifyOk = Boolean(notifyRes.ok && notifyData?.success);
              if (!notifyOk) {
                console.warn('Assignment notification API failed:', notifyData?.error || notifyRes.status);
              } else {
                staffAssignmentNotifiedAt = new Date().toISOString();
                sentLogEntry = buildMemberActionLogEntry({
                  actionKey: MEMBER_ACTION_KEYS.staffAssigned,
                  label: isResendSameStaff
                    ? `Re-sent to staff: ${selectedStaff.displayName}`
                    : `Sent to staff: ${selectedStaff.displayName}`,
                  atIso: staffAssignmentNotifiedAt,
                  byName: assignedByName,
                  byEmail: String(adminUser?.email || '').trim() || null,
                  byUid: String(adminUser?.uid || '').trim() || null,
                  details: selectedStaff.email
                    ? `Email + Action Items → ${selectedStaff.email}`
                    : 'Email + Action Items',
                });
                await setDoc(
                  docRef,
                  {
                    staffAssignmentNotifiedAt,
                    memberActionLog: arrayUnion(sentLogEntry),
                    lastUpdated: serverTimestamp(),
                  },
                  { merge: true }
                ).catch((logError) => {
                  console.warn('Failed to persist sent-to-staff log:', logError);
                });
              }
            } catch (assignmentEmailError) {
              console.warn('Failed to send assignment email notification:', assignmentEmailError);
            }

            onStaffChange(staffId, selectedStaff.displayName, {
              assignedDate: assignedAtIso,
              staffAssignmentNotifiedAt,
              logEntries: [assignLogEntry, ...(sentLogEntry ? [sentLogEntry] : [])],
            });
            
            toast({
                title: isResendSameStaff
                  ? 'Staff Re-notified'
                  : isReassignment
                    ? 'Staff Reassigned'
                    : 'Staff Assigned',
                description: notifyOk
                  ? `${selectedStaff.displayName} was notified of the assignment (email + Action Items).`
                  : `Application assigned to ${selectedStaff.displayName}. Notification may not have sent — try Reassign same staff again.`,
            });
        } catch (error) {
            console.error('Error assigning staff:', error);
            toast({
                variant: "destructive",
                title: "Error",
                description: "Failed to assign staff",
            });
        } finally {
            setIsLoading(false);
        }
    };

    const currentAssignedStaffId = String((application as any)?.assignedStaffId || '').trim();
    const currentAssignedStaffName = String((application as any)?.assignedStaffName || '').trim();
    // The dropdown lists ONLY users marked Kaiser staff (or Health Net staff for HN pathways) in
    // Staff Management. A current assignee who is not flagged is NOT added to the list — they are
    // shown in the "Currently assigned" line instead, and the select stays on its placeholder.
    const assignedInEligibleList = Boolean(
      currentAssignedStaffId && staffList.some((staff) => staff.uid === currentAssignedStaffId)
    );
    const selectStaffList: StaffCandidate[] = staffList;
    // "Unassigned" is offered for Kaiser members only (Health Net pathways still need staff).
    const showUnassignedOption = String(application.healthPlan || '').toLowerCase().includes('kaiser');
    const isUnassignedChosen =
      showUnassignedOption &&
      !currentAssignedStaffId &&
      !currentAssignedStaffName &&
      isKaiserStaffUnassignedFlag((application as any)?.kaiserStaffUnassigned);
    const selectValue = assignedInEligibleList
      ? currentAssignedStaffId
      : isUnassignedChosen
        ? KAISER_STAFF_UNASSIGNED_SELECT_VALUE
        : undefined;
    const planStaffLabel = staffFilterLabel.toLowerCase().includes('health net') ? 'Health Net' : 'Kaiser';

    return (
      <div className="space-y-2">
        <div className="text-xs text-muted-foreground">{staffFilterLabel}</div>
        {currentAssignedStaffName ? (
          <p className="text-sm font-medium text-foreground">
            Currently assigned: {currentAssignedStaffName}
            {currentAssignedStaffId && !assignedInEligibleList && !isLoadingStaff ? (
              <span className="ml-1 font-normal text-amber-700">
                (not marked {planStaffLabel} staff in Staff Management)
              </span>
            ) : null}
          </p>
        ) : null}
        <Select
          value={selectValue}
          onValueChange={(value) =>
            value === KAISER_STAFF_UNASSIGNED_SELECT_VALUE
              ? void handleUnassigned()
              : void handleStaffAssignment(value)
          }
          disabled={isLoading || isLoadingStaff}
        >
          <SelectTrigger>
            <SelectValue
              placeholder={
                isLoadingStaff
                  ? 'Loading staff…'
                  : currentAssignedStaffName
                    ? `Reassign from ${currentAssignedStaffName}…`
                    : 'Assign a staff member…'
              }
            />
          </SelectTrigger>
          <SelectContent className="max-h-72">
            {showUnassignedOption ? (
              <SelectItem value={KAISER_STAFF_UNASSIGNED_SELECT_VALUE}>
                {KAISER_STAFF_UNASSIGNED_LABEL} (until authorization is received)
              </SelectItem>
            ) : null}
            {selectStaffList.length === 0 && !isLoadingStaff ? (
              <div className="px-2 py-3 text-xs text-muted-foreground">
                No staff loaded. Check Staff Management plan flags.
              </div>
            ) : null}
            {selectStaffList.map((staff) => (
              <SelectItem key={staff.uid} value={staff.uid}>
                {staff.displayName}
                {staff.uid === currentAssignedStaffId ? ' (current)' : ''}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {currentAssignedStaffId ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-full justify-start gap-2"
            disabled={isLoading || isLoadingStaff}
            onClick={() => void handleStaffAssignment(currentAssignedStaffId, { forceResend: true })}
          >
            {isLoading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="h-4 w-4" />
            )}
            Re-notify same staff
            {currentAssignedStaffName ? ` (${currentAssignedStaffName})` : ''}
          </Button>
        ) : null}
        {currentAssignedStaffId ? (
          <p className="text-[11px] text-muted-foreground">
            Use the dropdown to reassign to another staff member. Re-notify resends the email + Action
            Item to {currentAssignedStaffName || 'the current assignee'} without changing who is assigned.
          </p>
        ) : (
          <p className="text-[11px] text-muted-foreground">
            Only users marked {planStaffLabel} staff in Staff Management appear in this list.
          </p>
        )}
      </div>
    );
}
