import type { IlsMifMasterRow } from '@/lib/ils-mif-parse';

// Short enough that edits made in the consolidator (another tab or user) show up quickly.
const MAX_AGE_MS = 90_000;

let cached: { rows: IlsMifMasterRow[]; loadedAt: number } | null = null;
let inFlight: Promise<IlsMifMasterRow[]> | null = null;

/**
 * One shared copy of the full MIF master list per browser session, reused across
 * single-member lookups instead of re-reading every master doc each time.
 */
export async function loadIlsMifMasterRowsCached(
  load: () => Promise<IlsMifMasterRow[]>,
  options?: { fresh?: boolean }
): Promise<IlsMifMasterRow[]> {
  if (!options?.fresh && cached && Date.now() - cached.loadedAt < MAX_AGE_MS) {
    return cached.rows;
  }
  if (inFlight) return inFlight;
  const request = load()
    .then((rows) => {
      if (inFlight === request) cached = { rows, loadedAt: Date.now() };
      return rows;
    })
    .finally(() => {
      if (inFlight === request) inFlight = null;
    });
  inFlight = request;
  return request;
}

/** Call after any write to the master collection so the next lookup re-reads it. */
export function invalidateIlsMifMasterCache() {
  cached = null;
  inFlight = null;
}
