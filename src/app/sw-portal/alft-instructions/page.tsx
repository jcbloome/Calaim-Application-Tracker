'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useFirestore } from '@/firebase';
import { doc, getDoc } from 'firebase/firestore';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Laptop } from 'lucide-react';
import { AlftCommentaryImportanceNote } from '@/components/alft/AlftCommentaryImportanceNote';
import { AlftInformantNote } from '@/components/alft/AlftInformantNote';

export default function SwAlftInstructionsPage() {
  const firestore = useFirestore();
  const [guideTitle, setGuideTitle] = useState('Clinical documentation guidance');
  const [guideIntro, setGuideIntro] = useState(
    'Use this guidance when completing ALFT forms for assigned Kaiser members.'
  );
  const [guideBulletsText, setGuideBulletsText] = useState(
    [
      'Complete all ALFT sections before submitting. Do not leave required clinical sections blank.',
      'For level-of-care scoring, evaluate the member on their worst day, not their best day, because needs fluctuate.',
      'In the ALFT commentary section, include only pertinent health-care information that supports tier-level decisions.',
      'Commentary must accurately reflect observed conditions and supervision needs (for example: dementia with constant supervision/redirecting needs, or need for awake overnight staff).',
      'Avoid non-clinical commentary (for example, "member seems happy") unless it directly affects care needs or safety.',
    ].join('\n')
  );

  const guideBullets = useMemo(
    () =>
      guideBulletsText
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean),
    [guideBulletsText]
  );

  useEffect(() => {
    const loadGuide = async () => {
      if (!firestore) return;
      try {
        const snap = await getDoc(doc(firestore, 'admin-settings', 'alft-guide'));
        if (!snap.exists()) return;
        const data = snap.data() as any;
        const title = String(data?.title || '').trim();
        const intro = String(data?.intro || '').trim();
        const bullets = Array.isArray(data?.bullets)
          ? data.bullets.map((x: any) => String(x || '').trim()).filter(Boolean)
          : [];
        if (title) setGuideTitle(title);
        if (intro) setGuideIntro(intro);
        if (bullets.length > 0) setGuideBulletsText(bullets.join('\n'));
      } catch {
        // Fallback to bundled defaults.
      }
    };
    void loadGuide();
  }, [firestore]);

  return (
    <div className="mx-auto max-w-4xl space-y-4 px-4 py-6">
      <Card>
        <CardHeader>
          <CardTitle>ALFT Instructions (SW Portal)</CardTitle>
          <CardDescription>
            Use this guidance when completing ALFT forms for assigned Kaiser members.
          </CardDescription>
        </CardHeader>
      </Card>

      <div className="flex items-start gap-3 rounded-md border border-blue-300 bg-blue-50 p-3 text-sm text-blue-950">
        <Laptop className="mt-0.5 h-4 w-4 shrink-0 text-blue-700" />
        <p>
          <strong>Use a laptop or desktop computer.</strong> The ALFT / ISP form is long and should be filled out on a
          laptop or desktop, not on a mobile phone.
        </p>
      </div>

      <AlftInformantNote />

      <AlftCommentaryImportanceNote />

      <Alert className="border-blue-200 bg-blue-50">
        <AlertDescription className="space-y-3 text-blue-950">
          <div className="font-semibold">{guideTitle}</div>
          <p className="text-sm">{guideIntro}</p>
          <ul className="list-disc space-y-1.5 pl-5 text-sm">
            {guideBullets.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </AlertDescription>
      </Alert>

      <Card className="border-green-300">
        <CardHeader>
          <CardTitle className="text-base">Last step: submit your invoice for the assessment</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <p>
            At the end of the ISP, right after you submit the assessment, the confirmation screen asks you to submit your{' '}
            <strong>invoice for that member visit</strong> to Connections ($35/hour for a two-hour visit, plus $20 gas once
            per day). If you skip it, you can invoice the visit later from <strong>My Invoices</strong>.
          </p>
          <ul className="list-disc space-y-1 pl-5">
            <li>You can invoice as soon as you complete the ISP; no need to wait for admin review.</li>
            <li>
              The invoice is only payable after Connections admin approves your ISP. If admin returns the ISP for
              revisions, it stays on hold until you resubmit and it is approved.
            </li>
            <li>
              <strong>All invoices paid within a month are paid at the beginning of the next month.</strong>
            </li>
          </ul>
          <Button asChild size="sm" variant="outline">
            <Link href="/sw-portal/invoices">Go to My Invoices</Link>
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="pt-6">
          <div className="flex flex-wrap gap-2">
            <Button asChild size="sm">
              <Link href="/sw-portal/alft-upload">Open ALFT Queue</Link>
            </Button>
            <Button asChild size="sm" variant="outline">
              <Link href="/sw-portal/home">Back to Home</Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
