// Create Application: family-portal links, introductory email preview/send and unsaved-changes tracking.
// Extracted from page.tsx; bodies are unchanged. Shared page state arrives as `state`.
import type { useUser, } from '@/firebase';
import type { useToast } from '@/hooks/use-toast';
import { useMemo } from 'react';
import { getEmptyMemberData } from './components/member-data-helpers';
import type { CreateAppState } from './use-create-app-state';
import type { useCreateAppSubmit } from './use-create-app-submit';

type Toast = ReturnType<typeof useToast>['toast'];

export type UseCreateAppEmailToolsParams = {
  state: CreateAppState;
  submitApp: ReturnType<typeof useCreateAppSubmit>;
  toast: Toast;
  user: ReturnType<typeof useUser>['user'];
};

export function useCreateAppEmailTools({ state, submitApp, toast, user }: UseCreateAppEmailToolsParams) {
  const {
    intakeType,
    selectedAssignedStaffId,
    selectedAssignedStaffName,
    eligibilityScreenshotFiles,
    serviceRequestFile,
    setIsLoadingIntroEmailPreview,
    setIsSendingIntroEmail,
    introEmailDraft,
    setIntroEmailDraft,
    lastCreatedSkeleton,
    memberData,
  } = state;
  const {
    hasRequiredMemberName,
    isKaiserAuthReceivedIntake,
    hasPrimaryContactComplete,
  } = submitApp;

const familyPortalContinueLink = useMemo(() => {
    if (!lastCreatedSkeleton?.applicationId) return '';
    return `https://connectcalaim.com/pathway?applicationId=${encodeURIComponent(lastCreatedSkeleton.applicationId)}`;
  }, [lastCreatedSkeleton?.applicationId]);

  const familyPortalSignInLink = useMemo(() => {
    if (!lastCreatedSkeleton?.applicationId) return '';
    return `https://connectcalaim.com/invite/continue?applicationId=${encodeURIComponent(lastCreatedSkeleton.applicationId)}`;
  }, [lastCreatedSkeleton?.applicationId]);

  const copyToClipboard = async (label: string, value: string) => {
    const text = String(value || '').trim();
    if (!text) {
      toast({ title: `${label} unavailable`, description: 'Create a skeleton application first.' });
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      toast({ title: `${label} copied`, description: text });
    } catch {
      toast({ title: `Copy failed`, description: `Please copy manually: ${text}`, variant: 'destructive' });
    }
  };

  const loadIntroEmailPreview = async () => {
    const applicationId = String(lastCreatedSkeleton?.applicationId || '').trim();
    if (!applicationId) {
      toast({ title: 'No skeleton application', description: 'Create a skeleton application first.' });
      return;
    }
    if (!user) {
      toast({ title: 'Not signed in', description: 'Please refresh and try again.', variant: 'destructive' });
      return;
    }
    setIsLoadingIntroEmailPreview(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/admin/send-introductory-email', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          applicationId,
          mode: 'preview',
        }),
      });
      const data = (await res.json().catch(() => ({}))) as any;
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Failed to load introductory email preview.');
      }
      setIntroEmailDraft({
        to: String(data?.draft?.to || '').trim(),
        subject: String(data?.draft?.subject || '').trim(),
        message: String(data?.draft?.message || '').trim(),
        senderFrom: String(data?.sender?.from || '').trim(),
        senderWarning: String(data?.sender?.warning || '').trim(),
        senderUsesFallbackFrom: Boolean(data?.sender?.usesFallbackFrom),
      });
      toast({
        title: 'Preview loaded',
        description: `Introductory email draft is ready for review.`,
      });
    } catch (error: any) {
      toast({
        title: 'Preview failed',
        description: String(error?.message || 'Unable to load introductory email preview.'),
        variant: 'destructive',
      });
    } finally {
      setIsLoadingIntroEmailPreview(false);
    }
  };

  const sendIntroductoryEmail = async () => {
    const applicationId = String(lastCreatedSkeleton?.applicationId || '').trim();
    if (!applicationId) {
      toast({ title: 'No skeleton application', description: 'Create a skeleton application first.' });
      return;
    }
    if (!introEmailDraft) {
      toast({ title: 'No preview loaded', description: 'Load an introductory email preview first.' });
      return;
    }
    if (!selectedAssignedStaffId) {
      toast({
        title: 'Assigned case manager required',
        description: 'Assign staff before sending the introductory invite.',
        variant: 'destructive',
      });
      return;
    }
    if (!user) {
      toast({ title: 'Not signed in', description: 'Please refresh and try again.', variant: 'destructive' });
      return;
    }

    const to = String(introEmailDraft.to || '').trim();
    const subject = String(introEmailDraft.subject || '').trim();
    const message = String(introEmailDraft.message || '').trim();
    if (!to || !subject || !message) {
      toast({
        title: 'Missing email content',
        description: 'Recipient, subject, and message are required before sending.',
        variant: 'destructive',
      });
      return;
    }

    setIsSendingIntroEmail(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/admin/send-introductory-email', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          applicationId,
          mode: 'send',
          to,
          subject,
          message,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as any;
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Failed to send introductory email.');
      }
      toast({
        title: 'Introductory email sent',
        description: `Email sent to ${to} and logged in Email Logs.`,
      });
    } catch (error: any) {
      toast({
        title: 'Send failed',
        description: String(error?.message || 'Unable to send introductory email.'),
        variant: 'destructive',
      });
    } finally {
      setIsSendingIntroEmail(false);
    }
  };

  const isFormValid = isKaiserAuthReceivedIntake ? true : (hasRequiredMemberName && hasPrimaryContactComplete);

  const hasUnsavedChanges = useMemo(() => {
    const memberDefaults = getEmptyMemberData();
    const normalizedMemberData = Object.keys(memberDefaults).reduce<Record<string, string>>((acc, key) => {
      acc[key] = String((memberData as any)?.[key] || '');
      return acc;
    }, {});
    const baseMemberData = Object.keys(memberDefaults).reduce<Record<string, string>>((acc, key) => {
      acc[key] = String((memberDefaults as any)?.[key] || '');
      return acc;
    }, {});

    const currentSnapshot = JSON.stringify({
      intakeType,
      memberData: normalizedMemberData,
      selectedAssignedStaffId: String(selectedAssignedStaffId || ''),
      selectedAssignedStaffName: String(selectedAssignedStaffName || ''),
      eligibilityScreenshotCount: eligibilityScreenshotFiles.length,
      serviceRequestFileName: serviceRequestFile?.name || '',
    });
    const initialSnapshot = JSON.stringify({
      intakeType: 'standard',
      memberData: baseMemberData,
      selectedAssignedStaffId: '',
      selectedAssignedStaffName: '',
      eligibilityScreenshotCount: 0,
      serviceRequestFileName: '',
    });
    return currentSnapshot !== initialSnapshot;
  }, [
    intakeType,
    memberData,
    selectedAssignedStaffId,
    selectedAssignedStaffName,
    eligibilityScreenshotFiles.length,
    serviceRequestFile?.name,
  ]);

  return {
    familyPortalContinueLink,
    familyPortalSignInLink,
    copyToClipboard,
    loadIntroEmailPreview,
    sendIntroductoryEmail,
    isFormValid,
    hasUnsavedChanges,
  };
}
