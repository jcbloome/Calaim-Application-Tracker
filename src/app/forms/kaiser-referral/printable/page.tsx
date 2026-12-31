'use client';

import React, { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { PrintableKaiserReferralForm } from '@/components/forms/PrintableKaiserReferralForm';
import { Button } from '@/components/ui/button';
import { useUser } from '@/firebase/provider';
import { appAlert } from '@/components/AppDialogHost';
import { caregiverFromBestContact } from '@/lib/kaiser-referral-caregiver';
import { isUsableKaiserReferralAddress } from '@/lib/kaiser-referral-addresses';
import { downloadAuthedFile, fetchAuthedFile } from '@/lib/authed-file';
import { kaiserReferralMemberApplicationHref } from '@/lib/kaiser-referral-return';

const KAISER_NORTH_INTAKE_EMAIL = 'regmcdurns-kpnc@kp.org';
const KAISER_SOUTH_INTAKE_EMAIL = 'RegCareCoordCaseMgmt@kp.org';
const DEFAULT_REFERRER_NAME = 'Jason Bloome';
const DEFAULT_REFERRER_ORGANIZATION = 'Connections Care Home Consultants, LLC';
const DEFAULT_REFERRER_NPI = '1508537325';
const DEFAULT_REFERRER_ADDRESS = '1763 East Sandalwood Drive, Palm Springs, CA 92262';
const DEFAULT_REFERRER_EMAIL = 'jason@carehomefinders.com';
const DEFAULT_REFERRER_PHONE = '800-330-5993';
const DEFAULT_REFERRER_RELATIONSHIP = 'Community Support (CalAIM)';

function normalizeCountyName(value: unknown): string {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/ county$/i, '')
    .replace(/[^a-z]/g, '');
}

const lineText = (value: unknown) => String(value || '').trim();

function getKaiserRegionFromCounty(county: unknown): 'Kaiser North' | 'Kaiser South' | '' {
  const normalized = normalizeCountyName(county);
  if (!normalized) return '';

  const kaiserNorthCounties = new Set([
    'alameda', 'contracosta', 'marin', 'napa', 'sanfrancisco', 'sanmateo', 'santaclara', 'solano', 'sonoma',
    'sacramento', 'yolo', 'placer', 'eldorado', 'sutter', 'yuba', 'amador', 'nevada',
    'sanjoaquin', 'stanislaus', 'merced', 'madera', 'fresno', 'kings',
    'butte', 'shasta', 'tehama', 'glenn', 'colusa', 'humboldt', 'delnorte', 'siskiyou', 'trinity',
    'mendocino', 'lake', 'lassen', 'modoc', 'plumas',
  ]);

  return kaiserNorthCounties.has(normalized) ? 'Kaiser North' : 'Kaiser South';
}

function KaiserReferralPrintableContent() {
  const searchParams = useSearchParams() ?? new URLSearchParams();
  const pathname = usePathname() ?? '';
  const router = useRouter();
  const { user } = useUser();
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
  const [hasReviewedPdfPreview, setHasReviewedPdfPreview] = useState(false);
  /** In-page PDF viewer — a new tab pointed at a blob: URL is treated as a Google search. */
  const [previewBlobUrl, setPreviewBlobUrl] = useState('');
  const loggedInUserEmail = String(user?.email || '').trim().toLowerCase();
  const loggedInUserName = String((user as any)?.displayName || (user as any)?.name || '').trim();
  const submitterNameFromQuery = String(searchParams.get('submitterName') || '').trim();
  const submitterEmailFromQuery = String(searchParams.get('submitterEmail') || '').trim().toLowerCase();
  const effectiveSubmitterName = loggedInUserName || submitterNameFromQuery;
  const effectiveSubmitterEmail = loggedInUserEmail || submitterEmailFromQuery;

  React.useEffect(() => {
    if (!pathname.startsWith('/forms/kaiser-referral/printable')) return;
    const query = searchParams.toString();
    const target = `/admin/kaiser-referral-generator/printable${query ? `?${query}` : ''}`;
    router.replace(target);
  }, [pathname, router, searchParams]);

  const formPrefill = useMemo(
    () => ({
      applicationId: searchParams.get('applicationId') || '',
      userId: searchParams.get('userId') || '',
      memberName: searchParams.get('memberName') || '',
      memberDob: searchParams.get('memberDob') || '',
      memberPhone: searchParams.get('memberPhone') || '',
      memberEmail: searchParams.get('memberEmail') || '',
      memberAddress: searchParams.get('memberAddress') || '',
      memberMrn: searchParams.get('memberMrn') || '',
      memberMediCal: searchParams.get('memberMediCal') || '',
      caregiverName: searchParams.get('caregiverName') || '',
      caregiverContact: searchParams.get('caregiverContact') || '',
      bestContactFirst: searchParams.get('bestContactFirst') || '',
      bestContactLast: searchParams.get('bestContactLast') || '',
      bestContactPhone: searchParams.get('bestContactPhone') || '',
      bestContactRelationship: searchParams.get('bestContactRelationship') || '',
      bestContactEmail: searchParams.get('bestContactEmail') || '',
      referralDate: searchParams.get('referralDate') || '',
      referrerName: DEFAULT_REFERRER_NAME,
      referrerOrganization: searchParams.get('referrerOrganization') || DEFAULT_REFERRER_ORGANIZATION,
      referrerNpi: searchParams.get('referrerNpi') || DEFAULT_REFERRER_NPI,
      referrerAddress: searchParams.get('referrerAddress') || DEFAULT_REFERRER_ADDRESS,
      referrerEmail: DEFAULT_REFERRER_EMAIL,
      referrerPhone: searchParams.get('referrerPhone') || DEFAULT_REFERRER_PHONE,
      referrerRelationship: searchParams.get('referrerRelationship') || DEFAULT_REFERRER_RELATIONSHIP,
      // Prefill from Caspio Name_Where_Residing / Current_* via launcher query params.
      currentLocationName: searchParams.get('currentLocationName') || '',
      currentLocationAddress: searchParams.get('currentLocationAddress') || '',
      // Staff type current cost / how it is paid on this form — never prefill from Caspio or other fields.
      alft22CurrentCost: '',
      alftTransitionsComments: searchParams.get('alftTransitionsComments') || '',
      healthPlan: searchParams.get('healthPlan') || '',
      memberCounty: searchParams.get('memberCounty') || '',
      alft21Choice: searchParams.get('alft21Choice') || '',
      alft22Choice: searchParams.get('alft22Choice') || '',
      kaiserAuthAlreadyReceived: searchParams.get('kaiserAuthAlreadyReceived') || '',
      kaiserReferralSubmittedAtIso: searchParams.get('kaiserReferralSubmittedAtIso') || '',
      taskId: searchParams.get('taskId') || '',
      memberClientId: searchParams.get('memberClientId') || '',
      referralContext: searchParams.get('referralContext') || '',
      returnTo: searchParams.get('returnTo') || '',
    }),
    [searchParams]
  );

  const applicationReturnHref = useMemo(
    () =>
      kaiserReferralMemberApplicationHref({
        applicationId: formPrefill.applicationId,
        userId: formPrefill.userId,
        returnTo: formPrefill.returnTo,
      }),
    [formPrefill.applicationId, formPrefill.returnTo, formPrefill.userId]
  );

  const backHref = useMemo(() => {
    if (applicationReturnHref) return applicationReturnHref;
    if (formPrefill.returnTo) {
      return formPrefill.returnTo;
    }
    if (formPrefill.applicationId) {
      return `/pathway?applicationId=${encodeURIComponent(formPrefill.applicationId)}`;
    }
    return '/admin/kaiser-referral-generator';
  }, [applicationReturnHref, formPrefill.applicationId, formPrefill.returnTo]);

  const backLabel = useMemo(() => {
    if (applicationReturnHref) return 'Back to Application';
    const target = String(formPrefill.returnTo || '').toLowerCase();
    if (target.includes('/admin/kaiser-referral-generator')) return 'Back to Standalone Generator';
    if (target.includes('/admin/daily-tasks')) return 'Back to Daily Task Tracker';
    if (target.includes('/admin/applications')) return 'Back to Application';
    if (formPrefill.applicationId) return 'Back to Application Pathway';
    return 'Back to Standalone Generator';
  }, [applicationReturnHref, formPrefill.applicationId, formPrefill.returnTo]);

  const printableProps = useMemo(() => {
    return {
      applicationId: formPrefill.applicationId,
      userId: formPrefill.userId,
      memberName: formPrefill.memberName,
      memberDob: formPrefill.memberDob,
      memberPhone: formPrefill.memberPhone,
      memberEmail: formPrefill.memberEmail,
      memberAddress: formPrefill.memberAddress,
      memberMrn: formPrefill.memberMrn,
      memberMediCal: formPrefill.memberMediCal,
      caregiverName: formPrefill.caregiverName,
      caregiverContact: formPrefill.caregiverContact,
      referralDate: formPrefill.referralDate,
      referrerName: formPrefill.referrerName,
      referrerOrganization: formPrefill.referrerOrganization,
      referrerNpi: formPrefill.referrerNpi,
      referrerAddress: formPrefill.referrerAddress,
      referrerEmail: formPrefill.referrerEmail,
      referrerPhone: formPrefill.referrerPhone,
      referrerRelationship: formPrefill.referrerRelationship,
      currentLocationName: formPrefill.currentLocationName,
      currentLocationAddress: formPrefill.currentLocationAddress,
      alft22CurrentCost: formPrefill.alft22CurrentCost,
      alftTransitionsComments: formPrefill.alftTransitionsComments,
      healthPlan: formPrefill.healthPlan,
      memberCounty: formPrefill.memberCounty,
      taskId: formPrefill.taskId,
      memberClientId: formPrefill.memberClientId,
      referralContext: formPrefill.referralContext,
      returnTo: formPrefill.returnTo,
    };
  }, [formPrefill]);
  const [caregiverOverrides, setCaregiverOverrides] = useState<{ caregiverName: string; caregiverContact: string }>(
    () => ({
      caregiverName: formPrefill.caregiverName,
      caregiverContact: formPrefill.caregiverContact,
    })
  );
  const bestContactCaregiver = useMemo(() => caregiverFromBestContact(formPrefill), [formPrefill]);
  const hasBestContact = Boolean(bestContactCaregiver.caregiverName);
  const [caregiverBestContactConfirmed, setCaregiverBestContactConfirmed] = useState(
    () => searchParams.get('caregiverBestContactConfirmed') === '1'
  );
  const handleCaregiverBestContactConfirmed = (confirmed: boolean) => {
    setCaregiverBestContactConfirmed(confirmed);
    if (confirmed) {
      setCaregiverOverrides(bestContactCaregiver);
    } else {
      const prefillIsBestContact =
        lineText(formPrefill.caregiverName) === bestContactCaregiver.caregiverName &&
        lineText(formPrefill.caregiverContact) === bestContactCaregiver.caregiverContact;
      setCaregiverOverrides((prev) =>
        lineText(prev.caregiverName) === bestContactCaregiver.caregiverName &&
        lineText(prev.caregiverContact) === bestContactCaregiver.caregiverContact
          ? prefillIsBestContact
            ? { caregiverName: '', caregiverContact: '' }
            : { caregiverName: formPrefill.caregiverName, caregiverContact: formPrefill.caregiverContact }
          : prev
      );
    }
  };
  const [memberOverrides, setMemberOverrides] = useState<{ memberPhone: string; memberAddress: string }>(() => ({
    memberPhone: formPrefill.memberPhone,
    memberAddress: formPrefill.memberAddress,
  }));
  const [formFieldOverrides, setFormFieldOverrides] = useState<{
    memberName: string;
    memberDob: string;
    memberMrn: string;
    referralDate: string;
    referrerName: string;
    referrerOrganization: string;
    referrerNpi: string;
    referrerAddress: string;
    referrerEmail: string;
    referrerPhone: string;
    referrerRelationship: string;
    currentLocationName: string;
    currentLocationAddress: string;
    alft22CurrentCost: string;
    alftTransitionsComments: string;
    ecmProviderName: string;
    ecmProviderContact: string;
    respite11Choice: string;
    respiteComments: string;
    respite11Subsets: string;
    section1Usage: string;
  }>(() => ({
    memberName: formPrefill.memberName,
    memberDob: formPrefill.memberDob,
    memberMrn: formPrefill.memberMrn || formPrefill.memberMediCal,
    referralDate: formPrefill.referralDate,
    referrerName: formPrefill.referrerName,
    referrerOrganization: formPrefill.referrerOrganization,
    referrerNpi: formPrefill.referrerNpi,
    referrerAddress: formPrefill.referrerAddress,
    referrerEmail: formPrefill.referrerEmail,
    referrerPhone: formPrefill.referrerPhone,
    referrerRelationship: formPrefill.referrerRelationship,
    currentLocationName: formPrefill.currentLocationName,
    currentLocationAddress: formPrefill.currentLocationAddress,
    alft22CurrentCost: '',
    alftTransitionsComments: formPrefill.alftTransitionsComments,
    ecmProviderName: '',
    ecmProviderContact: '',
    respite11Choice: '',
    respiteComments: '',
    respite11Subsets: '',
    section1Usage: '',
  }));

  // Keep referral MRN aligned with the application/CS Summary launcher value.
  React.useEffect(() => {
    const nextMrn = String(formPrefill.memberMrn || formPrefill.memberMediCal || '').trim();
    if (!nextMrn) return;
    setFormFieldOverrides((prev) =>
      String(prev.memberMrn || '').trim() === nextMrn ? prev : { ...prev, memberMrn: nextMrn }
    );
  }, [formPrefill.memberMrn, formPrefill.memberMediCal]);
  const [alft21Choice, setAlft21Choice] = useState<'A' | 'B'>('A');
  // Option B (Ongoing ALF / H2022 reauth) is intentionally disabled for now — always use A.
  React.useEffect(() => {
    if (alft21Choice !== 'A') setAlft21Choice('A');
  }, [alft21Choice]);
  const [alft22Choice, setAlft22Choice] = useState<'A' | 'B' | 'C' | ''>(
    formPrefill.alft22Choice === 'A' || formPrefill.alft22Choice === 'B' || formPrefill.alft22Choice === 'C'
      ? (formPrefill.alft22Choice as 'A' | 'B' | 'C')
      : ''
  );
  const [livingLocationConfirmed, setLivingLocationConfirmed] = useState(false);
  const [livingLocationAddressConfirmed, setLivingLocationAddressConfirmed] = useState(false);
  const [section1AlfUsage, setSection1AlfUsage] = useState<'yes' | 'no' | ''>(() => {
    const raw = String(searchParams.get('section1AlfUsage') || '').trim().toLowerCase();
    if (raw === 'yes' || raw === 'no') return raw;
    return '';
  });

  React.useEffect(() => {
    setLivingLocationConfirmed(false);
    setLivingLocationAddressConfirmed(false);
  }, [alft22Choice]);

  React.useEffect(() => {
    if (alft22Choice === 'C' && !String(formFieldOverrides.currentLocationName || '').trim()) {
      setLivingLocationConfirmed(false);
    }
  }, [alft22Choice, formFieldOverrides.currentLocationName]);

  React.useEffect(() => {
    setLivingLocationAddressConfirmed(false);
  }, [formFieldOverrides.currentLocationAddress]);

  // Kaiser's 2.2 facility name box is for ALF / Board and Care (C) only; SNF (A) needs no name.
  const requiresFacilityLocationName = alft22Choice === 'C';
  const facilityLocationName = String(formFieldOverrides.currentLocationName || '').trim();
  const facilityLocationAddress = String(formFieldOverrides.currentLocationAddress || '').trim();
  const hasRequiredFacilityLocationName = !requiresFacilityLocationName || Boolean(facilityLocationName);
  const hasRequiredFacilityLocationAddress =
    !requiresFacilityLocationName || isUsableKaiserReferralAddress(facilityLocationAddress);
  const requiresLivingLocationConfirm = requiresFacilityLocationName;
  const hasLivingLocationConfirm = !requiresLivingLocationConfirm || livingLocationConfirmed;
  const hasLivingLocationAddressConfirm =
    !requiresLivingLocationConfirm || livingLocationAddressConfirmed;
  const handleFormValuesChange = useCallback(
    (value: {
      memberName: string;
      memberDob: string;
      memberMrn: string;
      referralDate: string;
      referrerName: string;
      referrerOrganization: string;
      referrerNpi: string;
      referrerAddress: string;
      referrerEmail: string;
      referrerPhone: string;
      referrerRelationship: string;
      currentLocationName: string;
      currentLocationAddress: string;
      alft22CurrentCost: string;
      alftTransitionsComments: string;
      ecmProviderName?: string;
      ecmProviderContact?: string;
      respite11Choice?: string;
      respiteComments?: string;
      respite11Subsets?: string;
      section1Usage?: string;
      alft22Choice?: 'A' | 'B' | 'C' | '';
    }) => {
      const nextAlft22Choice = value.alft22Choice;
      if (nextAlft22Choice === 'A' || nextAlft22Choice === 'B' || nextAlft22Choice === 'C') {
        setAlft22Choice((prev) => (prev === nextAlft22Choice ? prev : nextAlft22Choice));
      }
      setFormFieldOverrides((prev) => {
        const next = {
          ...prev,
          memberName: value.memberName,
          memberDob: value.memberDob,
          memberMrn: value.memberMrn,
          referralDate: value.referralDate,
          referrerName: value.referrerName,
          referrerOrganization: value.referrerOrganization,
          referrerNpi: value.referrerNpi,
          referrerAddress: value.referrerAddress,
          referrerEmail: value.referrerEmail,
          referrerPhone: value.referrerPhone,
          referrerRelationship: value.referrerRelationship,
          currentLocationName: value.currentLocationName,
          currentLocationAddress: value.currentLocationAddress,
          alft22CurrentCost: value.alft22CurrentCost,
          alftTransitionsComments: value.alftTransitionsComments,
          ecmProviderName: String(value.ecmProviderName || ''),
          ecmProviderContact: String(value.ecmProviderContact || ''),
          respite11Choice: String(value.respite11Choice || ''),
          respiteComments: String(value.respiteComments || ''),
          respite11Subsets: String(value.respite11Subsets || ''),
          section1Usage: String(value.section1Usage || ''),
        };
        const keys = Object.keys(next) as Array<keyof typeof next>;
        const changed = keys.some((key) => String(prev[key] || '') !== String(next[key] || ''));
        return changed ? next : prev;
      });
    },
    []
  );

  const printablePropsWithOverrides = useMemo(
    () => ({
      ...printableProps,
      memberName: formFieldOverrides.memberName,
      memberDob: formFieldOverrides.memberDob,
      memberPhone: memberOverrides.memberPhone,
      memberAddress: memberOverrides.memberAddress,
      memberMrn: formFieldOverrides.memberMrn,
      caregiverName: caregiverOverrides.caregiverName,
      caregiverContact: caregiverOverrides.caregiverContact,
      referralDate: formFieldOverrides.referralDate,
      referrerName: DEFAULT_REFERRER_NAME,
      referrerOrganization: formFieldOverrides.referrerOrganization,
      referrerNpi: formFieldOverrides.referrerNpi,
      referrerAddress: formFieldOverrides.referrerAddress,
      referrerEmail: DEFAULT_REFERRER_EMAIL,
      referrerPhone: formFieldOverrides.referrerPhone,
      referrerRelationship: formFieldOverrides.referrerRelationship,
      currentLocationName: formFieldOverrides.currentLocationName,
      currentLocationAddress: formFieldOverrides.currentLocationAddress,
      alft22CurrentCost: formFieldOverrides.alft22CurrentCost,
      alftTransitionsComments: formFieldOverrides.alftTransitionsComments,
      ecmProviderName: formFieldOverrides.ecmProviderName,
      ecmProviderContact: formFieldOverrides.ecmProviderContact,
      respite11Choice: formFieldOverrides.respite11Choice,
      respiteComments: formFieldOverrides.respiteComments,
      respite11Subsets: formFieldOverrides.respite11Subsets,
      section1Usage: formFieldOverrides.section1Usage,
    }),
    [printableProps, memberOverrides, caregiverOverrides, formFieldOverrides]
  );

  const kaiserRegion = useMemo(
    () => getKaiserRegionFromCounty(printablePropsWithOverrides.memberCounty),
    [printablePropsWithOverrides.memberCounty]
  );
  const kaiserIntakeEmail = kaiserRegion === 'Kaiser North' ? KAISER_NORTH_INTAKE_EMAIL : KAISER_SOUTH_INTAKE_EMAIL;

  const hasRequiredLocation = Boolean(alft22Choice);
  const hasRequiredSection1Usage = section1AlfUsage === 'yes' || section1AlfUsage === 'no';
  const hasRequiredCurrentCost = Boolean(String(formFieldOverrides.alft22CurrentCost || '').trim());
  const hasRequiredMemberPhone = Boolean(String(printableProps.memberPhone || '').trim());
  const hasRequiredMemberAddress = Boolean(String(printableProps.memberAddress || '').trim());
  const hasRequiredCaregiverConfirm = !hasBestContact || caregiverBestContactConfirmed;
  const hasRequiredSelectionsForPdf =
    hasRequiredCaregiverConfirm &&
    hasRequiredLocation &&
    hasRequiredFacilityLocationName &&
    hasRequiredFacilityLocationAddress &&
    hasLivingLocationConfirm &&
    hasLivingLocationAddressConfirm &&
    hasRequiredSection1Usage &&
    hasRequiredCurrentCost;
  const pdfPreviewMissingRequirements = useMemo(() => {
    const missing: string[] = [];
    if (!hasRequiredCaregiverConfirm) {
      missing.push('Step 1 — confirm whether the Caspio Best Contact is the Caregiver/Support Person');
    }
    if (!hasRequiredLocation) {
      missing.push('Section 2.2 — select where the member is currently living (A / B / C)');
    }
    if (requiresFacilityLocationName && !hasRequiredFacilityLocationName) {
      missing.push('Section 2.2 — enter Assisted Living / Board and Care facility name');
    }
    if (requiresFacilityLocationName && !hasRequiredFacilityLocationAddress) {
      missing.push('Section 2.2 — enter the Assisted Living / Board and Care address from the current location');
    }
    if (requiresLivingLocationConfirm && !livingLocationConfirmed) {
      missing.push('Section 2.2 — confirm the Assisted Living / Board and Care name');
    }
    if (requiresLivingLocationConfirm && !livingLocationAddressConfirmed) {
      missing.push('Section 2.2 — confirm the Assisted Living / Board and Care address');
    }
    if (!hasRequiredSection1Usage) {
      missing.push('Section 1 — select Yes/No for Assisted Living Facility Transitions (current service usage)');
    }
    if (!hasRequiredCurrentCost) {
      missing.push('Section 2.2 — enter current cost and how it is being covered');
    }
    return missing;
  }, [
    hasRequiredCaregiverConfirm,
    hasRequiredCurrentCost,
    hasRequiredFacilityLocationAddress,
    hasRequiredFacilityLocationName,
    hasRequiredLocation,
    hasRequiredSection1Usage,
    livingLocationAddressConfirmed,
    livingLocationConfirmed,
    requiresFacilityLocationName,
    requiresLivingLocationConfirm,
  ]);
  const requiresKaiserReferralSendFlow = !['1', 'true', 'yes'].includes(
    String(formPrefill.kaiserAuthAlreadyReceived || '').trim().toLowerCase()
  );

  const buildTemplateUrl = useCallback(
    (download = false) => {
      const params = new URLSearchParams();
      if (download) params.set('download', '1');
      for (const [key, value] of Object.entries(printablePropsWithOverrides)) {
        const text = String(value || '').trim();
        if (!text) continue;
        params.set(key, text);
      }
      params.set('currentLocationName', String(printablePropsWithOverrides.currentLocationName || '').trim());
      params.set('currentLocationAddress', String(printablePropsWithOverrides.currentLocationAddress || '').trim());
      params.set('alft22CurrentCost', String(printablePropsWithOverrides.alft22CurrentCost || '').trim());
      params.set('alftTransitionsComments', String(printablePropsWithOverrides.alftTransitionsComments || '').trim());
      params.set('ecmProviderName', String((printablePropsWithOverrides as any).ecmProviderName || '').trim());
      params.set('ecmProviderContact', String((printablePropsWithOverrides as any).ecmProviderContact || '').trim());
      params.set('respite11Choice', String((printablePropsWithOverrides as any).respite11Choice || '').trim());
      params.set('respiteComments', String((printablePropsWithOverrides as any).respiteComments || '').trim());
      params.set('respite11Subsets', String((printablePropsWithOverrides as any).respite11Subsets || '').trim());
      params.set('section1Usage', String((printablePropsWithOverrides as any).section1Usage || '').trim());
      params.set('alft21Choice', 'A');
      if (alft22Choice) {
        params.set('alft22Choice', alft22Choice);
      }
      if (section1AlfUsage) {
        params.set('section1AlfUsage', section1AlfUsage);
      }
      const query = params.toString();
      return `/api/forms/kaiser-referral/template${query ? `?${query}` : ''}`;
    },
    [alft21Choice, alft22Choice, section1AlfUsage, printablePropsWithOverrides]
  );

  const logReferralGeneration = useCallback(
    async (eventType: 'generated' | 'downloaded' | 'previewed') => {
      try {
        const idToken = user && typeof (user as any).getIdToken === 'function' ? await (user as any).getIdToken() : '';
        if (!idToken) return;
        const memberName = String(printablePropsWithOverrides.memberName || '').trim();
        const memberMrn = String(
          (printablePropsWithOverrides as any).memberMrn ||
            (printablePropsWithOverrides as any).memberMediCal ||
            ''
        ).trim();
        await fetch('/api/forms/kaiser-referral/log-generation', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            eventType,
            memberName,
            memberMrn,
            clientId2: String(
              (printablePropsWithOverrides as any).memberClientId ||
                searchParams.get('memberClientId') ||
                ''
            ).trim(),
            applicationId: String(
              (printablePropsWithOverrides as any).applicationId ||
                searchParams.get('applicationId') ||
                ''
            ).trim(),
            staffName: effectiveSubmitterName,
            staffEmail: effectiveSubmitterEmail,
            referralContext: String(searchParams.get('referralContext') || '').trim(),
            source: 'kaiser-referral-printable',
            fileName: memberName
              ? `${memberName} - Kaiser Authorization Request.pdf`
              : 'Kaiser Authorization Request.pdf',
          }),
        });
      } catch (error) {
        console.warn('[kaiser-referral] generation log failed:', error);
      }
    },
    [
      user,
      printablePropsWithOverrides,
      effectiveSubmitterName,
      effectiveSubmitterEmail,
      searchParams,
    ]
  );

  const closePdfPreview = useCallback(() => {
    setPreviewBlobUrl((prev) => {
      if (prev.startsWith('blob:')) URL.revokeObjectURL(prev);
      return '';
    });
  }, []);

  useEffect(() => {
    return () => {
      setPreviewBlobUrl((prev) => {
        if (prev.startsWith('blob:')) URL.revokeObjectURL(prev);
        return '';
      });
    };
  }, []);

  const handleViewPdf = useCallback(async () => {
    if (!hasRequiredCaregiverConfirm) {
      await appAlert('Step 1: confirm whether the Caspio Best Contact is the Caregiver/Support Person.');
      return;
    }
    if (!alft22Choice) {
      await appAlert('Section 2.2 is required: select where the member is currently living.');
      return;
    }
    if (alft22Choice === 'C' && !String(formFieldOverrides.currentLocationName || '').trim()) {
      await appAlert('Section 2.2 requires the Assisted Living / Board and Care facility name when ALF is selected.');
      return;
    }
    if (alft22Choice === 'C' && !livingLocationConfirmed) {
      await appAlert('Confirm the Assisted Living / Board and Care name in Section 2.2 before generating the PDF.');
      return;
    }
    if (alft22Choice === 'C' && !isUsableKaiserReferralAddress(formFieldOverrides.currentLocationAddress)) {
      await appAlert('Section 2.2 requires the Assisted Living / Board and Care street address from the current location.');
      return;
    }
    if (alft22Choice === 'C' && !livingLocationAddressConfirmed) {
      await appAlert('Confirm the Assisted Living / Board and Care address in Section 2.2 before generating the PDF.');
      return;
    }
    if (!section1AlfUsage) {
      await appAlert('Section 1 Current Service Usage is required: select Yes or No for Assisted Living Facility Transitions.');
      return;
    }
    if (!String(formFieldOverrides.alft22CurrentCost || '').trim()) {
      await appAlert('Current cost and how it\'s being covered is required before generating the Kaiser referral PDF.');
      return;
    }
    setIsGeneratingPdf(true);
    try {
      const { blob } = await fetchAuthedFile(buildTemplateUrl(false));
      // Force PDF MIME so the in-page viewer opens the form, not a search/download guess.
      const pdfBlob =
        blob.type === 'application/pdf' ? blob : new Blob([blob], { type: 'application/pdf' });
      const blobUrl = URL.createObjectURL(pdfBlob);
      setPreviewBlobUrl((prev) => {
        if (prev.startsWith('blob:')) URL.revokeObjectURL(prev);
        return blobUrl;
      });
      setHasReviewedPdfPreview(true);
      void logReferralGeneration('previewed');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to generate PDF.';
      await appAlert(message);
    } finally {
      setIsGeneratingPdf(false);
    }
  }, [
    hasRequiredCaregiverConfirm,
    alft22Choice,
    livingLocationConfirmed,
    livingLocationAddressConfirmed,
    section1AlfUsage,
    formFieldOverrides.alft22CurrentCost,
    formFieldOverrides.currentLocationName,
    formFieldOverrides.currentLocationAddress,
    buildTemplateUrl,
    logReferralGeneration,
  ]);

  const handleDownloadPdf = useCallback(async () => {
    if (!hasRequiredCaregiverConfirm) {
      await appAlert('Step 1: confirm whether the Caspio Best Contact is the Caregiver/Support Person.');
      return;
    }
    if (!alft22Choice) {
      await appAlert('Section 2.2 is required: select where the member is currently living.');
      return;
    }
    if (alft22Choice === 'C' && !String(formFieldOverrides.currentLocationName || '').trim()) {
      await appAlert('Section 2.2 requires the Assisted Living / Board and Care facility name when ALF is selected.');
      return;
    }
    if (alft22Choice === 'C' && !livingLocationConfirmed) {
      await appAlert('Confirm the Assisted Living / Board and Care name in Section 2.2 before generating the PDF.');
      return;
    }
    if (alft22Choice === 'C' && !isUsableKaiserReferralAddress(formFieldOverrides.currentLocationAddress)) {
      await appAlert('Section 2.2 requires the Assisted Living / Board and Care street address from the current location.');
      return;
    }
    if (alft22Choice === 'C' && !livingLocationAddressConfirmed) {
      await appAlert('Confirm the Assisted Living / Board and Care address in Section 2.2 before generating the PDF.');
      return;
    }
    if (!section1AlfUsage) {
      await appAlert('Section 1 Current Service Usage is required: select Yes or No for Assisted Living Facility Transitions.');
      return;
    }
    if (!String(formFieldOverrides.alft22CurrentCost || '').trim()) {
      await appAlert('Current cost and how it\'s being covered is required before generating the Kaiser referral PDF.');
      return;
    }
    setIsGeneratingPdf(true);
    try {
      const memberLabel = String(printablePropsWithOverrides.memberName || '').trim();
      await downloadAuthedFile(
        buildTemplateUrl(true),
        memberLabel ? `${memberLabel} - Kaiser Authorization Request.pdf` : 'Kaiser Authorization Request.pdf'
      );
      void logReferralGeneration('downloaded');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to download PDF.';
      await appAlert(message);
    } finally {
      setIsGeneratingPdf(false);
    }
  }, [
    hasRequiredCaregiverConfirm,
    alft22Choice,
    livingLocationConfirmed,
    livingLocationAddressConfirmed,
    section1AlfUsage,
    formFieldOverrides.alft22CurrentCost,
    formFieldOverrides.currentLocationName,
    formFieldOverrides.currentLocationAddress,
    buildTemplateUrl,
    logReferralGeneration,
  ]);

  return (
    <div className="mx-auto w-full max-w-5xl space-y-4">
      <div className="rounded-md border bg-white p-3 print:hidden">
        <h1 className="text-lg font-semibold text-slate-900">Kaiser Authorization Request Template</h1>
      </div>
      <div className="mb-2 flex items-center justify-end gap-2 rounded-md border bg-white p-3 print:hidden">
        <Button variant="outline" asChild>
          <Link href={backHref}>{backLabel}</Link>
        </Button>
      </div>
      <div className="rounded-md border border-slate-200 bg-slate-50 p-3 text-sm text-slate-800 print:hidden">
        <div className="font-medium">Flow Status (Before Step 1)</div>
        <div className="mt-1 text-xs text-muted-foreground">
          Detected region: {kaiserRegion || 'Kaiser South'} ({kaiserIntakeEmail})
        </div>
        {!requiresKaiserReferralSendFlow ? (
          <div className="mt-1 text-xs text-slate-700">
            Authorization already received at intake. Referral send steps (Step 3-5) are not required.
          </div>
        ) : applicationReturnHref ? (
          <div className="mt-1 text-xs text-slate-700">
            After the initial referral form is generated and sent, you will return to this member application to Push to Caspio.
          </div>
        ) : null}
        {formPrefill.kaiserReferralSubmittedAtIso ? (
          <div className="mt-1 text-xs text-amber-800">
            This referral was already submitted. Another send needs override and a reason.
          </div>
        ) : null}
        <div className="mt-1 text-xs text-emerald-700">
          Staff reminder: Section 2.2 <span className="font-semibold">Where member is currently living</span> is required before sending.
          {hasRequiredLocation ? ' (Completed)' : ' (Please complete)'}
        </div>
        <div className="mt-1 text-xs text-emerald-700">
          Staff reminder: <span className="font-semibold">Member Phone Number</span> is required before sending.
          {hasRequiredMemberPhone ? ' (Completed)' : ' (Please complete)'}
        </div>
        <div className="mt-1 text-xs text-emerald-700">
          Staff reminder: <span className="font-semibold">Member Mailing Address</span> is required before sending.
          {hasRequiredMemberAddress ? ' (Completed)' : ' (Please complete)'}
        </div>
        {!hasReviewedPdfPreview ? (
          <div className="mt-1 text-xs text-amber-700">
            PDF preview required: complete Step 2 View PDF before continuing.
          </div>
        ) : null}
        {!hasRequiredCaregiverConfirm ? (
          <div className="mt-1 text-xs font-medium text-amber-800">
            Needed to proceed: confirm Best Contact as Caregiver/Support Person.
          </div>
        ) : null}
        {!hasRequiredLocation ? (
          <div className="mt-1 text-xs font-medium text-amber-800">
            Needed to proceed: select 2.2 Current living location.
          </div>
        ) : null}
        {!hasRequiredSection1Usage ? (
          <div className="mt-1 text-xs font-medium text-amber-800">
            Needed to proceed: Section 1 current service usage — choose Yes/No for Assisted Living Facility Transitions.
          </div>
        ) : null}
        {!hasRequiredCurrentCost ? (
          <div className="mt-1 text-xs font-medium text-amber-800">
            Needed to proceed: enter current cost and how it is being covered.
          </div>
        ) : null}
        {requiresFacilityLocationName && !hasRequiredFacilityLocationName ? (
          <div className="mt-1 text-xs font-medium text-amber-800">
            Needed to proceed: Assisted Living / Board and Care name.
          </div>
        ) : null}
        {requiresFacilityLocationName && !hasRequiredFacilityLocationAddress ? (
          <div className="mt-1 text-xs font-medium text-amber-800">
            Needed to proceed: Assisted Living / Board and Care street address from the current location.
          </div>
        ) : null}
        {requiresLivingLocationConfirm && !livingLocationConfirmed ? (
          <div className="mt-1 text-xs font-medium text-amber-800">
            Needed to proceed: confirm the Assisted Living / Board and Care name.
          </div>
        ) : null}
        {requiresLivingLocationConfirm && !livingLocationAddressConfirmed ? (
          <div className="mt-1 text-xs font-medium text-amber-800">
            Needed to proceed: confirm the Assisted Living / Board and Care address.
          </div>
        ) : null}
      </div>
      <div className="rounded-md border border-slate-200 bg-white p-3 text-sm print:hidden">
        <div className="font-medium text-slate-900">Step 1: Complete required Kaiser fields</div>
        <div className="mt-1 text-xs text-slate-600">
          Required fields highlight yellow until filled, then turn green.
        </div>
        {pdfPreviewMissingRequirements.length > 0 ? (
          <div className="mt-2 text-xs text-slate-800">
            <div className="font-semibold text-amber-800">Still needed to proceed</div>
            <ul className="mt-1 list-disc space-y-0.5 pl-4 text-amber-800">
              {pdfPreviewMissingRequirements.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        ) : (
          <div className="mt-2 text-xs font-semibold text-green-700">
            Step 1 complete — you can continue to PDF review.
          </div>
        )}
        <div className="mt-2 text-xs text-slate-600">
          Required member fields in Section A: <strong>Member Phone Number</strong> and <strong>Member Mailing Address</strong>.
        </div>
        <div className="mt-2 grid grid-cols-1 gap-3 md:grid-cols-2">
          <label className="space-y-1">
            <span className="text-xs font-medium text-slate-700">2.1 Service requested</span>
            <select
              className="w-full rounded border border-slate-300 bg-white px-2 py-1"
              value="A"
              disabled
              onChange={() => setAlft21Choice('A')}
            >
              <option value="A">A - Time-Limited transition services and expenses</option>
            </select>
            <div className="rounded border border-slate-200 bg-slate-50 px-2 py-1.5 text-[11px] text-slate-600">
              <span className="line-through">B - Ongoing ALF services</span>
              <span className="mt-1 block text-slate-600">
                Warning: Option B is only for H2022 ongoing ALF / every-6-month reauthorization visits.
                Not used yet — greyed out. Default remains Time-Limited transition services and expenses (A).
              </span>
            </div>
          </label>
          <div className="space-y-2">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700">
                2.2 Current living location *
              </span>
              <select
                className={`w-full rounded border px-2 py-1.5 ${
                  hasRequiredLocation
                    ? 'border-green-500 bg-green-50'
                    : 'border-amber-400 bg-amber-50'
                }`}
                value={alft22Choice}
                onChange={(e) => {
                  const next = e.target.value;
                  if (next === 'A' || next === 'B' || next === 'C') setAlft22Choice(next);
                  else setAlft22Choice('');
                  setLivingLocationConfirmed(false);
                  if (next !== 'C') {
                    setFormFieldOverrides((prev) =>
                      prev.currentLocationName ? { ...prev, currentLocationName: '' } : prev
                    );
                  }
                }}
              >
                <option value="">Select one...</option>
                <option value="A">A - Skilled Nursing Facility (SNF)</option>
                <option value="B">B - At home or in public subsidized housing</option>
                <option value="C">C - In an Assisted Living Facility / Board and Care</option>
              </select>
            </label>
            {requiresFacilityLocationName ? (
              <div className="space-y-2">
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700">
                    Name of Assisted Living / Board and Care *
                  </span>
                  <input
                    className={`w-full rounded border px-2 py-1.5 text-sm focus:outline-none ${
                      hasRequiredFacilityLocationName
                        ? 'border-green-500 bg-green-50 focus:border-green-600'
                        : 'border-amber-400 bg-amber-50 focus:border-amber-500'
                    }`}
                    value={formFieldOverrides.currentLocationName}
                    onChange={(e) => {
                      setLivingLocationConfirmed(false);
                      setFormFieldOverrides((prev) => ({
                        ...prev,
                        currentLocationName: e.target.value,
                      }));
                    }}
                    placeholder="Prefills from Caspio Name_Where_Residing — edit if needed"
                  />
                </label>
                <label
                  className={`flex items-start gap-2 rounded border px-2 py-1.5 text-xs font-medium ${
                    livingLocationConfirmed
                      ? 'border-green-500 bg-green-50 text-green-800'
                      : 'border-amber-400 bg-amber-50 text-amber-900'
                  }`}
                >
                  <input
                    type="checkbox"
                    className="mt-0.5 h-4 w-4"
                    checked={livingLocationConfirmed}
                    disabled={!hasRequiredFacilityLocationName}
                    onChange={(e) => setLivingLocationConfirmed(e.target.checked)}
                  />
                  <span>
                    I confirm this is the member&apos;s current living location (Assisted Living / Board and Care)
                    {facilityLocationName ? `: ${facilityLocationName}` : ''}
                    .
                  </span>
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700">
                    Address of Assisted Living / Board and Care *
                  </span>
                  <input
                    className={`w-full rounded border px-2 py-1.5 text-sm focus:outline-none ${
                      hasRequiredFacilityLocationAddress
                        ? 'border-green-500 bg-green-50 focus:border-green-600'
                        : 'border-amber-400 bg-amber-50 focus:border-amber-500'
                    }`}
                    value={formFieldOverrides.currentLocationAddress}
                    onChange={(e) => {
                      setLivingLocationAddressConfirmed(false);
                      setFormFieldOverrides((prev) => ({
                        ...prev,
                        currentLocationAddress: e.target.value,
                      }));
                    }}
                    placeholder="Prefills from the current location street, city, state, and ZIP — edit if needed"
                  />
                </label>
                <label
                  className={`flex items-start gap-2 rounded border px-2 py-1.5 text-xs font-medium ${
                    livingLocationAddressConfirmed
                      ? 'border-green-500 bg-green-50 text-green-800'
                      : 'border-amber-400 bg-amber-50 text-amber-900'
                  }`}
                >
                  <input
                    type="checkbox"
                    className="mt-0.5 h-4 w-4"
                    checked={livingLocationAddressConfirmed}
                    disabled={!hasRequiredFacilityLocationAddress}
                    onChange={(e) => setLivingLocationAddressConfirmed(e.target.checked)}
                  />
                  <span>
                    I confirm this is the member&apos;s current Assisted Living / Board and Care address
                    {facilityLocationAddress ? `: ${facilityLocationAddress}` : ''}
                    .
                  </span>
                </label>
              </div>
            ) : null}
          </div>
          <div className="space-y-3">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700">
                1) Current service usage: Assisted Living Facility Transitions *
              </span>
              <select
                className={`w-full rounded border px-2 py-1.5 ${
                  hasRequiredSection1Usage
                    ? 'border-green-500 bg-green-50'
                    : 'border-amber-400 bg-amber-50'
                }`}
                value={section1AlfUsage}
                onChange={(e) => {
                  const next = e.target.value;
                  if (next === 'yes' || next === 'no') setSection1AlfUsage(next);
                  else setSection1AlfUsage('');
                }}
              >
                <option value="">Select one...</option>
                <option value="no">No (initial referral)</option>
                <option value="yes">Yes (reauthorization)</option>
              </select>
            </label>
            <div className="space-y-2">
              <div className="text-xs font-medium text-slate-700">
                Confirm Caregiver/Support Person (Email / Phone / Relationship)
                {hasBestContact ? ' *' : ''}
              </div>
              {hasBestContact ? (
                <>
                  <div className="grid grid-cols-1 gap-y-0.5 text-xs text-slate-700">
                    <div>
                      <span className="text-slate-500">Name:</span> {bestContactCaregiver.caregiverName}
                    </div>
                    <div>
                      <span className="text-slate-500">Phone:</span>{' '}
                      {lineText(formPrefill.bestContactPhone) || 'Not on file'}
                    </div>
                    <div>
                      <span className="text-slate-500">Email:</span>{' '}
                      {lineText(formPrefill.bestContactEmail) || 'Not on file'}
                    </div>
                    <div>
                      <span className="text-slate-500">Relationship:</span>{' '}
                      {lineText(formPrefill.bestContactRelationship) || 'Not on file'}
                    </div>
                  </div>
                  <label
                    className={`flex cursor-pointer items-start gap-3 rounded border px-2 py-1.5 text-xs font-medium ${
                      caregiverBestContactConfirmed
                        ? 'border-green-500 bg-green-50 text-green-800'
                        : 'border-amber-400 bg-amber-50 text-amber-900'
                    }`}
                  >
                    <input
                      type="checkbox"
                      className="mt-0.5 h-4 w-4"
                      checked={caregiverBestContactConfirmed}
                      onChange={(e) => handleCaregiverBestContactConfirmed(e.target.checked)}
                    />
                    <span>
                      {caregiverBestContactConfirmed
                        ? 'Best Contact confirmed as Caregiver/Support Person.'
                        : 'Confirm Best Contact (from Caspio) as Caregiver/Support Person (required to proceed).'}
                    </span>
                  </label>
                </>
              ) : (
                <div className="text-xs text-slate-600">No Best Contact on file in Caspio.</div>
              )}
            </div>
          </div>
          <label className="space-y-1 md:col-span-2">
            <span className="text-xs font-medium text-slate-700">
              Current cost and how it&apos;s being covered? *
            </span>
            <textarea
              className={`min-h-[64px] w-full rounded border px-2 py-1.5 text-sm ${
                hasRequiredCurrentCost
                  ? 'border-green-500 bg-green-50'
                  : 'border-amber-400 bg-amber-50'
              }`}
              value={formFieldOverrides.alft22CurrentCost}
              onChange={(e) =>
                setFormFieldOverrides((prev) => ({
                  ...prev,
                  alft22CurrentCost: e.target.value,
                }))
              }
              placeholder="Staff enter current cost and how it is paid"
            />
            <span className="text-[11px] text-slate-600">
              Required. Staff must type current cost and how it is paid — this is not filled from Caspio or other member fields.
            </span>
          </label>
        </div>
        <div className="mt-2 text-xs text-slate-600">
          Always enforced: External referral by = <strong>Other, please specify</strong>, and attestation = <strong>checked</strong>.
        </div>
      </div>
      <PrintableKaiserReferralForm
        {...printablePropsWithOverrides}
        onFormValuesChange={handleFormValuesChange}
        onMemberContactAddressChange={setMemberOverrides}
        onCaregiverChange={setCaregiverOverrides}
        caregiverReadOnly
        buildTemplatePdfUrl={buildTemplateUrl}
        loggedInUserName={effectiveSubmitterName}
        loggedInUserEmail={effectiveSubmitterEmail}
        showPrintButton={false}
        hasReviewedPdfPreview={hasReviewedPdfPreview}
        onOpenPdfPreview={handleViewPdf}
        onDownloadPdfPreview={handleDownloadPdf}
        isGeneratingPdfPreview={isGeneratingPdf}
        isPdfPreviewStepEnabled={hasRequiredSelectionsForPdf}
        pdfPreviewMissingRequirements={pdfPreviewMissingRequirements}
        requiresKaiserReferralSendFlow={requiresKaiserReferralSendFlow}
        initialStep5AcknowledgedAtIso={formPrefill.kaiserReferralSubmittedAtIso}
        requiredAlft22Choice={alft22Choice}
        requiredSection1AlfUsage={section1AlfUsage}
      />
      {previewBlobUrl ? (
        <div className="fixed inset-0 z-[280] flex flex-col bg-black/70 p-3 print:hidden sm:p-6">
          <div className="mx-auto flex h-full w-full max-w-6xl flex-col overflow-hidden rounded-lg border bg-background shadow-2xl">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold">Kaiser Authorization Request</div>
                <div className="text-xs text-muted-foreground">PDF preview</div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isGeneratingPdf}
                  onClick={() => void handleDownloadPdf()}
                >
                  Download
                </Button>
                <Button type="button" variant="secondary" size="sm" onClick={closePdfPreview}>
                  Close
                </Button>
              </div>
            </div>
            <iframe
              title="Kaiser Authorization Request PDF preview"
              src={previewBlobUrl}
              className="h-full w-full flex-1 bg-slate-100"
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function KaiserReferralPrintablePage() {
  return (
    <div className="min-h-screen bg-gray-50 print:bg-white">
      <main className="container mx-auto py-8 px-4 print:p-0">
        <Suspense fallback={<div className="flex h-64 items-center justify-center">Loading...</div>}>
          <KaiserReferralPrintableContent />
        </Suspense>
      </main>
    </div>
  );
}

