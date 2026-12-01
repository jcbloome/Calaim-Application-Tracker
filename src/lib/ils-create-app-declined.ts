import { findCountyByCity } from '@/lib/california-cities';
import { buildIlsMifDedupeKey, isIlsServedCounty } from '@/lib/ils-mif-parse';

/**
 * Served counties (Sacramento) are never blocked by an older Northern decline mark.
 * Pass the member's county and city; the city is resolved to a county when county is blank.
 */
export function isServedCountyForDeclineExemption(county: unknown, city?: unknown): boolean {
  return isIlsServedCounty(county) || isIlsServedCounty(findCountyByCity(String(city ?? '').trim()));
}

/** Minimal shape of a Firestore QuerySnapshot we need (keeps this module testable). */
type SnapshotLike = {
  forEach(callback: (doc: { id: string; data(): any }) => void): unknown;
};

const sanitizeDedupeKey = (value: string) => value.replace(/[\/#?[\]]/g, '_').slice(0, 700);

/**
 * Keys that mark a member as declined: the doc id, the stored dedupeKey, and the key rebuilt
 * from identity fields. Used by Create Application (picker, load, refresh) so the rules stay in one place.
 */
export function buildDeclinedKeySet(snap: SnapshotLike): Set<string> {
  const keys = new Set<string>();
  snap.forEach((docSnap) => {
    keys.add(docSnap.id);
    const data = docSnap.data() || {};
    const fromFields = sanitizeDedupeKey(
      buildIlsMifDedupeKey({
        clientId2: String(data.clientId2 || ''),
        memberMrn: String(data.memberMrn || ''),
        memberMediCalNum: String(data.memberMediCalNum || ''),
        memberFirstName: String(data.memberFirstName || ''),
        memberLastName: String(data.memberLastName || ''),
        memberDob: String(data.memberDob || ''),
        memberAddress: '',
        memberZip: '',
        authorizationNumberT2038: '',
      })
    );
    if (fromFields) keys.add(fromFields);
    const dedupeKey = String(data.dedupeKey || '').trim();
    if (dedupeKey) keys.add(dedupeKey);
  });
  return keys;
}

/** Keys for members removed from the consolidator run (doc id + stored dedupeKey). */
export function buildRemovedKeySet(snap: SnapshotLike): Set<string> {
  const keys = new Set<string>();
  snap.forEach((docSnap) => {
    keys.add(docSnap.id);
    const dedupeKey = String(docSnap.data()?.dedupeKey || '').trim();
    if (dedupeKey) keys.add(dedupeKey);
  });
  return keys;
}
