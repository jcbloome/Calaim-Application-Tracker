'use client';

import { resolveMcpMemberAddress } from '@/lib/mcp-member-address';

/**
 * Standalone MCP Address for Member block for CS Summary Quick View.
 * Separate from Current Location — MIF / eligibility mailing for Caspio Normal_Housing_*.
 */
export function QuickViewMcpAddressSection({
  application,
}: {
  application: Record<string, unknown> | null | undefined;
}) {
  const mcp = resolveMcpMemberAddress(application);
  const locationType =
    mcp.name ||
    String(application?.customaryLocationType || '').trim() ||
    String(application?.memberCustomaryLocation || '').trim() ||
    '—';

  const cell = (label: string, value: string, opts?: { fullWidth?: boolean; muted?: boolean }) => (
    <div className={opts?.fullWidth ? 'md:col-span-2 sm:col-span-2' : ''}>
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className={`font-semibold break-words ${opts?.muted ? 'text-amber-900 font-medium' : ''}`}>
        {value}
      </p>
    </div>
  );

  return (
    <div className="rounded-md border border-sky-200 bg-sky-50/60 p-3 space-y-3">
      <div>
        <h3 className="text-lg font-semibold text-sky-950">MCP Address for Member</h3>
        <p className="text-xs text-sky-900/80">
          From MIF (or eligibility). This is the Caspio{' '}
          <span className="font-mono">Normal_Housing_*</span> address — not the same as Current
          Location.
        </p>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-3">
        {cell('Location Type', locationType)}
        {cell('County', mcp.county || '—')}
        {mcp.hasAny
          ? cell('Street', mcp.street || '—', { fullWidth: true })
          : cell(
              'Street',
              'Not on MIF — enter during Kaiser portal eligibility before CS Summary push',
              { fullWidth: true, muted: true }
            )}
        {cell('City', mcp.city || '—')}
        {cell('State', mcp.state || '—')}
        {cell('ZIP', mcp.zip || '—')}
        {mcp.line
          ? cell('Full address', mcp.line, { fullWidth: true })
          : null}
      </div>
    </div>
  );
}

/** @deprecated Use QuickViewMcpAddressSection — kept so older imports keep typechecking during edit. */
export function QuickViewMcpAddressFields({
  application,
}: {
  application: Record<string, unknown> | null | undefined;
  Field?: unknown;
}) {
  return <QuickViewMcpAddressSection application={application} />;
}
