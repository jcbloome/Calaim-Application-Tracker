import Link from 'next/link';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Laptop } from 'lucide-react';
import { AlftCommentaryImportanceNote } from '@/components/alft/AlftCommentaryImportanceNote';
import { AlftInformantNote } from '@/components/alft/AlftInformantNote';

export default function SWInstructionsPage() {
  return (
    <div className="container mx-auto max-w-4xl space-y-6 p-4 sm:p-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold">Social Worker Portal Primer</h1>
        <p className="text-sm text-muted-foreground">
          This portal is used for Kaiser ISP / ALFT assessments (initial and every six months) and for invoicing each
          visit.
        </p>
      </div>

      <div className="flex items-start gap-3 rounded-md border border-blue-300 bg-blue-50 p-3 text-sm text-blue-950">
        <Laptop className="mt-0.5 h-4 w-4 shrink-0 text-blue-700" />
        <p>
          <strong>Use a laptop or desktop computer.</strong> The ALFT / ISP form is long and should be filled out on a
          laptop or desktop, not on a mobile phone.
        </p>
      </div>

      <AlftInformantNote />

      <AlftCommentaryImportanceNote />

      <Card>
        <CardHeader>
          <CardTitle>ISP assessment workflow</CardTitle>
          <CardDescription>Complete assigned ALFT / ISP assessments from the portal.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <ol className="list-decimal space-y-1 pl-5">
            <li>
              Open <strong>ISP Tools → ALFT Assessment</strong> (or Start ISP assessment from Home).
            </li>
            <li>
              Select the assigned member and enter the <strong>Expected visit date</strong> (required) as soon as the
              visit is scheduled.
            </li>
            <li>
              Visit the member in person, and get most of the answers from the <strong>caregiver, staff, or family</strong>{' '}
              (the member may not be a reliable source for their own care needs).
            </li>
            <li>
              Complete the assessment form, including every ADL status, DME, and health conditions (choose{' '}
              <strong>None</strong> where nothing applies).
            </li>
            <li>
              Write the <strong>last-page commentary</strong> so it summarizes the entire form. Kaiser gives it heavy
              weight when deciding whether our suggested tier is correct.
            </li>
            <li>
              Before writing the CS Summary / commentary, review the{' '}
              <Link href="/sw-portal/tier-level-definitions" className="font-medium text-violet-800 underline">
                Tier Level Descriptions
              </Link>{' '}
              for the wording to use for each tier.
            </li>
            <li>
              At the end, enter the <strong>actual visit date</strong> (the day you visited the member), type your
              e-signature, and submit.
            </li>
            <li>Staff will review — they may send it back with comments, or approve and send to RN.</li>
            <li>
              After submitting, invoice the visit on the confirmation screen ($45/hour for a two-hour visit, plus $20
              gas once per day). Anything you skip can be invoiced later from <strong>My Invoices</strong>.
            </li>
          </ol>
          <div className="flex flex-wrap gap-2 pt-1">
            <Button asChild>
              <Link href="/sw-portal/alft-upload">Open ALFT queue</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/sw-portal/invoices">My Invoices</Link>
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card className="border-green-300">
        <CardHeader>
          <CardTitle>Last step: submit your invoice for the assessment</CardTitle>
          <CardDescription>The invoice is the final step of every ISP / ALFT assessment.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <p>
            At the end of the ISP, right after you submit the assessment, the confirmation screen asks you to submit your{' '}
            <strong>invoice for that member visit</strong> to Connections. Submitting the invoice completes the assessment
            for you.
          </p>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              <strong>Submit your invoice as soon as you complete the ISP.</strong> You do not need to wait for admin
              review.
            </li>
            <li>
              The invoice is only <strong>payable after Connections admin approves your ISP</strong>. If admin returns
              the ISP for revisions, the invoice stays on hold until you resubmit and it is approved.
            </li>
            <li>
              <strong>All invoices paid within a month are paid at the beginning of the next month.</strong>
            </li>
            <li>
              <strong>$45/hour</strong> for a two-hour visit ($90), plus <strong>$20 gas</strong> once per day, even if you
              complete more than one ISP that day.
            </li>
            <li>
              If you skip it on the confirmation screen, you can invoice the visit later from{' '}
              <strong>My Invoices</strong> at the top of the portal.
            </li>
            <li>Track the status of every invoice (submitted or paid) anytime from My Invoices.</li>
          </ul>
          <Button asChild variant="outline">
            <Link href="/sw-portal/invoices">Go to My Invoices</Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
