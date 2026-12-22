import { Users } from 'lucide-react';
import { ALFT_INFORMANT_HEADLINE, ALFT_INFORMANT_POINTS, ALFT_INFORMANT_SUMMARY } from '@/lib/alft-tier-recommendation';
import { cn } from '@/lib/utils';

/** Reminder that the SW must visit the member, but caregivers/family should answer most questions. */
export function AlftInformantNote({ className }: { className?: string }) {
  return (
    <div
      className={cn('rounded-md border border-blue-300 bg-blue-50 p-3 text-sm text-blue-950 print:hidden', className)}
      role="note"
    >
      <div className="flex items-start gap-3">
        <Users className="mt-0.5 h-4 w-4 shrink-0 text-blue-700" />
        <div className="space-y-1.5">
          <div className="font-semibold">{ALFT_INFORMANT_HEADLINE}</div>
          <p className="text-xs leading-relaxed sm:text-sm">{ALFT_INFORMANT_SUMMARY}</p>
          <ul className="list-disc space-y-1 pl-5 text-xs leading-relaxed sm:text-sm">
            {ALFT_INFORMANT_POINTS.map((point) => (
              <li key={point}>{point}</li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
