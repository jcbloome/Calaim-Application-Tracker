'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAdmin } from '@/hooks/use-admin';
import { useRouter } from 'next/navigation';
import { format } from 'date-fns';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Loader2, Mail, Send, TestTube2, Copy, Check, Plus, X } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { normalizeRcfeNameForAssignment } from '@/lib/rcfe-utils';
import { firebaseAuthHeaders } from '@/lib/admin-fetch';
import { splitEmailList } from '@/lib/rcfe-bulk-email-fields';

type AdditionalEmailLogEntry = {
  id: string;
  emails: string[];
  note: string;
  listMode: string;
  addedByEmail: string;
  createdAtIso: string;
};

interface RcfeRegistration {
  [key: string]: any;
}

type RecipientListMode = 'all' | 'health_net';

const normalizeLookupToken = (value: unknown) =>
  String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

const isHealthNetMember = (member: Record<string, unknown>) => {
  const plan = String(member?.CalAIM_MCO || '').trim().toLowerCase();
  return plan.includes('health') && plan.includes('net');
};

const isAuthorizedMember = (member: Record<string, unknown>) => {
  const status = String(member?.CalAIM_Status || '').trim().toLowerCase();
  if (!status) return false;
  return status === 'authorized' || status.startsWith('authorized ');
};

const hasAssignedRcfe = (member: Record<string, unknown>) => {
  const rcfeName = String(normalizeRcfeNameForAssignment(member?.RCFE_Name || '') || '')
    .trim()
    .toLowerCase();
  const rcfeAddress = String(member?.RCFE_Address || '').trim();
  if (rcfeAddress) return true;
  if (!rcfeName) return false;
  if (rcfeName.includes('calaim_use') || rcfeName.includes('calaim use')) return false;
  if (rcfeName === 'unknown' || rcfeName === 'unassigned') return false;
  return true;
};

const getFieldValue = (record: RcfeRegistration, keys: string[]) => {
  for (const key of keys) {
    if (record[key] !== undefined && record[key] !== null && record[key] !== '') {
      return record[key];
    }
  }

  const recordKeys = Object.keys(record);
  for (const key of keys) {
    const match = recordKeys.find((recordKey) => recordKey.toLowerCase() === key.toLowerCase());
    if (match && record[match] !== undefined && record[match] !== null && record[match] !== '') {
      return record[match];
    }
  }

  return 'N/A';
};

const normalizeEmail = (value: unknown) => {
  const raw = String(value || '').trim().toLowerCase();
  if (!raw || !raw.includes('@')) return '';
  return raw;
};

/**
 * Emails from CalAIM_tbl_New_RCFE_Registration for a facility:
 * RCFE_Registered_User_Email, RCFE_Administrator_Email / RCFE_Admin_Email, plus owner fields.
 * Cells may contain multiple addresses.
 */
const extractRegistrationEmails = (record: RcfeRegistration) => {
  const keys = [
    'RCFE_Registered_User_Email',
    'RCFE_Registered_UserEmail',
    'Registered_User_Email',
    'RCFE_Administrator_Email',
    'RCFE_Adminstrator_Email', // Caspio typo variant if present
    'RCFE_Admin_Email',
    'RCFE_AdminEmail',
    'CalAIM_RCFE_Owner_Email',
    'RCFE_Owner_Email',
    'Email',
  ];
  const emails: string[] = [];
  for (const key of keys) {
    const raw = getFieldValue(record, [key]);
    if (raw === 'N/A') continue;
    for (const email of splitEmailList(raw)) {
      if (!emails.includes(email)) emails.push(email);
    }
  }
  return emails;
};

const extractMemberOwnerEmail = (member: Record<string, unknown>) =>
  normalizeEmail(
    member.CalAIM_RCFE_Owner_Email ||
      member.RCFE_Owner_Email ||
      member.CalAIM_RCFE_OwnerEmail ||
      ''
  );

const getRegistrationRcfeIds = (record: RcfeRegistration) => {
  const ids = [
    getFieldValue(record, ['RCFE_Registered_ID', 'User_Registered_For_RCFE_ID', 'RCFE_ID', 'RCFE_ID2']),
  ]
    .map((value) => String(value || '').trim())
    .filter((value) => value && value !== 'N/A');
  return ids;
};

const getRegistrationNameToken = (record: RcfeRegistration) =>
  normalizeLookupToken(getFieldValue(record, ['RCFE_Name', 'RCFE Name', 'RCFE']));

const collectOwnerEmailsForRegistrations = (
  records: RcfeRegistration[],
  members: Record<string, unknown>[]
) => {
  const registeredIds = new Set<string>();
  const nameTokens = new Set<string>();
  records.forEach((record) => {
    getRegistrationRcfeIds(record).forEach((id) => registeredIds.add(id));
    const nameToken = getRegistrationNameToken(record);
    if (nameToken) nameTokens.add(nameToken);
  });

  const ownerEmails: string[] = [];
  members.forEach((member) => {
    if (!hasAssignedRcfe(member)) return;
    const rid = String(member.RCFE_Registered_ID || '').trim();
    const nameToken = normalizeLookupToken(normalizeRcfeNameForAssignment(member.RCFE_Name));
    const matches =
      (rid && registeredIds.has(rid)) || (Boolean(nameToken) && nameTokens.has(nameToken));
    if (!matches) return;
    const ownerEmail = extractMemberOwnerEmail(member);
    if (ownerEmail) ownerEmails.push(ownerEmail);
  });
  return ownerEmails;
};

export default function RcfeBulkEmailPage() {
  const { isSuperAdmin, isLoading: isAdminLoading } = useAdmin();
  const router = useRouter();
  const { toast } = useToast();
  const [registrations, setRegistrations] = useState<RcfeRegistration[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [hasLoadedRegistrations, setHasLoadedRegistrations] = useState(false);
  /** Emails from Caspio/registration build (before manual adds). */
  const [baseRecipients, setBaseRecipients] = useState<string[]>([]);
  /** Manually added emails for this send (session). */
  const [additionalRecipients, setAdditionalRecipients] = useState<string[]>([]);
  const [additionalEmailDraft, setAdditionalEmailDraft] = useState('');
  const [additionalNoteDraft, setAdditionalNoteDraft] = useState('');
  const [isAddingEmails, setIsAddingEmails] = useState(false);
  const [additionalLog, setAdditionalLog] = useState<AdditionalEmailLogEntry[]>([]);
  const [isLoadingAdditionalLog, setIsLoadingAdditionalLog] = useState(false);
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [testEmail, setTestEmail] = useState('');
  const [isSendingTest, setIsSendingTest] = useState(false);
  const [isSendingBulk, setIsSendingBulk] = useState(false);
  const [copiedRecipients, setCopiedRecipients] = useState(false);
  const [recipientListMode, setRecipientListMode] = useState<RecipientListMode | null>(null);
  const [isBuildingRecipientList, setIsBuildingRecipientList] = useState(false);
  const [membersSource, setMembersSource] = useState<'firestore-cache' | 'caspio-direct' | null>(
    null
  );
  const [isLivePullingMembers, setIsLivePullingMembers] = useState(false);

  const recipients = useMemo(() => {
    const merged = [...baseRecipients, ...additionalRecipients]
      .map((email) => normalizeEmail(email))
      .filter(Boolean);
    return Array.from(new Set(merged));
  }, [baseRecipients, additionalRecipients]);

  const recipientListText = recipients.join(', ');
  const recipientListLabel =
    recipientListMode === 'health_net'
      ? `Health Net RCFEs with authorized CalAIM members${
          membersSource === 'caspio-direct'
            ? ' (live Caspio)'
            : membersSource === 'firestore-cache'
              ? ' (Firestore cache)'
              : ''
        }`
      : recipientListMode === 'all'
        ? 'All registered RCFEs'
        : additionalRecipients.length && !baseRecipients.length
          ? 'Manual recipients only'
          : '';

  const loadAdditionalLog = useCallback(async () => {
    setIsLoadingAdditionalLog(true);
    try {
      const res = await fetch('/api/rcfe-bulk-email/additional-log?limit=40', {
        headers: await firebaseAuthHeaders(),
        cache: 'no-store',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || `Could not load additional email log (HTTP ${res.status})`);
      }
      setAdditionalLog(Array.isArray(data.entries) ? data.entries : []);
    } catch (error: unknown) {
      console.warn('[rcfe-bulk-email] additional log load failed:', error);
    } finally {
      setIsLoadingAdditionalLog(false);
    }
  }, []);

  useEffect(() => {
    if (!isAdminLoading && !isSuperAdmin) {
      router.push('/admin');
    }
  }, [isSuperAdmin, isAdminLoading, router]);

  useEffect(() => {
    if (isAdminLoading || !isSuperAdmin) return;
    void loadAdditionalLog();
  }, [isAdminLoading, isSuperAdmin, loadAdditionalLog]);

  const fetchRegistrations = async (): Promise<RcfeRegistration[]> => {
    const response = await fetch('/api/rcfe-registrations', { headers: await firebaseAuthHeaders() });
    const data = await response.json();
    if (!data.success) {
      throw new Error(data.error || 'Failed to load registrations');
    }
    const records = (data.records || []) as RcfeRegistration[];
    setRegistrations(records);
    setHasLoadedRegistrations(true);
    return records;
  };

  const loadRegistrations = async () => {
    try {
      setIsLoading(true);
      await fetchRegistrations();
    } catch (error: any) {
      toast({
        title: 'Load Failed',
        description: error.message || 'Unable to load RCFE registrations',
        variant: 'destructive',
      });
    } finally {
      setIsLoading(false);
    }
  };

  const loadMembers = async (opts?: { live?: boolean }) => {
    const live = Boolean(opts?.live);
    const url = live ? '/api/all-members?refresh=1' : '/api/all-members';
    const response = await fetch(url, { headers: await firebaseAuthHeaders() });
    const data = (await response.json().catch(() => ({}))) as any;
    if (!response.ok || !data?.success) {
      throw new Error(data?.error || data?.details || `Member fetch failed (HTTP ${response.status})`);
    }
    const source =
      data?.source === 'caspio-direct' || live ? 'caspio-direct' : 'firestore-cache';
    setMembersSource(source);
    return {
      members: (Array.isArray(data.members) ? data.members : []) as Record<string, unknown>[],
      source: source as 'firestore-cache' | 'caspio-direct',
      count: Number(data.count || 0),
    };
  };

  const loadHealthNetRcfeKeys = async (opts?: { live?: boolean }) => {
    const { members, source } = await loadMembers(opts);
    const registeredIds = new Set<string>();
    const nameTokens = new Set<string>();
    let healthNetMemberCount = 0;

    members.forEach((member) => {
      if (!isHealthNetMember(member) || !isAuthorizedMember(member) || !hasAssignedRcfe(member)) return;
      healthNetMemberCount += 1;
      const rid = String(member.RCFE_Registered_ID || '').trim();
      if (rid) registeredIds.add(rid);
      const nameToken = normalizeLookupToken(normalizeRcfeNameForAssignment(member.RCFE_Name));
      if (nameToken) nameTokens.add(nameToken);
    });

    return { registeredIds, nameTokens, healthNetMemberCount, members, source };
  };

  const registrationHasHealthNetMembers = (
    record: RcfeRegistration,
    registeredIds: Set<string>,
    nameTokens: Set<string>
  ) => {
    const ids = getRegistrationRcfeIds(record);
    if (ids.some((id) => registeredIds.has(id))) return true;
    const nameToken = getRegistrationNameToken(record);
    return Boolean(nameToken && nameTokens.has(nameToken));
  };

  const applyRecipientList = (emails: string[], mode: RecipientListMode, description: string) => {
    // One send per contact even when the same email appears on multiple RCFEs.
    const unique = Array.from(
      new Set(emails.map((e) => normalizeEmail(e)).filter(Boolean))
    );
    setBaseRecipients(unique);
    // Keep manually added emails across Caspio rebuilds.
    setRecipientListMode(mode);
    setCopiedRecipients(false);
    const totalUnique = Array.from(
      new Set([...unique, ...additionalRecipients].map((e) => normalizeEmail(e)).filter(Boolean))
    ).length;
    if (unique.length === 0 && additionalRecipients.length === 0) {
      toast({
        title: 'No Recipients',
        description,
        variant: 'destructive',
      });
      return;
    }
    toast({
      title: 'Recipient list ready',
      description: `${unique.length} from Caspio${
        additionalRecipients.length
          ? ` + ${additionalRecipients.length} manual (${totalUnique} unique total)`
          : ''
      } — ${description}`,
    });
  };

  const handleAddAdditionalEmails = async () => {
    const parsed = splitEmailList(additionalEmailDraft);
    if (!parsed.length) {
      toast({
        title: 'No valid emails',
        description: 'Enter one or more emails (comma or space separated).',
        variant: 'destructive',
      });
      return;
    }

    const existing = new Set(recipients);
    const toAdd = parsed.filter((email) => !existing.has(email));
    if (!toAdd.length) {
      toast({
        title: 'Already on the list',
        description: 'Those emails are already in the recipient list.',
      });
      setAdditionalEmailDraft('');
      return;
    }

    try {
      setIsAddingEmails(true);
      const res = await fetch('/api/rcfe-bulk-email/additional-log', {
        method: 'POST',
        headers: { ...(await firebaseAuthHeaders()), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          emails: toAdd,
          note: additionalNoteDraft.trim(),
          listMode: recipientListMode || 'manual',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || `Could not log additional emails (HTTP ${res.status})`);
      }

      setAdditionalRecipients((prev) => Array.from(new Set([...prev, ...toAdd])));
      setAdditionalEmailDraft('');
      setAdditionalNoteDraft('');
      if (data.entry) {
        setAdditionalLog((prev) => [data.entry as AdditionalEmailLogEntry, ...prev].slice(0, 40));
      } else {
        void loadAdditionalLog();
      }
      toast({
        title: 'Emails added',
        description: `Added ${toAdd.length} email${toAdd.length === 1 ? '' : 's'} to the recipient list (logged).`,
      });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Unable to add emails.';
      toast({ title: 'Add failed', description: message, variant: 'destructive' });
    } finally {
      setIsAddingEmails(false);
    }
  };

  const removeAdditionalEmail = (email: string) => {
    const target = normalizeEmail(email);
    setAdditionalRecipients((prev) => prev.filter((item) => item !== target));
  };

  const buildRecipients = async () => {
    if (!hasLoadedRegistrations || registrations.length === 0) {
      toast({
        title: 'Load registrations first',
        description: 'Click Load RCFE Registrations before building the recipient list.',
        variant: 'destructive',
      });
      return;
    }

    try {
      setIsBuildingRecipientList(true);
      const registrationEmails = registrations.flatMap(extractRegistrationEmails);
      let ownerEmails: string[] = [];
      try {
        const { members } = await loadMembers();
        ownerEmails = collectOwnerEmailsForRegistrations(registrations, members);
      } catch (memberError: any) {
        // Still build from registration contacts if member cache is unavailable.
        toast({
          title: 'Owner emails skipped',
          description:
            memberError?.message ||
            'Could not load CalAIM members for CalAIM_RCFE_Owner_Email. Registration emails only.',
          variant: 'destructive',
        });
      }

      applyRecipientList(
        [...registrationEmails, ...ownerEmails],
        'all',
        'registered RCFE contacts plus CalAIM_RCFE_Owner_Email, formatted for copy/paste.'
      );
    } finally {
      setIsBuildingRecipientList(false);
    }
  };

  /**
   * One-click recipient list for registered RCFEs with Health Net members.
   * `live: true` pulls all CalAIM members from Caspio (not Firestore cache).
   */
  const buildHealthNetRecipients = async (opts?: { live?: boolean }) => {
    const live = Boolean(opts?.live);
    try {
      setIsBuildingRecipientList(true);
      if (live) setIsLivePullingMembers(true);

      const registrationRows =
        hasLoadedRegistrations && registrations.length > 0
          ? registrations
          : await fetchRegistrations();

      if (!registrationRows.length) {
        toast({
          title: 'No registrations',
          description: 'Caspio returned no RCFE registrations.',
          variant: 'destructive',
        });
        return;
      }

      if (live) {
        toast({
          title: 'Live Caspio pull started',
          description: 'Fetching all CalAIM members from Caspio — this can take a few minutes.',
        });
      }

      const { registeredIds, nameTokens, healthNetMemberCount, members, source } =
        await loadHealthNetRcfeKeys({ live });
      const matchedRegistrations = registrationRows.filter((record) =>
        registrationHasHealthNetMembers(record, registeredIds, nameTokens)
      );
      const registrationEmails = matchedRegistrations.flatMap(extractRegistrationEmails);
      const ownerEmails = collectOwnerEmailsForRegistrations(matchedRegistrations, members).concat(
        // Also include owner emails directly from Health Net authorized members with an RCFE.
        members
          .filter(
            (member) =>
              isHealthNetMember(member) && isAuthorizedMember(member) && hasAssignedRcfe(member)
          )
          .map(extractMemberOwnerEmail)
          .filter(Boolean)
      );

      const sourceLabel = source === 'caspio-direct' ? 'live Caspio' : 'Firestore cache';
      applyRecipientList(
        [...registrationEmails, ...ownerEmails],
        'health_net',
        `${matchedRegistrations.length} registered RCFE${
          matchedRegistrations.length === 1 ? '' : 's'
        } with Health Net members (${healthNetMemberCount} authorized Health Net members · ${sourceLabel}).`
      );
    } catch (error: any) {
      toast({
        title: live ? 'Live Health Net list failed' : 'Health Net list failed',
        description: error?.message || 'Could not build Health Net recipient list.',
        variant: 'destructive',
      });
    } finally {
      setIsBuildingRecipientList(false);
      setIsLivePullingMembers(false);
    }
  };

  const copyRecipientList = async () => {
    if (!recipientListText) return;
    try {
      await navigator.clipboard.writeText(recipientListText);
      setCopiedRecipients(true);
      toast({
        title: 'Copied',
        description: `${recipients.length} emails copied — paste into Gmail To or Bcc.`,
      });
      window.setTimeout(() => setCopiedRecipients(false), 2000);
    } catch {
      toast({
        title: 'Copy failed',
        description: 'Select the list below and copy manually (Ctrl+C).',
        variant: 'destructive',
      });
    }
  };

  const handleSendTest = async () => {
    if (!subject.trim() || !message.trim() || !testEmail.trim()) {
      toast({
        title: 'Missing Details',
        description: 'Provide a subject, message, and test email address.',
        variant: 'destructive'
      });
      return;
    }

    try {
      setIsSendingTest(true);
      const response = await fetch('/api/rcfe-bulk-email', {
        method: 'POST',
        headers: { ...(await firebaseAuthHeaders()), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subject,
          message,
          recipients: [testEmail.trim()],
          isTest: true
        })
      });

      const data = await response.json();
      if (!data.success) {
        throw new Error(data.error || 'Failed to send test email');
      }

      toast({
        title: 'Test Email Sent',
        description: `Sent to ${testEmail.trim()}.`
      });
    } catch (error: any) {
      toast({
        title: 'Test Failed',
        description: error.message || 'Unable to send test email',
        variant: 'destructive'
      });
    } finally {
      setIsSendingTest(false);
    }
  };

  const handleSendBulk = async () => {
    if (!subject.trim() || !message.trim()) {
      toast({
        title: 'Missing Details',
        description: 'Provide a subject and message before sending.',
        variant: 'destructive'
      });
      return;
    }

    if (recipients.length === 0) {
      toast({
        title: 'No Recipients',
        description: 'Load registrations and build the recipient list first.',
        variant: 'destructive'
      });
      return;
    }

    try {
      setIsSendingBulk(true);
      const response = await fetch('/api/rcfe-bulk-email', {
        method: 'POST',
        headers: { ...(await firebaseAuthHeaders()), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subject,
          message,
          recipients,
          additionalRecipients,
          listMode: recipientListMode || 'manual',
        })
      });

      const data = await response.json();
      if (!data.success) {
        throw new Error(data.error || 'Failed to send bulk email');
      }

      toast({
        title: 'Bulk Email Sent',
        description: `Sent to ${data.sent} contacts${
          additionalRecipients.length
            ? ` (${additionalRecipients.length} manually added)`
            : ''
        }.`,
      });
    } catch (error: any) {
      toast({
        title: 'Send Failed',
        description: error.message || 'Unable to send bulk email',
        variant: 'destructive'
      });
    } finally {
      setIsSendingBulk(false);
    }
  };

  if (isAdminLoading || !isSuperAdmin) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <Loader2 className="h-8 w-8 animate-spin" />
      </div>
    );
  }

  return (
    <div className="container mx-auto p-6 space-y-8">
      <div className="flex items-center gap-3">
        <Mail className="h-8 w-8 text-primary" />
        <div>
          <h1 className="text-3xl font-bold">RCFE Bulk Email Sender</h1>
          <p className="text-muted-foreground">
            Send messages using RCFE_Registered_User_Email, RCFE_Administrator_Email, and
            CalAIM_RCFE_Owner_Email (deduped).
          </p>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Message Builder</CardTitle>
          <CardDescription>
            Compose the message and send a test before bulk delivery.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <label className="text-sm font-medium">Subject</label>
            <Input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Email subject" />
          </div>
          <div className="space-y-2">
            <label className="text-sm font-medium">Message</label>
            <Textarea
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Write the email message..."
              rows={6}
            />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className="text-sm font-medium">Send test to</label>
              <Input
                value={testEmail}
                onChange={(e) => setTestEmail(e.target.value)}
                placeholder="test@carehomefinders.com"
              />
            </div>
            <div className="flex items-end gap-2">
              <Button
                variant="outline"
                onClick={handleSendTest}
                disabled={isSendingTest}
                className="w-full"
              >
                {isSendingTest ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <TestTube2 className="mr-2 h-4 w-4" />}
                Send Test
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Badge variant="secondary">
              {recipients.length} recipients selected
              {recipientListLabel ? ` · ${recipientListLabel}` : ''}
              {additionalRecipients.length
                ? ` · ${additionalRecipients.length} manual`
                : ''}
            </Badge>
            <Button onClick={handleSendBulk} disabled={isSendingBulk} className="ml-auto">
              {isSendingBulk ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
              Send Bulk Email
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Gmail recipient list</CardTitle>
          <CardDescription>
            Comma-separated emails for paste into Gmail To or Bcc
            {recipients.length
              ? ` (${recipients.length} unique${
                  recipientListLabel ? ` · ${recipientListLabel}` : ''
                }${
                  additionalRecipients.length
                    ? ` · ${additionalRecipients.length} manually added`
                    : ''
                })`
              : ' — load Health Net / all recipients, or add emails below'}.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {recipients.length > 0 ? (
            <>
              <Textarea
                readOnly
                value={recipientListText}
                rows={Math.min(12, Math.max(4, Math.ceil(recipients.length / 8)))}
                className="font-mono text-sm"
                onFocus={(e) => e.target.select()}
              />
              <div className="flex flex-wrap items-center gap-3">
                <Button variant="outline" onClick={copyRecipientList}>
                  {copiedRecipients ? (
                    <Check className="mr-2 h-4 w-4" />
                  ) : (
                    <Copy className="mr-2 h-4 w-4" />
                  )}
                  {copiedRecipients ? 'Copied' : 'Copy all emails'}
                </Button>
                <span className="text-xs text-muted-foreground">
                  Tip: use Bcc in Gmail so recipients cannot see each other&apos;s addresses.
                </span>
              </div>
            </>
          ) : (
            <div className="rounded-md border border-dashed px-3 py-6 text-center text-sm text-muted-foreground">
              No recipients yet. Load a Caspio list above, or add emails manually below.
            </div>
          )}

          <div className="space-y-3 rounded-md border bg-slate-50/60 p-3">
            <div className="text-sm font-medium">Add emails to this send</div>
            <Textarea
              value={additionalEmailDraft}
              onChange={(e) => setAdditionalEmailDraft(e.target.value)}
              placeholder="name@example.com, another@facility.org"
              rows={3}
              className="font-mono text-sm bg-white"
            />
            <Input
              value={additionalNoteDraft}
              onChange={(e) => setAdditionalNoteDraft(e.target.value)}
              placeholder="Optional note for the log (why these were added)"
              className="bg-white"
            />
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                onClick={() => void handleAddAdditionalEmails()}
                disabled={isAddingEmails || !additionalEmailDraft.trim()}
              >
                {isAddingEmails ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Plus className="mr-2 h-4 w-4" />
                )}
                Add to list &amp; log
              </Button>
              {additionalRecipients.length > 0 ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setAdditionalRecipients([])}
                >
                  Clear manual adds ({additionalRecipients.length})
                </Button>
              ) : null}
            </div>
            {additionalRecipients.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {additionalRecipients.map((email) => (
                  <Badge
                    key={email}
                    variant="outline"
                    className="gap-1 border-sky-300 bg-sky-50 text-sky-950 pr-1"
                  >
                    <span className="font-mono text-xs">{email}</span>
                    <button
                      type="button"
                      className="rounded p-0.5 hover:bg-sky-100"
                      aria-label={`Remove ${email}`}
                      onClick={() => removeAdditionalEmail(email)}
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </Badge>
                ))}
              </div>
            ) : null}
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <div className="text-sm font-medium">Additional email log</div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={isLoadingAdditionalLog}
                onClick={() => void loadAdditionalLog()}
              >
                {isLoadingAdditionalLog ? (
                  <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
                ) : null}
                Refresh log
              </Button>
            </div>
            {additionalLog.length === 0 ? (
              <div className="text-xs text-muted-foreground">
                No manually added emails logged yet.
              </div>
            ) : (
              <div className="max-h-56 overflow-y-auto rounded-md border divide-y text-sm">
                {additionalLog.map((entry) => (
                  <div key={entry.id} className="px-3 py-2 space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <span>
                        {entry.createdAtIso
                          ? format(new Date(entry.createdAtIso), 'MMM d, yyyy h:mm a')
                          : '—'}
                      </span>
                      {entry.addedByEmail ? <span>· {entry.addedByEmail}</span> : null}
                      {entry.listMode ? (
                        <Badge variant="outline" className="h-5 text-[10px]">
                          {entry.listMode}
                        </Badge>
                      ) : null}
                    </div>
                    <div className="font-mono text-xs break-all">
                      {entry.emails.join(', ')}
                    </div>
                    {entry.note ? (
                      <div className="text-xs text-muted-foreground">{entry.note}</div>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Registered RCFEs</CardTitle>
          <CardDescription>
            Registrations always pull live from Caspio. For Health Net matching, use the Firestore
            cache (fast) or a live Caspio member pull (slower, up to a few minutes).
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap items-center gap-3 mb-4">
            <Button
              onClick={() => void buildHealthNetRecipients()}
              disabled={isLoading || isBuildingRecipientList}
            >
              {isBuildingRecipientList && !isLivePullingMembers ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : null}
              Load Health Net RCFE emails
            </Button>
            <Button
              variant="secondary"
              onClick={() => void buildHealthNetRecipients({ live: true })}
              disabled={isLoading || isBuildingRecipientList}
            >
              {isLivePullingMembers ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Live pull members (Caspio)
            </Button>
            <Button
              variant="outline"
              onClick={loadRegistrations}
              disabled={isLoading || isBuildingRecipientList}
            >
              {isLoading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Load RCFE Registrations
            </Button>
            <Button
              variant="outline"
              onClick={() => void buildRecipients()}
              disabled={
                !hasLoadedRegistrations ||
                registrations.length === 0 ||
                isBuildingRecipientList
              }
            >
              {isBuildingRecipientList && !isLivePullingMembers ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : null}
              Build All Recipients
            </Button>
            {hasLoadedRegistrations && (
              <Badge variant="secondary">{registrations.length} records loaded</Badge>
            )}
            {membersSource && (
              <Badge variant="outline">
                Members: {membersSource === 'caspio-direct' ? 'live Caspio' : 'Firestore cache'}
              </Badge>
            )}
          </div>

          {!hasLoadedRegistrations ? (
            <div className="text-sm text-muted-foreground">
              Use <span className="font-medium">Load Health Net RCFE emails</span> (cache) or{' '}
              <span className="font-medium">Live pull members (Caspio)</span> for a one-click
              recipient list, or load registrations to browse the table first.
            </div>
          ) : isLoading ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading RCFE registrations...
            </div>
          ) : (
            <div className="overflow-auto">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="text-left border-b">
                    <th className="py-2 pr-4">RCFE Name</th>
                    <th className="py-2 pr-4">RCFE ID</th>
                    <th className="py-2 pr-4">Registered User</th>
                    <th className="py-2 pr-4">Registered User Email</th>
                    <th className="py-2 pr-4">Administrator Email</th>
                    <th className="py-2 pr-4">Verification Email Sent</th>
                    <th className="py-2 pr-4">Verification Sent To</th>
                  </tr>
                </thead>
                <tbody>
                  {registrations.map((record, index) => {
                    const rcfeName = getFieldValue(record, ['RCFE_Name', 'RCFE Name', 'RCFE']);
                    const rcfeId = getFieldValue(record, ['User_Registered_For_RCFE_ID', 'RCFE_ID', 'RCFE_ID2']);
                    const firstName = getFieldValue(record, ['RCFE_Registered_User_First', 'Registered_User_First', 'First_Name']);
                    const lastName = getFieldValue(record, ['RCFE_Registered_User_Last', 'Registered_User_Last', 'Last_Name']);
                    const email = getFieldValue(record, ['RCFE_Registered_User_Email', 'Registered_User_Email', 'Email']);
                    const adminEmail = getFieldValue(record, [
                      'RCFE_Administrator_Email',
                      'RCFE_Adminstrator_Email',
                      'RCFE_Admin_Email',
                      'RCFE_AdminEmail',
                    ]);
                    const verificationSent = getFieldValue(record, ['Verification_Email_Sent', 'Verification_Email_Status', 'Verification_Status']);
                    const verificationSentTo = getFieldValue(record, ['Verification_Email_Sent_To', 'Verification_Recipient', 'Verification_Email']);

                    return (
                      <tr key={`${rcfeId}-${index}`} className="border-b last:border-b-0">
                        <td className="py-2 pr-4">{rcfeName}</td>
                        <td className="py-2 pr-4">{rcfeId}</td>
                        <td className="py-2 pr-4">{`${firstName} ${lastName}`.trim()}</td>
                        <td className="py-2 pr-4">{email}</td>
                        <td className="py-2 pr-4">{adminEmail}</td>
                        <td className="py-2 pr-4">{verificationSent}</td>
                        <td className="py-2 pr-4">{verificationSentTo}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
