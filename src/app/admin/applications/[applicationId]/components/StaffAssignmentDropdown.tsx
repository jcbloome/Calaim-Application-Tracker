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
  documentId,
  getDoc,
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
                // Must be an active Admin/Super Admin in Staff Access & Settings,
                // AND marked Kaiser staff (or Health Net staff). Former admins with a leftover
                // isKaiserStaff flag (Leidy/Rosa/Beverly, etc.) must not appear.
                const staffFlagField = isHealthNetPlan ? 'isHealthNetStaff' : 'isKaiserStaff';

                const [adminRolesResult, superAdminRolesResult] = await Promise.allSettled([
                  getDocs(collection(firestore, 'roles_admin')),
                  getDocs(collection(firestore, 'roles_super_admin')),
                ]);

                const adminRolesSnap = adminRolesResult.status === 'fulfilled' ? adminRolesResult.value : null;
                const superAdminRolesSnap =
                  superAdminRolesResult.status === 'fulfilled' ? superAdminRolesResult.value : null;

                if (!adminRolesSnap && !superAdminRolesSnap) {
                  throw new Error('Unable to load Admin / Super Admin role lists from Firestore.');
                }

                const adminIds = new Set((adminRolesSnap?.docs || []).map((d) => d.id));
                const superAdminIds = new Set((superAdminRolesSnap?.docs || []).map((d) => d.id));
                const activeStaffAccessIds = Array.from(new Set([...adminIds, ...superAdminIds]));

                const isTruthyFlag = (value: unknown) => value === true || value === 'true' || value === 1;

                const userDataByUid = new Map<string, any>();
                // Load user docs for active Admin/Super Admin only (chunked for Firestore 'in' limit).
                for (let i = 0; i < activeStaffAccessIds.length; i += 30) {
                  const chunk = activeStaffAccessIds.slice(i, i + 30);
                  if (!chunk.length) continue;
                  const snap = await getDocs(
                    query(collection(firestore, 'users'), where(documentId(), 'in', chunk))
                  );
                  snap.docs.forEach((d) => userDataByUid.set(d.id, d.data()));
                }

                // Fill any missing docs by id (legacy / security-rule edge cases).
                for (const uid of activeStaffAccessIds) {
                  if (userDataByUid.has(uid)) continue;
                  try {
                    const snap = await getDoc(doc(firestore, 'users', uid));
                    if (snap.exists()) userDataByUid.set(uid, snap.data());
                  } catch {
                    // ignore
                  }
                }

                const toCandidate = (uid: string, data: any): StaffCandidate | null => {
                  if (!data) return null;
                  if (Boolean(data?.accessSuspended)) return null;
                  if (!adminIds.has(uid) && !superAdminIds.has(uid)) return null;
                  if (!isTruthyFlag(data?.[staffFlagField])) return null;
                  const firstName = String(data?.firstName || data?.displayName || data?.name || '').trim();
                  const lastName = String(data?.lastName || '').trim();
                  const email = String(data?.email || '').trim();
                  const displayName = `${firstName} ${lastName}`.trim() || email;
                  if (!displayName) return null;
                  const role: StaffCandidate['role'] =
                    superAdminIds.has(uid) ? 'Super Admin' : 'Admin';
                  return {
                    uid,
                    role,
                    firstName,
                    lastName,
                    email: email || uid,
                    isKaiserStaff: isTruthyFlag(data?.isKaiserStaff),
                    isHealthNetStaff: isTruthyFlag(data?.isHealthNetStaff),
                    displayName,
                  };
                };

                const filtered = activeStaffAccessIds
                  .map((uid) => toCandidate(uid, userDataByUid.get(uid)))
                  .filter(Boolean) as StaffCandidate[];

                const label = isHealthNetPlan
                  ? filtered.length
                    ? 'Active Admin/Super Admin · Health Net staff only'
                    : 'No active Admin/Super Admin marked Health Net staff in Staff Management.'
                  : filtered.length
                    ? 'Active Admin/Super Admin · Kaiser staff only'
                    : 'No active Admin/Super Admin marked Kaiser staff in Staff Management.';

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
    const currentAssignedStaffEmail = String((application as any)?.assignedStaffEmail || '').trim();
    // Radix Select shows blank when value is set but no matching SelectItem — keep the
    // current assignee visible even if they no longer pass Admin + Kaiser/HN staff filters.
    const assignedInEligibleList = Boolean(
      currentAssignedStaffId && staffList.some((staff) => staff.uid === currentAssignedStaffId)
    );
    const selectStaffList: StaffCandidate[] =
      currentAssignedStaffId && !assignedInEligibleList
        ? [
            {
              uid: currentAssignedStaffId,
              role: 'Staff',
              firstName: currentAssignedStaffName.split(/\s+/)[0] || currentAssignedStaffName,
              lastName: currentAssignedStaffName.split(/\s+/).slice(1).join(' '),
              email: currentAssignedStaffEmail || currentAssignedStaffId,
              displayName: currentAssignedStaffName || 'Assigned staff',
            },
            ...staffList,
          ]
        : staffList;
    const selectFilterLabel =
      currentAssignedStaffId && !assignedInEligibleList && !isLoadingStaff
        ? `${staffFilterLabel} · current assignee kept in list`
        : staffFilterLabel;

    return (
      <div className="space-y-2">
        <div className="text-xs text-muted-foreground">{selectFilterLabel}</div>
        <Select
          value={currentAssignedStaffId || undefined}
          onValueChange={(value) => void handleStaffAssignment(value)}
          disabled={isLoading || isLoadingStaff}
        >
          <SelectTrigger>
            <SelectValue
              placeholder={
                isLoadingStaff
                  ? 'Loading staff…'
                  : currentAssignedStaffName
                    ? currentAssignedStaffName
                    : 'Assign a staff member...'
              }
            />
          </SelectTrigger>
          <SelectContent>
            {selectStaffList.map((staff) => (
              <SelectItem key={staff.uid} value={staff.uid}>
                {staff.displayName}
                {staff.uid === currentAssignedStaffId && !assignedInEligibleList
                  ? ' (current)'
                  : ''}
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
            Reassign same staff
            {currentAssignedStaffName ? ` (${currentAssignedStaffName})` : ''}
          </Button>
        ) : null}
        {currentAssignedStaffId ? (
          <p className="text-[11px] text-muted-foreground">
            Reassigns {currentAssignedStaffName || 'this staff member'} again and re-sends the assignment email + Action Item.
          </p>
        ) : null}
      </div>
    );
}
