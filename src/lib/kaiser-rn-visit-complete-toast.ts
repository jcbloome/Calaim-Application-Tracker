/** Client-safe: turns the `kaiserRnVisitComplete` block of `/api/alft/workflow/final-review` into toast props. */
export type KaiserRnVisitCompleteToast = {
  title: string;
  description: string;
  variant?: 'destructive';
  className?: string;
};

export function kaiserRnVisitCompleteToast(sync: any): KaiserRnVisitCompleteToast | null {
  if (!sync || sync.skipped) return null;
  const errors: string[] = Array.isArray(sync.errors) ? sync.errors.filter(Boolean) : [];
  if (errors.length) {
    return {
      variant: 'destructive',
      title: 'Approved — Caspio / staff email needs attention',
      description: errors.join(' '),
    };
  }
  const parts = [
    sync.tierRequestedPushed ? `Tier_Level_Requested set to Tier ${sync.tierRequested}.` : '',
    sync.staffEmailed ? `Emailed ${sync.assignmentName || 'the assigned staff member'}.` : '',
    sync.caspioSkippedReason ? `Caspio status unchanged: ${sync.caspioSkippedReason}.` : '',
  ].filter(Boolean);
  return {
    title: sync.caspioUpdated
      ? sync.tierRequestedPushed
        ? 'Kaiser_Status and Tier_Level_Requested updated'
        : 'Kaiser_Status set to RN Visit Complete'
      : sync.tierRequestedPushed
        ? 'Tier_Level_Requested updated'
        : 'Assigned staff notified',
    description: parts.join(' '),
    className: 'bg-green-100 text-green-900 border-green-200',
  };
}
