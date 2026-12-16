/**
 * Persist generated Kaiser SDS 837P files so Claim Audit and the SDS claims page
 * can list and re-download the exact batch that was built.
 */

export const KAISER_SDS_CLAIM_RUNS_COLLECTION = 'kaiser_sds_claim_runs';

export type KaiserSdsEdiFileSource = 'claim_audit' | 'sds_claims';

export type KaiserSdsEdiFileClaim = {
  clientId2: string;
  memberName: string;
  dateOfService: string;
  caspioClaimPkId: string;
  monthKey: string;
  patientControlNumber: string;
};

export type KaiserSdsEdiFileLogInput = {
  source: KaiserSdsEdiFileSource;
  action: string;
  fileName: string;
  edi: string;
  serviceDate?: string;
  skippedCount?: number;
  claims?: Array<Partial<KaiserSdsEdiFileClaim>>;
  createdByEmail?: string;
  createdByName?: string;
};

export type KaiserSdsEdiFileLogEntry = {
  id: string;
  kind: string;
  source: KaiserSdsEdiFileSource | '';
  action: string;
  fileName: string;
  createdAtIso: string;
  createdByEmail: string;
  createdByName: string;
  claimCount: number;
  skippedCount: number;
  serviceDate: string;
  isaControl: string;
  ediBytes: number;
  hasEdi: boolean;
  claims: KaiserSdsEdiFileClaim[];
};

const MAX_EDI_CHARS = 900_000;
const MAX_CLAIMS = 2000;

export const parseIsaControlNumber = (edi: string) => {
  const isa = String(edi || '')
    .split('~')[0]
    ?.trim();
  if (!isa.startsWith('ISA*')) return '';
  return String(isa.split('*')[13] || '').trim();
};

const clip = (value: unknown, max: number) => String(value || '').trim().slice(0, max);

export function sanitizeKaiserSdsEdiClaims(
  claims: Array<Partial<KaiserSdsEdiFileClaim>> | undefined
): KaiserSdsEdiFileClaim[] {
  if (!Array.isArray(claims)) return [];
  return claims.slice(0, MAX_CLAIMS).map((row) => ({
    clientId2: clip(row.clientId2, 40),
    memberName: clip(row.memberName, 120),
    dateOfService: clip(row.dateOfService, 40),
    caspioClaimPkId: clip(row.caspioClaimPkId, 40),
    monthKey: clip(row.monthKey, 20),
    patientControlNumber: clip(row.patientControlNumber, 40),
  }));
}

export function toKaiserSdsEdiFileLogEntry(
  id: string,
  data: Record<string, unknown> | undefined,
  opts?: { includeEdi?: boolean }
): KaiserSdsEdiFileLogEntry & { edi?: string } {
  const row = data || {};
  const storedClaims = sanitizeKaiserSdsEdiClaims(
    Array.isArray(row.claims) ? (row.claims as Array<Partial<KaiserSdsEdiFileClaim>>) : []
  );
  const claims = storedClaims.length
    ? storedClaims
    : sanitizeKaiserSdsEdiClaims(
        Array.isArray(row.clientIds)
          ? (row.clientIds as unknown[]).map((id) => ({
              patientControlNumber: String(id || '').trim(),
              clientId2: String(id || '').trim(),
            }))
          : []
      );
  const edi = String(row.edi || '');
  const sourceRaw = clip(row.source, 40);
  const entry: KaiserSdsEdiFileLogEntry & { edi?: string } = {
    id,
    kind: clip(row.kind, 40) || '837p_download',
    source:
      sourceRaw === 'claim_audit' || sourceRaw === 'sds_claims'
        ? sourceRaw
        : clip(row.kind, 40) === '837p_download' || !sourceRaw
          ? 'sds_claims'
          : '',
    action: clip(row.action, 40),
    fileName: clip(row.fileName, 200),
    createdAtIso: clip(row.createdAtIso, 40),
    createdByEmail: clip(row.createdByEmail, 120),
    createdByName: clip(row.createdByName, 120),
    claimCount: Number(row.claimCount ?? row.memberCount) || claims.length || 0,
    skippedCount: Number(row.skippedCount) || 0,
    serviceDate: clip(row.serviceDate, 20),
    isaControl: clip(row.isaControl, 20) || parseIsaControlNumber(edi),
    ediBytes: Number(row.ediBytes) || edi.length,
    hasEdi: Boolean(edi) || Boolean(row.hasEdi),
    claims,
  };
  if (opts?.includeEdi && edi) entry.edi = edi;
  return entry;
}

export async function saveKaiserSdsEdiFileLog(
  adminDb: any,
  input: KaiserSdsEdiFileLogInput
) {
  const edi = String(input.edi || '');
  if (!edi.startsWith('ISA')) {
    throw new Error('Generated file is not a valid 837P interchange.');
  }
  if (edi.length > MAX_EDI_CHARS) {
    throw new Error('Generated 837P file is too large to store in the claim file log.');
  }
  const claims = sanitizeKaiserSdsEdiClaims(input.claims);
  const fileName =
    clip(input.fileName, 200) ||
    `kaiser-t2038-sds-${new Date().toISOString().slice(0, 10)}.edi`;
  const docRef = adminDb.collection(KAISER_SDS_CLAIM_RUNS_COLLECTION).doc();
  const run = {
    kind: '837p_download',
    plan: 'kaiser',
    procedure: 'T2038',
    source: input.source,
    action: clip(input.action, 40) || 'download',
    createdAtIso: new Date().toISOString(),
    createdByEmail: clip(input.createdByEmail, 120),
    createdByName: clip(input.createdByName, 120),
    memberCount: claims.length,
    claimCount: claims.length,
    skippedCount: Number(input.skippedCount) || 0,
    serviceDate: clip(input.serviceDate, 20),
    fileName,
    clientIds: claims.map((row) => row.patientControlNumber || row.clientId2).filter(Boolean),
    claimPkIds: claims.map((row) => row.caspioClaimPkId).filter(Boolean),
    claims,
    isaControl: parseIsaControlNumber(edi),
    ediBytes: edi.length,
    hasEdi: true,
    edi,
    summary: {
      memberCount: claims.length,
      skippedCount: Number(input.skippedCount) || 0,
      serviceDate: clip(input.serviceDate, 20),
      fileName,
    },
  };
  await docRef.set(run);
  return toKaiserSdsEdiFileLogEntry(docRef.id, run);
}
