import { applicationNamesClearlyDifferent } from '@/lib/ils-mif-consolidator-sync';
import {
  lookupApplicationDuplicateHits,
  loadApplicationRecord,
} from '@/lib/application-duplicate-lookup';
import {
  applicationSourceFromPath,
  splitStandaloneMemberName,
  userIdFromApplicationPath,
  type StandaloneMatchedApplication,
} from '@/lib/standalone-upload';

const lastUpdatedMs = (value: unknown): number => {
  if (!value || typeof value !== 'object') return 0;
  const timestamp = value as { toMillis?: () => number; toDate?: () => Date };
  if (typeof timestamp.toMillis === 'function') return timestamp.toMillis();
  if (typeof timestamp.toDate === 'function') return timestamp.toDate().getTime();
  return 0;
};

/** Staff-only MRN match for standalone uploads. Does not return documents or contacts. */
export async function matchStandaloneUploadApplications(params: {
  memberMrn: unknown;
  memberName?: unknown;
}): Promise<StandaloneMatchedApplication[]> {
  const hits = await lookupApplicationDuplicateHits(params.memberMrn);
  if (hits.length === 0) return [];

  const incoming = splitStandaloneMemberName(String(params.memberName || ''));
  const matches: StandaloneMatchedApplication[] = [];

  for (const hit of hits) {
    const record = (await loadApplicationRecord(hit)) || {};
    const firstName = String(record.memberFirstName || hit.memberFirstName || '').trim();
    const lastName = String(record.memberLastName || hit.memberLastName || '').trim();
    const path = String(hit.path || '').trim();
    const userId = userIdFromApplicationPath(path);
    matches.push({
      applicationId: hit.applicationId,
      path,
      userId,
      memberName: `${firstName} ${lastName}`.trim() || 'Unknown Member',
      memberMrn: String(record.memberMrn || hit.memberMrn || '').trim(),
      healthPlan: String(record.healthPlan || hit.healthPlan || '').trim(),
      status: String(record.status || hit.status || '').trim(),
      source: applicationSourceFromPath(path),
      nameMismatch: applicationNamesClearlyDifferent(
        { memberFirstName: incoming.firstName, memberLastName: incoming.lastName },
        { memberFirstName: firstName, memberLastName: lastName }
      ),
      lastUpdatedMs: lastUpdatedMs(record.lastUpdated) || lastUpdatedMs(record.updatedAt),
    });
  }

  return matches.sort((a, b) => (b.lastUpdatedMs || 0) - (a.lastUpdatedMs || 0));
}
