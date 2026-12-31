
'use client';

import React, { useState, Suspense, useEffect, useMemo } from 'react';
import Link from 'next/link';
import { useSearchParams, useRouter } from 'next/navigation';
import { ArrowLeft, Loader2, FileCheck2, AlertCircle, Lock, ShieldCheck, FileText, HeartHandshake } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Header } from '@/components/Header';
import { useUser, useFirestore, useDoc, useMemoFirebase } from '@/firebase';
import { useAdmin } from '@/hooks/use-admin';
import { useRecordMemberPortalVisit } from '@/hooks/use-record-member-portal-visit';
import { doc, setDoc, Timestamp } from 'firebase/firestore';
import type { Application, FormStatus } from '@/lib/definitions';
import { mergeApplicationForms } from '@/lib/merge-application-forms';
import { isRequirementCardReviewed } from '@/lib/reviewed-card-lock';
import { useToast } from '@/hooks/use-toast';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { WaiversCompletionNotice } from '@/components/forms/WaiversCompletionNotice';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';

function toDollarAmount(value: string): string {
  const sanitized = String(value || '').replace(/[^0-9.]/g, '');
  if (!sanitized) return '';
  const parsed = Number.parseFloat(sanitized);
  if (!Number.isFinite(parsed)) return '';
  return parsed.toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function toDisplayDate(value: unknown): string {
  try {
    if (!value) return new Date().toLocaleDateString();
    if (value instanceof Date) return value.toLocaleDateString();
    if (typeof (value as any)?.toDate === 'function') {
      return (value as any).toDate().toLocaleDateString();
    }
    if (typeof (value as any)?.seconds === 'number') {
      return new Date((value as any).seconds * 1000).toLocaleDateString();
    }
    const parsed = new Date(String(value));
    if (!Number.isNaN(parsed.getTime())) return parsed.toLocaleDateString();
  } catch {
    // Fall through to default.
  }
  return new Date().toLocaleDateString();
}

function Section({ title, icon: Icon, children }: { title: string, icon: React.ElementType, children: React.ReactNode }) {
  return (
    <div className="space-y-4 pt-6 border-t first:pt-0 first:border-t-0">
        <div className="flex items-center gap-3">
            <Icon className="h-6 w-6 text-primary" />
            <h3 className="text-xl font-bold">{title}</h3>
        </div>
        <div className="prose prose-sm max-w-none text-gray-700 space-y-3">
            {children}
        </div>
    </div>
  );
}

function WaiversFormComponent() {
    const [isLoading, setIsLoading] = useState(false);
    const { toast } = useToast();
    const router = useRouter();
    const searchParams = useSearchParams() ?? new URLSearchParams();
    const applicationId = searchParams.get('applicationId');
    const { user, isUserLoading } = useUser();
    const { isAdmin, isSuperAdmin, isLoading: isAdminLoading } = useAdmin();
    const firestore = useFirestore();

    const [signerType, setSignerType] = useState<'member' | 'representative' | null>(null);
    const [signerName, setSignerName] = useState('');
    const [signerRelationship, setSignerRelationship] = useState('');
    const [signatureDate, setSignatureDate] = useState('');
    const [monthlyIncome, setMonthlyIncome] = useState('');
    const [incomeSource, setIncomeSource] = useState<Array<'SSI' | 'SSA' | 'SSD' | 'OTHER'>>([]);

    const [ackHipaa, setAckHipaa] = useState(false);
    const [ackLiability, setAckLiability] = useState(false);
    const [ackFoc, setAckFoc] = useState(false);
    const [ackRoomAndBoard, setAckRoomAndBoard] = useState(false);
    const [focChoice, setFocChoice] = useState<'accept' | 'decline' | ''>('');

    const isAdminCreatedApp = String(applicationId || '').startsWith('admin_app_');
    const canUseAdminCollection = Boolean(isAdminCreatedApp && (isAdmin || isSuperAdmin));
    useRecordMemberPortalVisit(
      applicationId,
      Boolean(applicationId && user && !isUserLoading && !isAdminLoading && !isAdmin && !isSuperAdmin)
    );

    const applicationDocRef = useMemoFirebase(() => {
        if (!firestore || !applicationId) {
            return null;
        }
        // Staff on admin-created apps read/write the admin collection directly.
        if (canUseAdminCollection) {
            return doc(firestore, 'applications', applicationId);
        }
        if (isUserLoading || isAdminLoading || !user?.uid) {
            return null;
        }
        // Invited family members with admin_app_* IDs use their portal copy.
        return doc(firestore, `users/${user.uid}/applications`, applicationId);
    }, [user, firestore, applicationId, isUserLoading, isAdminLoading, canUseAdminCollection]);

    const siblingApplicationDocRef = useMemoFirebase(() => {
        if (!firestore || !applicationId || !user?.uid) return null;
        if (canUseAdminCollection) {
            return doc(firestore, `users/${user.uid}/applications`, applicationId);
        }
        if (isAdminCreatedApp && (isAdmin || isSuperAdmin)) {
            return doc(firestore, 'applications', applicationId);
        }
        return null;
    }, [firestore, applicationId, user?.uid, canUseAdminCollection, isAdminCreatedApp, isAdmin, isSuperAdmin]);
    const { data: primaryApplication, isLoading: isLoadingApplication } = useDoc<Application>(applicationDocRef);
    const { data: siblingApplication } = useDoc<Application>(siblingApplicationDocRef);
    const application = useMemo(() => {
      const base = (primaryApplication || siblingApplication) as Application | undefined;
      if (!base) return undefined;
      const forms = mergeApplicationForms((primaryApplication as any)?.forms, (siblingApplication as any)?.forms);
      return { ...(base as any), forms } as Application;
    }, [primaryApplication, siblingApplication]);
    const waiversReviewed = isRequirementCardReviewed(application, 'Waivers & Authorizations');
    const isReadOnly =
      application?.status === 'Completed & Submitted' ||
      application?.status === 'Approved' ||
      waiversReviewed;
    const memberNameDisplay = [
      String(
        (application as any)?.memberFirstName ||
          (application as any)?.member_first_name ||
          (application as any)?.Senior_First ||
          ''
      ).trim(),
      String(
        (application as any)?.memberLastName ||
          (application as any)?.member_last_name ||
          (application as any)?.Senior_Last ||
          ''
      ).trim(),
    ]
      .filter(Boolean)
      .join(' ')
      .trim();
    const memberMrnDisplay = String(
      (application as any)?.memberMrn ||
        (application as any)?.Member_MRN ||
        (application as any)?.medicalRecordNumber ||
        (application as any)?.mrn ||
        ''
    ).trim();
    const waiversPrintableHref = (() => {
      const params = new URLSearchParams();
      if (applicationId) params.set('applicationId', String(applicationId || '').trim());
      if (memberNameDisplay) params.set('memberName', memberNameDisplay);
      if (memberMrnDisplay) params.set('memberMrn', memberMrnDisplay);
      return `/forms/waivers/printable?${params.toString()}`;
    })();

    useEffect(() => {
        if (application) {
            const form = application.forms?.find(f => f.name === 'Waivers & Authorizations');
            const isRejectedForRedo = (() => {
              if (!form) return false;
              const status = String((form as any)?.status || '').trim().toLowerCase();
              if (status === 'pending' || status === 'requires revision' || status === 'rejected') return true;
              return Boolean(
                String((form as any)?.revisionRequestedAt || '').trim() ||
                  String((form as any)?.revisionRequestedReason || '').trim()
              );
            })();

            if (form?.status === 'Completed' && !isRejectedForRedo) {
                setSignerType(form.signerType || null);
                setSignerName(form.signerName || '');
                setSignerRelationship(form.signerRelationship || '');
                setFocChoice(form.choice || '');
                setAckHipaa(form.ackHipaa || false);
                setAckLiability(form.ackLiability || false);
                setAckFoc(form.ackFoc || false);
                setAckRoomAndBoard(
                  Boolean(
                    (form as any).ackRoomAndBoard ??
                    (application as any)?.ackRoomAndBoard ??
                    (form as any).ackSocDetermination ??
                    (application as any)?.ackSocDetermination
                  )
                );
                setMonthlyIncome(toDollarAmount(String((form as any)?.monthlyIncome ?? (application as any)?.monthlyIncome ?? '')));
                const rawIncomeSource = (form as any)?.incomeSource ?? (application as any)?.incomeSource;
                const normalizedIncomeSources = Array.isArray(rawIncomeSource)
                  ? rawIncomeSource
                      .map((v: unknown) => String(v ?? '').trim().toUpperCase())
                      .map((v: string) => (v === 'N/A' ? 'OTHER' : v))
                      .filter((v: string): v is 'SSI' | 'SSA' | 'SSD' | 'OTHER' => v === 'SSI' || v === 'SSA' || v === 'SSD' || v === 'OTHER')
                  : (() => {
                      const single = String(rawIncomeSource ?? '').trim().toUpperCase() === 'N/A'
                        ? 'OTHER'
                        : String(rawIncomeSource ?? '').trim().toUpperCase();
                      return single === 'SSI' || single === 'SSA' || single === 'SSD' || single === 'OTHER'
                        ? [single as 'SSI' | 'SSA' | 'SSD' | 'OTHER']
                        : [];
                    })();
                setIncomeSource(normalizedIncomeSources);
                setSignatureDate(toDisplayDate((form as any).dateCompleted));
            } else {
                 setSignerType(null);
                 setSignerName('');
                 setSignerRelationship('');
                 setFocChoice('');
                 setAckHipaa(false);
                 setAckLiability(false);
                 setAckFoc(false);
                 setAckRoomAndBoard(false);
                 setSignatureDate(new Date().toLocaleDateString());
                 setMonthlyIncome('');
                 setIncomeSource([]);
            }
        } else {
            setSignatureDate(new Date().toLocaleDateString());
            setMonthlyIncome('');
            setIncomeSource([]);
        }
    }, [application]);

    const isFormComplete = () => {
        if (!signerType || !signerName.trim() || !signerRelationship.trim() || !focChoice || !ackHipaa || !ackLiability || !ackFoc || !ackRoomAndBoard) return false;
        if (!monthlyIncome.trim()) return false;
        if (incomeSource.length === 0) return false;
        if (!toDollarAmount(monthlyIncome)) return false;
        return true;
    };

    const handleSubmit = async () => {
        if (isReadOnly) return;
        if (!isFormComplete()) {
            toast({
                variant: 'destructive',
                title: 'Incomplete Form',
                description: 'Please complete all required fields, including Member monthly income, acknowledgments, choices, and signature fields to continue.',
            });
            return;
        }

        if (!applicationId || !applicationDocRef) {
            toast({ variant: 'destructive', title: 'Error', description: 'Application ID is missing.' });
            return;
        }

        const formattedMonthlyIncome = toDollarAmount(monthlyIncome);
        if (!formattedMonthlyIncome) {
            toast({
                variant: 'destructive',
                title: 'Invalid Monthly Income',
                description: 'Please enter monthly income in a valid dollar amount format.',
            });
            return;
        }

        setMonthlyIncome(formattedMonthlyIncome);
        setIsLoading(true);

        const existingForms = application?.forms || [];
        const formIndex = existingForms.findIndex(form => form.name === 'Waivers & Authorizations');
        
        const newFormData: Partial<FormStatus> = {
            status: 'Completed',
            choice: focChoice || undefined,
            signerType,
            signerName,
            signerRelationship: signerRelationship,
            ackHipaa: ackHipaa,
            ackLiability: ackLiability,
            ackFoc: ackFoc,
            ackRoomAndBoard: ackRoomAndBoard,
            ackSocDetermination: ackRoomAndBoard,
            monthlyIncome: formattedMonthlyIncome,
            incomeSource: incomeSource,
            dateCompleted: Timestamp.now(),
            // Clear prior reject flags on resubmission.
            revisionRequestedReason: null as any,
            revisionRequestedAt: null as any,
            revisionRequestedBy: null as any,
            revisionRequestedByUid: null as any,
            revisionEmailTo: null as any,
            revisionEmailSentAt: null as any,
            acknowledged: false,
            acknowledgedBy: null as any,
            acknowledgedByUid: null as any,
            acknowledgedDate: null as any,
        };

        let updatedForms: FormStatus[];

        if (formIndex > -1) {
            updatedForms = [
                ...existingForms.slice(0, formIndex),
                { ...existingForms[formIndex], ...newFormData } as FormStatus,
                ...existingForms.slice(formIndex + 1),
            ];
        } else {
            updatedForms = [
                ...existingForms,
                { name: 'Waivers & Authorizations', type: 'online-form', href: '/forms/waivers', ...newFormData } as FormStatus
            ];
        }

        try {
            await setDoc(
              applicationDocRef,
              {
                forms: updatedForms,
                ackRoomAndBoard: ackRoomAndBoard,
                ackSocDetermination: ackRoomAndBoard,
                monthlyIncome: formattedMonthlyIncome,
                incomeSource: incomeSource,
                lastUpdated: Timestamp.now(),
              },
              { merge: true }
            );

            if (isAdminCreatedApp && !canUseAdminCollection && user) {
              try {
                const idToken = await user.getIdToken();
                await fetch('/api/applications/sync-portal-upload', {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${idToken}`,
                  },
                  body: JSON.stringify({ applicationId }),
                });
              } catch (syncError) {
                console.warn('Failed to sync waivers to admin application doc:', syncError);
              }
            }

            toast({ title: 'Waivers Completed', description: 'Your authorizations have been recorded.', className: 'bg-green-100 text-green-900 border-green-200' });
            router.push(`/pathway?applicationId=${applicationId}`);
        } catch (error: any) {
            toast({ variant: 'destructive', title: 'Submission Error', description: error.message || 'Could not save your authorizations.' });
        } finally {
            setIsLoading(false);
        }
    };
    
    if (isLoadingApplication || isUserLoading || isAdminLoading) {
        return (
             <div className="flex-grow flex items-center justify-center">
                <Loader2 className="h-8 w-8 animate-spin text-primary" />
                <p className="ml-4">Loading Application Data...</p>
            </div>
        )
    }

    return (
        <>
            <Header />
            <main className="flex-grow container mx-auto px-4 py-8 sm:px-6">
                <div className="max-w-3xl mx-auto">
                     <div className="mb-6 flex flex-col gap-2 sm:flex-row">
                        <Button variant="outline" asChild>
                           <Link href={`/pathway?applicationId=${applicationId}`}>
                               <ArrowLeft className="mr-2 h-4 w-4" />
                               Back to Pathway
                           </Link>
                       </Button>
                        <Button variant="outline" asChild>
                           <Link href={waiversPrintableHref} target="_blank" rel="noopener noreferrer">
                               Download form for member or representative
                           </Link>
                       </Button>
                    </div>

                     {isReadOnly && (
                        <Alert variant="default" className="mb-6 bg-blue-50 border-blue-200 text-blue-800">
                            <Lock className="h-4 w-4 !text-blue-800" />
                            <AlertTitle>Form Locked</AlertTitle>
                            <AlertDescription>
                                {waiversReviewed
                                  ? 'This card is reviewed and locked. Staff can uncheck Reviewed or request a revision if it needs to be edited.'
                                  : 'This form is part of a submitted application and is now read-only.'}
                            </AlertDescription>
                        </Alert>
                    )}

                    <Card>
                        <CardHeader>
                            <CardTitle className="text-2xl">Waivers & Authorizations</CardTitle>
                            <CardDescription>Please review and acknowledge the following sections.</CardDescription>
                        </CardHeader>
                        <CardContent className="space-y-6">
                            <WaiversCompletionNotice />
                            <div className="space-y-2 p-4 border rounded-lg bg-muted/30">
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                     <div>
                                        <h3 className="text-sm font-medium text-muted-foreground">Member Name</h3>
                                        <p className="font-semibold">{memberNameDisplay || 'Not available'}</p>
                                    </div>
                                    <div>
                                        <h3 className="text-sm font-medium text-muted-foreground">Medical Record Number</h3>
                                        <p className="font-semibold font-mono text-sm">{memberMrnDisplay || 'Not available'}</p>
                                    </div>
                                </div>
                            </div>
                            
                            <Section title="HIPAA Authorization" icon={ShieldCheck}>
                                <p>This form, when completed and signed by you (member or POA), authorizes the use and/or disclosure of your protected health information. The information authorized for release may include information related to HIV/AIDS, mental health, and substance use, unless specified otherwise.</p>
                                <p><strong>Authorized to disclose:</strong> Any health care related agency or person providing information for the purpose of applying for the CalAIM CS for Assisted Living Transitions</p>
                                <p><strong>Authorized to receive:</strong> Connections Care Home Consultants, LLC</p>
                                
                                <p className="font-bold">Description of Information to be Disclosed</p>
                                <p>The information to be disclosed includes, but is not limited to:</p>
                                <ul className="list-disc pl-5">
                                    <li>Demographic information (Name, DOB, Social Security Number, Medi-Cal ID).</li>
                                    <li>Medical history and physical examination reports.</li>
                                    <li>Individual Service Plans (ISP) and Functional Assessments.</li>
                                    <li>Level of Care (LOC) Tier determinations.</li>
                                    <li>Physician orders and medication lists.</li>
                                </ul>

                                <p className="font-bold mt-4">Purpose of Disclosure</p>
                                <p>This information will be used specifically for:</p>
                                <ul className="list-disc pl-5">
                                    <li>Determining eligibility for CalAIM Community Supports.</li>
                                    <li>Conducting clinical assessments for tier-level placement.</li>
                                    <li>Facilitating transition and admission into a contracted RCFE/ARF.</li>
                                    <li>Coordinating billing and claims processing between the Facility, Connections, and the MCP.</li>
                                </ul>

                                <p><strong>My Rights:</strong> The member (or POA) may revoke this authorization at any time by written notice. Revocation applies prospectively and does not affect disclosures already made in reliance on this authorization before written revocation is received.</p>
                                <p><strong>Use Limitation:</strong> Information disclosed under this authorization is limited to what is reasonably necessary for program eligibility, placement coordination, transition support, and related care/billing coordination.</p>
                                <Alert variant="warning" className="mt-4">
                                    <AlertCircle className="h-4 w-4" />
                                    <AlertTitle>Acknowledgment</AlertTitle>
                                    <AlertDescription>
                                        <div className="flex items-start space-x-2 mt-2">
                                            <Checkbox id="ack-hipaa" checked={ackHipaa} onCheckedChange={(c) => setAckHipaa(!!c)} disabled={isReadOnly} />
                                            <label htmlFor="ack-hipaa" className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70">
                                                I have read and understood the HIPAA Authorization section.
                                            </label>
                                        </div>
                                    </AlertDescription>
                                </Alert>
                            </Section>

                            <Section title="Member/POA Waiver and Release of Liability" icon={FileText}>
                                <h4 className="font-bold">1. Acknowledgment of Independent Entities</h4>
                                <p>The undersigned (Member or Power of Attorney/Legal Authorized Representative) acknowledges that Connections Care Home Consultants LLC (&quot;CONNECTIONS&quot;) is a referral and administrative consultant. I understand that the Residential Care Facilities for the Elderly (RCFE) or Adult Residential Facilities (ARF) referred by CONNECTIONS are independent businesses. They are not owned, operated, managed, or supervised by CONNECTIONS.</p>

                                <h4 className="font-bold">2. Assumption of Risk</h4>
                                <p>I understand that placement in a care facility involves inherent risks, including but not limited to medical emergencies, physical injuries, falls, or complications from care. I voluntarily assume all risks associated with the Member’s residency and care at any facility selected, whether or not referred by CONNECTIONS.</p>

                                <h4 className="font-bold">3. Release and Waiver of Liability</h4>
                                <p>To the maximum extent permitted by law, I, on behalf of myself, the Member, and our heirs or estate, hereby release, forever discharge, and hold harmless Connections Care Home Consultants LLC, its officers, employees, and agents from any and all liability, claims, and demands of whatever kind or nature, either in law or in equity, which arise or may hereafter arise from the Member’s placement at a facility. This includes, but is not limited to, liability for:</p>
                                <ul className="list-disc pl-5 space-y-1">
                                    <li><strong>Physical Injury or Death:</strong> Any injury caused by the negligence, acts, or omissions of the RCFE/ARF staff.</li>
                                    <li><strong>Clinical Care:</strong> Errors in medication, treatment, or failure to provide adequate care by the facility.</li>
                                    <li><strong>Safety Issues:</strong> Abuse, neglect, falls, elopement (wandering), or equipment failure at the facility.</li>
                                    <li><strong>Infections/Illness:</strong> Exposure to viruses or diseases within the facility environment.</li>
                                </ul>

                                <h4 className="font-bold">4. Covenant Not to Sue</h4>
                                <p>I agree that I will not initiate any legal action, lawsuit, or administrative claim against CONNECTIONS for damages, injuries, or losses caused by the acts, omissions, or conditions of a third-party care facility. I acknowledge that my sole legal recourse for matters involving the quality of care or physical safety resides against the facility providing the direct care.</p>

                                <h4 className="font-bold">5. RN Assessment (ISP) Disclosure</h4>
                                <p>I understand that while a CONNECTIONS RN may perform an Individual Service Plan (ISP) for the purpose of CalAIM tier-level determination, this assessment does not constitute the &quot;management of care.&quot; The facility is solely responsible for creating its own care plan and ensuring the Member’s daily needs and safety are met.</p>

                                 <Alert variant="warning" className="mt-4">
                                    <AlertCircle className="h-4 w-4" />
                                    <AlertTitle>Acknowledgment</AlertTitle>
                                    <AlertDescription>
                                        <div className="flex items-start space-x-2 mt-2">
                                            <Checkbox id="ack-liability" checked={ackLiability} onCheckedChange={(c) => setAckLiability(!!c)} disabled={isReadOnly} />
                                            <label htmlFor="ack-liability" className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70">
                                               I have read and understood the Waiver and Release of Liability section.
                                            </label>
                                        </div>
                                    </AlertDescription>
                                </Alert>
                            </Section>

                            <Section title="Freedom of Choice Waiver" icon={HeartHandshake}>
                                <p>I (or my POA) understand I have a choice to receive services in the community. Community Support for Assisted Living Transition is available to help me. I (or my POA) can choose to accept or decline these services.</p>
                                <p>If I accept these services, I will receive assistance from Connections Care Home Consultants to move into a community-based RCFE/ARF. They will help me find a place, coordinate paperwork, and ensure I am settled in. The CS will be authorized and the &quot;assisted living&quot; portion will be paid for by my Managed Care Plan.</p>
                                <p>If I decline these services, I am choosing to remain where I am, and I will not receive the transition support services offered by this program at this time.</p>
                                <div className="p-4 border rounded-md space-y-3 mt-4 bg-background">
                                    <h3 className="font-medium text-base text-amber-700">My Choice <span className="text-destructive">*</span></h3>
                                     <RadioGroup onValueChange={(value) => setFocChoice(value as 'accept' | 'decline')} value={focChoice || undefined} disabled={isReadOnly}>
                                        <div className="flex items-center space-x-2">
                                            <RadioGroupItem value="accept" id="accept" />
                                            <Label htmlFor="accept">I choose to accept Community Supports services.</Label>
                                        </div>
                                        <div className="flex items-center space-x-2">
                                            <RadioGroupItem value="decline" id="decline" />
                                            <Label htmlFor="decline">I choose to decline Community Supports services.</Label>
                                        </div>
                                    </RadioGroup>
                                </div>
                                <Alert variant="warning" className="mt-4">
                                    <AlertCircle className="h-4 w-4" />
                                    <AlertTitle>Acknowledgment</AlertTitle>
                                    <AlertDescription>
                                        <div className="flex items-start space-x-2 mt-2">
                                            <Checkbox id="ack-foc" checked={ackFoc} onCheckedChange={(c) => setAckFoc(!!c)} disabled={isReadOnly} />
                                            <label htmlFor="ack-foc" className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70">
                                               I have read and understood the Freedom of Choice Waiver section.
                                            </label>
                                        </div>
                                    </AlertDescription>
                                </Alert>
                            </Section>

                            <Section title="Room and Board Commitment & Medi-Cal SOC Determination" icon={FileText}>
                                <p>I understand the member is responsible for paying the RCFE/ARF the room and board portion, while the Managed Care Plan pays the assisted living service portion.</p>
                                <p>I understand Room and Board payment depends on the member&apos;s monthly income.</p>
                                <p>I acknowledge that inability to pay any room and board portion may impact eligibility for this community support program.</p>
                                <p>
                                  CalAIM applicants must have a zero Medi-Cal Share of Cost (SOC) before enrollment can proceed. Monthly income helps determine if there may be a Medi-Cal Share of Cost (SOC). Generally, a monthly income of more than $1,856 (single)/$2,510 (couple) will have a Medi-Cal SOC. These current limits stay in effect until April 1, 2027.
                                </p>
                                <p>
                                  If the member&apos;s monthly income is over $1,856, the family should confirm there is no Medi-Cal SOC. For example, a Medicare Part B deduction ($209.40 in 2027) can reduce countable income and SOC.
                                </p>
                                <p>
                                  Families can go to benefitscal.com to see if there is Medi-Cal SOC.
                                </p>
                                <p>
                                  Members who receive less than $1,661.08 in 2027 may be eligible for the Non-Medical Out-of-Home Care (NMOHC) payment. The member generally pays the RCFE $1,475 and receives back $186 for personal-needs expenses.
                                </p>
                                <p>
                                  Proof of income might need to be furnished as part of this application process (for example, an annual award letter or 3 months of bank statements showing Social Security income).
                                </p>
                                <Alert className="mt-4 border-amber-300 bg-amber-50/80 text-amber-900">
                                  <AlertCircle className="h-4 w-4" />
                                  <AlertTitle>Monthly income is required to submit</AlertTitle>
                                  <AlertDescription>
                                    Please enter monthly income below so we can determine SOC and complete waiver submission.
                                  </AlertDescription>
                                </Alert>
                                <div className="space-y-2 mt-4">
                                    <Label htmlFor="monthly-income">
                                      What is the member&apos;s monthly income? <span className="text-destructive">*</span>
                                    </Label>
                                    <Input
                                      id="monthly-income"
                                      value={monthlyIncome}
                                      onChange={(e) => setMonthlyIncome(e.target.value)}
                                      onBlur={() => setMonthlyIncome((prev) => toDollarAmount(prev))}
                                      placeholder='Example: "$1,661.07"'
                                      disabled={isReadOnly}
                                      required
                                    />
                                </div>
                                <div className="space-y-2 mt-4">
                                    <Label>Where is source of member&apos;s monthly income? <span className="text-destructive">*</span></Label>
                                    <div className="space-y-2">
                                        {(['SSI', 'SSA', 'SSD', 'OTHER'] as const).map((option) => (
                                            <div key={option} className="flex items-center space-x-2">
                                                <Checkbox
                                                  id={`income-source-${option.toLowerCase().replace('/', '-')}`}
                                                  checked={incomeSource.includes(option)}
                                                  onCheckedChange={(checked) => {
                                                    setIncomeSource((prev) =>
                                                      checked
                                                        ? (prev.includes(option) ? prev : [...prev, option])
                                                        : prev.filter((item) => item !== option)
                                                    );
                                                  }}
                                                  disabled={isReadOnly}
                                                />
                                                <Label htmlFor={`income-source-${option.toLowerCase().replace('/', '-')}`}>{option === 'OTHER' ? 'Other' : option}</Label>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                                <Alert variant="warning" className="mt-4">
                                    <AlertCircle className="h-4 w-4" />
                                    <AlertTitle>Acknowledgment</AlertTitle>
                                    <AlertDescription>
                                        <div className="flex items-start space-x-2 mt-2">
                                            <Checkbox
                                              id="ack-room-board"
                                              checked={ackRoomAndBoard}
                                              onCheckedChange={(c) => setAckRoomAndBoard(!!c)}
                                              disabled={isReadOnly}
                                            />
                                            <label htmlFor="ack-room-board" className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70">
                                               I have read and understood the Room and Board Commitment and Medi-Cal SOC Determination sections, including that if room and board is not paid to the RCFE/ARF, the member may be subject to eviction from the RCFE/ARF and/or ineligibility for CalAIM where state guidelines require room and board payment.
                                            </label>
                                        </div>
                                    </AlertDescription>
                                </Alert>
                                <p className="text-sm text-muted-foreground mt-4">
                                  For more information about the room and board payment, SOC, or NMOHC, see our{' '}
                                  <a
                                    href="https://connectcalaim.com/info/eligibility"
                                    target="_blank"
                                    rel="noreferrer"
                                    className="underline"
                                  >
                                    program information page
                                  </a>.
                                </p>
                            </Section>

                            <div className="mt-8 pt-6 border-t">
                                <h3 className="text-base font-semibold text-gray-800">Electronic Signature</h3>
                                <p className="mt-2 text-sm font-semibold text-amber-900">
                                  Under penalty of perjury, the person signing must be either the member or the authorized representative (POA) for the member.
                                </p>
                                <div className="space-y-4 mt-4">
                                    <RadioGroup onValueChange={(v) => setSignerType(v as 'member' | 'representative')} value={signerType ?? undefined} disabled={isReadOnly}>
                                        <Label>I am the: <span className="text-destructive">*</span></Label>
                                        <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:gap-4">
                                            <div className="flex items-center space-x-2">
                                                <RadioGroupItem value="member" id="signer-member" />
                                                <Label htmlFor="signer-member">Member</Label>
                                            </div>
                                            <div className="flex items-center space-x-2">
                                                <RadioGroupItem value="representative" id="signer-rep" />
                                                <Label htmlFor="signer-rep">Authorized Representative (POA)</Label>
                                            </div>
                                        </div>
                                    </RadioGroup>
                                    
                                    <div className="space-y-2">
                                        <Label htmlFor="signer-relationship">If authorized representative, what is relationship to member (if not A/R please put N/A)? <span className="text-destructive">*</span></Label>
                                        <Input id="signer-relationship" value={signerRelationship} onChange={e => setSignerRelationship(e.target.value)} placeholder="e.g., Son, Daughter, Conservator, or N/A" disabled={isReadOnly} required />
                                    </div>

                                    <div className="space-y-2">
                                        <Label htmlFor="signer-name">Type Full Name to Sign <span className="text-destructive">*</span></Label>
                                        <Input id="signer-name" value={signerName} onChange={e => setSignerName(e.target.value)} placeholder="Your full legal name" disabled={isReadOnly} required />
                                    </div>
                                     <div>
                                        <Label>Date Signed</Label>
                                        <Input value={signatureDate} readOnly disabled className="bg-muted" />
                                    </div>
                                </div>
                            </div>

                             {!isReadOnly && (
                                <>
                                <div className="p-4 border-t mt-6 space-y-4">
                                    <Alert>
                                        <AlertCircle className="h-4 w-4" />
                                        <AlertTitle>Legal Attestation</AlertTitle>
                                        <AlertDescription>
                                            By clicking the button below, I acknowledge that under penalty of perjury, I am the member or an authorized representative (POA) legally empowered to sign on behalf of the member.
                                        </AlertDescription>
                                    </Alert>
                                </div>

                                <Button onClick={handleSubmit} disabled={isLoading || !isFormComplete()} className="w-full">
                                    {isLoading ? (
                                        <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Submitting...</>
                                    ) : (
                                        <><FileCheck2 className="mr-2 h-4 w-4" /> Acknowledge and Complete All Waivers</>
                                    )}
                                </Button>
                                </>
                             )}
                        </CardContent>
                    </Card>
                </div>
            </main>
        </>
    );
}


export default function WaiversPage() {
    return (
        <Suspense fallback={
            <div className="flex flex-col min-h-screen">
                <Header />
                <div className="flex-grow flex items-center justify-center">
                    <Loader2 className="h-8 w-8 animate-spin text-primary" />
                    <p className="ml-4">Loading...</p>
                </div>
            </div>
        }>
            <WaiversFormComponent />
        </Suspense>
    );
}
