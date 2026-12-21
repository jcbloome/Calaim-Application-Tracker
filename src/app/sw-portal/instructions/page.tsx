import Link from 'next/link';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { MapPin, ClipboardCheck, Users, FileBarChart, DollarSign, CheckCircle2 } from 'lucide-react';
import { SW_HN_MONTHLY_QUESTIONNAIRES_ENABLED } from '@/lib/sw-portal-flags';

export default function SWInstructionsPage() {
  if (!SW_HN_MONTHLY_QUESTIONNAIRES_ENABLED) {
    return (
      <div className="container mx-auto max-w-4xl space-y-6 p-4 sm:p-6">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold">Social Worker Portal Primer</h1>
          <p className="text-sm text-muted-foreground">
            This portal is currently focused on Kaiser ISP / ALFT assessments.
          </p>
        </div>

        <Alert>
          <AlertDescription>
            Health Net monthly visit questionnaires, roster workflows, sign-off, and claims are temporarily paused.
            Use <strong>ISP Tools</strong> for assessments and any uploaded guides.
          </AlertDescription>
        </Alert>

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
              <li>Select the assigned member and complete the assessment form.</li>
              <li>Type your e-signature and submit.</li>
              <li>Staff will review — they may send it back with comments, or approve and send to RN.</li>
              <li>
                After submitting, invoice the visit on the confirmation screen ($90 per 2-hour visit, plus $20 gas
                once per day). Anything you skip can be invoiced later from <strong>My Invoices</strong>.
              </li>
            </ol>
            <Button asChild className="mt-2">
              <Link href="/sw-portal/alft-upload">Open ALFT queue</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="container mx-auto max-w-4xl space-y-6 p-4 sm:p-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold">Social Worker Portal Primer</h1>
        <p className="text-sm text-muted-foreground">
          Step-by-step guide for roster, questionnaires, sign-off, and claim submission.
        </p>
      </div>

      <Alert>
        <AlertDescription className="flex items-start gap-2">
          <MapPin className="h-4 w-4 mt-0.5 shrink-0" />
          <div className="min-w-0">
            <div className="font-medium">Geolocation is required for sign-off.</div>
            <div className="text-sm text-muted-foreground">
              The MSW must allow location services in the browser/app when completing Sign Off.
            </div>
          </div>
        </AlertDescription>
      </Alert>

      <Card>
        <CardHeader>
          <CardTitle>Quick workflow order (every visit day)</CardTitle>
          <CardDescription>Use this sequence so visits and claims process correctly.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <ol className="list-decimal pl-5 space-y-1 text-sm">
            <li>Open <strong>Roster</strong> and confirm today&apos;s assigned members.</li>
            <li>Complete each member&apos;s <strong>Questionnaire</strong> (drafts are okay while you work).</li>
            <li>At the end of that RCFE visit, complete <strong>Sign Off</strong> with RCFE staff + location.</li>
            <li>Submit in <strong>Claims</strong> once sign-off is complete.</li>
          </ol>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>First-time setup checklist</CardTitle>
          <CardDescription>Complete once per device/browser.</CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="list-disc pl-5 space-y-1 text-sm">
            <li>Allow location services for this site/app (required for sign-off).</li>
            <li>Use one browser/profile for SW work to avoid session confusion.</li>
            <li>Open the Primer from the top nav if you need a quick refresher.</li>
          </ul>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center gap-2">
            <Badge variant="secondary">1</Badge>
            <span className="flex items-center gap-2">
              <Users className="h-4 w-4" />
              Weekly Roster (SW Assignments)
            </span>
          </CardTitle>
          <CardDescription>Your worklist for the week: assigned RCFEs + members.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <ul className="list-disc pl-5 space-y-1 text-sm">
            <li>Open <strong>SW Assignments</strong> to view your RCFE list and member roster.</li>
            <li>
              Look for indicators:
              <ul className="list-disc pl-5 mt-1 space-y-1">
                <li><strong>Needs action</strong>: the member still needs questionnaire, sign-off, or claim submission.</li>
                <li><strong>NEW</strong>: newly assigned this week.</li>
                <li><strong>HOLD REMOVED</strong>: recently reactivated from hold.</li>
              </ul>
            </li>
          </ul>
          <Button asChild variant="outline">
            <Link href="/sw-portal/roster">Open SW Assignments</Link>
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center gap-2">
            <Badge variant="secondary">2</Badge>
            <span className="flex items-center gap-2">
              <ClipboardCheck className="h-4 w-4" />
              Monthly Questionnaire (visit verification)
            </span>
          </CardTitle>
          <CardDescription>Select an RCFE, then select members to complete the short questionnaire.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <ul className="list-disc pl-5 space-y-1 text-sm">
            <li>Select the RCFE youΓÇÖre visiting.</li>
            <li>Select the member from the list to start or continue their questionnaire draft.</li>
            <li>Complete the questionnaire. You can continue an existing draft if needed.</li>
          </ul>
          <Button asChild>
            <Link href="/sw-visit-verification">Start Monthly Questionnaire</Link>
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center gap-2">
            <Badge variant="secondary">3</Badge>
            Next member at the same RCFE
          </CardTitle>
          <CardDescription>After saving a draft for a member, continue to the next member at the home.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <ul className="list-disc pl-5 space-y-1">
            <li>After a member is visited and their draft is saved, choose <strong>Next member</strong>.</li>
            <li>Repeat until all visits for the RCFE are complete.</li>
          </ul>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center gap-2">
            <Badge variant="secondary">4</Badge>
            <span className="flex items-center gap-2">
              <FileBarChart className="h-4 w-4" />
              RCFE staff Sign Off (visit attestation + claim creation)
            </span>
          </CardTitle>
          <CardDescription>
            When youΓÇÖre done visiting members at the RCFE, request staff attestation (geolocated) to finalize visits and create the claim.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <ul className="list-disc pl-5 space-y-1 text-sm">
            <li>Open <strong>Sign Off</strong> for the RCFE/day.</li>
            <li>Staff selects the members visited (drafts) and provides name/signature.</li>
            <li>
              Capture geolocation at sign-off time. If location is blocked, use override only when needed.
            </li>
            <li>Submit to finalize the visit(s) and create the claim.</li>
          </ul>
          <Button asChild variant="outline">
            <Link href="/sw-portal/sign-off">Open Sign Off</Link>
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center gap-2">
            <Badge variant="secondary">5</Badge>
            <span className="flex items-center gap-2">
              <DollarSign className="h-4 w-4" />
              Submit Claims
            </span>
          </CardTitle>
          <CardDescription>Submit draft claims for payment.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <ul className="list-disc pl-5 space-y-1 text-sm">
            <li>Go to <strong>Submit Claims</strong> to view items ready to submit.</li>
            <li>Submit the draft claim(s) for that month.</li>
          </ul>
          <Button asChild variant="outline">
            <Link href="/sw-portal/submit-claims">Open Submit Claims</Link>
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center gap-2">
            <Badge variant="secondary">6</Badge>
            <span className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4" />
              Status Log (current month + past months)
            </span>
          </CardTitle>
          <CardDescription>Verify completion and track claim status over time.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <ul className="list-disc pl-5 space-y-1 text-sm">
            <li>Use the month picker to view questionnaire/sign-off/claim statuses for any month.</li>
            <li>Use Claim ID lookup to check the current status of any past claim.</li>
          </ul>
          <Button asChild variant="outline">
            <Link href="/sw-portal/status-log">Open Status Log</Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}

