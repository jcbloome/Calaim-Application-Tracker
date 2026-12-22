'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/hooks/use-toast';
import {
  ALFT_TIER_WORDING_INTRO,
  ALFT_TIER_WORDING_TIPS,
  alftTierMatchesQuery,
  formatAlftTierWordingForCopy,
  getAlftTierGuideRows,
  type AlftTierGuideRow,
} from '@/lib/alft-tier-wording-guide';
import { cn } from '@/lib/utils';
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  Copy,
  Download,
  Lightbulb,
  Loader2,
  Printer,
  Search,
  X,
  XCircle,
} from 'lucide-react';

const TIER_STYLES: Record<string, { border: string; badge: string; heading: string }> = {
  '1': { border: 'border-l-emerald-500', badge: 'bg-emerald-100 text-emerald-900', heading: 'text-emerald-900' },
  '2': { border: 'border-l-sky-500', badge: 'bg-sky-100 text-sky-900', heading: 'text-sky-900' },
  '3': { border: 'border-l-amber-500', badge: 'bg-amber-100 text-amber-900', heading: 'text-amber-900' },
  '4': { border: 'border-l-orange-600', badge: 'bg-orange-100 text-orange-900', heading: 'text-orange-900' },
  '5': { border: 'border-l-rose-700', badge: 'bg-rose-100 text-rose-900', heading: 'text-rose-900' },
};

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Wraps every search word found in `text` in a <mark>. */
function Highlight({ text, query }: { text: string; query: string }) {
  const tokens = query
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map(escapeRegExp);
  if (!tokens.length) return <>{text}</>;
  const regex = new RegExp(`(${tokens.join('|')})`, 'gi');
  const parts = text.split(regex);
  const lowerTokens = query.toLowerCase().split(/\s+/).filter(Boolean);
  return (
    <>
      {parts.map((part, idx) =>
        lowerTokens.includes(part.toLowerCase()) ? (
          <mark key={idx} className="rounded bg-yellow-200 px-0.5 text-inherit">
            {part}
          </mark>
        ) : (
          <React.Fragment key={idx}>{part}</React.Fragment>
        )
      )}
    </>
  );
}

function TierCard({ row, query }: { row: AlftTierGuideRow; query: string }) {
  const { toast } = useToast();
  const style = TIER_STYLES[row.tier] || TIER_STYLES['1'];
  const searching = query.trim().length > 0;

  const copyText = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast({ title: 'Copied', description: label });
    } catch {
      toast({ variant: 'destructive', title: 'Copy failed', description: 'Select the text and copy it manually.' });
    }
  };

  return (
    <Card id={`tier-${row.tier}`} className={cn('scroll-mt-24 border-l-4 print:break-inside-avoid', style.border)}>
      <CardHeader className="space-y-2 pb-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="space-y-1">
            <Badge className={cn('border-0 font-semibold', style.badge)}>Tier {row.tier}</Badge>
            <CardTitle className={cn('text-lg leading-snug', style.heading)}>
              <Highlight text={row.levelLabel} query={query} />
            </CardTitle>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="print:hidden"
            onClick={() => copyText(formatAlftTierWordingForCopy(row), `Tier ${row.tier} wording copied`)}
          >
            <Copy className="mr-1.5 h-3.5 w-3.5" />
            Copy tier wording
          </Button>
        </div>
        <p className="rounded-md bg-slate-50 p-3 text-sm leading-relaxed text-slate-900">
          <span className="font-semibold">In plain words: </span>
          <Highlight text={row.guide.plainSummary} query={query} />
        </p>
      </CardHeader>

      <CardContent className="space-y-4 text-sm leading-relaxed text-slate-800">
        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-md border border-emerald-200 bg-emerald-50/60 p-3">
            <div className="mb-2 flex items-center gap-1.5 font-semibold text-emerald-900">
              <CheckCircle2 className="h-4 w-4" />
              Words to use in the CS Summary
            </div>
            <div className="flex flex-wrap gap-1.5">
              {row.guide.useWords.map((word) => (
                <span
                  key={word}
                  className="rounded-full border border-emerald-300 bg-white px-2.5 py-1 text-xs text-emerald-950"
                >
                  <Highlight text={word} query={query} />
                </span>
              ))}
            </div>
          </div>
          <div className="rounded-md border border-rose-200 bg-rose-50/60 p-3">
            <div className="mb-2 flex items-center gap-1.5 font-semibold text-rose-900">
              <XCircle className="h-4 w-4" />
              Avoid when requesting this tier
            </div>
            <div className="flex flex-wrap gap-1.5">
              {row.guide.avoidWords.map((word) => (
                <span
                  key={word}
                  className="rounded-full border border-rose-300 bg-white px-2.5 py-1 text-xs text-rose-950"
                >
                  <Highlight text={word} query={query} />
                </span>
              ))}
            </div>
            <p className="mt-2 text-xs text-rose-900/80">These phrases describe a different level of need.</p>
          </div>
        </div>

        <div className="rounded-md border border-slate-200 p-3">
          <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-slate-900">Example wording (adapt to what you observed)</span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs print:hidden"
              onClick={() => copyText(row.guide.exampleWording, `Tier ${row.tier} example copied`)}
            >
              <Copy className="mr-1 h-3 w-3" />
              Copy example
            </Button>
          </div>
          <p className="italic text-slate-700">
            <Highlight text={row.guide.exampleWording} query={query} />
          </p>
        </div>

        <details open={searching} className="rounded-md border border-slate-200 p-3 print:open">
          <summary className="cursor-pointer font-semibold text-slate-900">
            Official definition &amp; review notes
          </summary>
          <div className="mt-3 space-y-3">
            <div>
              <div className="font-semibold text-slate-900">Definition</div>
              <p className="mt-1 whitespace-pre-wrap">
                <Highlight text={row.definition} query={query} />
              </p>
            </div>
            <div>
              <div className="font-semibold text-slate-900">Primary Indicators</div>
              <ul className="mt-1 list-disc space-y-1 pl-5">
                {row.primaryIndicators.map((item) => (
                  <li key={item}>
                    <Highlight text={item} query={query} />
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <div className="font-semibold text-slate-900">Placement / Review Notes</div>
              <p className="mt-1 whitespace-pre-wrap">
                <Highlight text={row.placementReviewNotes} query={query} />
              </p>
            </div>
          </div>
        </details>
      </CardContent>
    </Card>
  );
}

export function TierLevelDefinitionsContent({
  showBackLink = true,
  backHref = '/admin/tools/kaiser-alft',
}: {
  showBackLink?: boolean;
  backHref?: string;
}) {
  const { toast } = useToast();
  const [query, setQuery] = useState('');
  const [downloading, setDownloading] = useState(false);

  const rows = useMemo(() => getAlftTierGuideRows(), []);
  const visibleRows = useMemo(() => rows.filter((row) => alftTierMatchesQuery(row, query)), [rows, query]);

  const downloadPdf = async () => {
    setDownloading(true);
    try {
      const { downloadAlftTierWordingGuidePdf } = await import('@/lib/alft-tier-wording-guide-pdf');
      await downloadAlftTierWordingGuidePdf();
    } catch (error) {
      console.error('Tier wording guide PDF failed', error);
      toast({
        variant: 'destructive',
        title: 'Could not create the PDF',
        description: 'Please try again, or use Print and save as PDF.',
      });
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <BookOpen className="h-5 w-5 text-violet-700" />
            <CardTitle>Tier Level Descriptions</CardTitle>
            <Badge variant="outline">Wording guide for the CS Summary</Badge>
          </div>
          <CardDescription>
            {ALFT_TIER_WORDING_INTRO} MSW uses these for an estimated tier rate; RN uses them to agree or suggest
            another tier; admin does final review. Clinical notes stay in the MSW &amp; RN Commentary section.
          </CardDescription>
          <div className="flex flex-wrap items-center gap-2 print:hidden">
            {showBackLink ? (
              <Button asChild variant="outline" size="sm">
                <Link href={backHref}>
                  <ArrowLeft className="mr-1.5 h-3.5 w-3.5" />
                  Back
                </Link>
              </Button>
            ) : null}
            <Button type="button" size="sm" onClick={downloadPdf} disabled={downloading}>
              {downloading ? (
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="mr-1.5 h-3.5 w-3.5" />
              )}
              Download PDF
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => window.print()}>
              <Printer className="mr-1.5 h-3.5 w-3.5" />
              Print
            </Button>
          </div>
        </CardHeader>
      </Card>

      <Card className="print:hidden">
        <CardContent className="space-y-3 pt-6">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by what you saw or the wording you need, e.g. wandering, toileting, reminders, TBI…"
              className="pl-9 pr-9"
              aria-label="Search tier level descriptions"
            />
            {query ? (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:bg-muted"
                aria-label="Clear search"
              >
                <X className="h-4 w-4" />
              </button>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span>Jump to:</span>
            {rows.map((row) => {
              const style = TIER_STYLES[row.tier] || TIER_STYLES['1'];
              const hidden = !visibleRows.some((v) => v.tier === row.tier);
              return (
                <a
                  key={row.tier}
                  href={`#tier-${row.tier}`}
                  className={cn(
                    'rounded-full px-3 py-1 text-xs font-semibold',
                    style.badge,
                    hidden && 'opacity-40'
                  )}
                >
                  Tier {row.tier}
                </a>
              );
            })}
            <span className="ml-auto">
              {query.trim()
                ? `${visibleRows.length} of ${rows.length} tiers match`
                : `${rows.length} tiers`}
            </span>
          </div>
        </CardContent>
      </Card>

      {!query.trim() ? (
        <>
          <Card className="border-violet-200 bg-violet-50/50">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-base text-violet-900">
                <Lightbulb className="h-4 w-4" />
                How to word the CS Summary
              </CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="list-disc space-y-1.5 pl-5 text-sm text-slate-800">
                {ALFT_TIER_WORDING_TIPS.map((tip) => (
                  <li key={tip}>{tip}</li>
                ))}
              </ul>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Quick compare</CardTitle>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full min-w-[760px] table-fixed text-left text-sm">
                <thead>
                  <tr className="border-b text-xs uppercase tracking-wide text-muted-foreground">
                    <th className="w-[12%] py-2 pr-4">Tier</th>
                    <th className="w-[26%] py-2 pr-4">Amount of help</th>
                    <th className="w-[34%] py-2 pr-4">Medical / cognitive / behavior</th>
                    <th className="w-[28%] py-2">Supervision</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    const style = TIER_STYLES[row.tier] || TIER_STYLES['1'];
                    return (
                      <tr key={row.tier} className="border-b align-top last:border-0">
                        <td className="py-3 pr-4">
                          <a
                            href={`#tier-${row.tier}`}
                            className={cn(
                              'inline-block whitespace-nowrap rounded-full px-3 py-1 text-xs font-semibold',
                              style.badge
                            )}
                          >
                            Tier {row.tier}
                          </a>
                        </td>
                        <td className="py-3 pr-4 font-medium">{row.guide.helpLevel}</td>
                        <td className="py-3 pr-4">{row.guide.medicalAndBehavior}</td>
                        <td className="py-3">{row.guide.supervision}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </>
      ) : null}

      <div className="space-y-4">
        {visibleRows.map((row) => (
          <TierCard key={row.tier} row={row} query={query} />
        ))}
        {query.trim() && visibleRows.length === 0 ? (
          <Card>
            <CardContent className="py-8 text-center text-sm text-muted-foreground">
              No tier matches “{query.trim()}”. Try a simpler word like <em>reminders</em>, <em>toileting</em>,{' '}
              <em>wandering</em>, or <em>supervision</em>.
              <div className="mt-3">
                <Button type="button" variant="outline" size="sm" onClick={() => setQuery('')}>
                  Clear search
                </Button>
              </div>
            </CardContent>
          </Card>
        ) : null}
      </div>
    </div>
  );
}
