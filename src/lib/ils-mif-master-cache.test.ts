import assert from 'node:assert/strict';
import { invalidateIlsMifMasterCache, loadIlsMifMasterRowsCached } from './ils-mif-master-cache';
import type { IlsMifMasterRow } from './ils-mif-parse';

async function main() {
  let loads = 0;
  const load = async () => {
    loads += 1;
    return [{ rowId: `r${loads}` }] as unknown as IlsMifMasterRow[];
  };

  // Concurrent lookups share one read.
  const [a, b] = await Promise.all([loadIlsMifMasterRowsCached(load), loadIlsMifMasterRowsCached(load)]);
  assert.equal(loads, 1);
  assert.equal(a, b);

  // Later lookups reuse it until something writes to the master list.
  await loadIlsMifMasterRowsCached(load);
  assert.equal(loads, 1);
  invalidateIlsMifMasterCache();
  const afterWrite = await loadIlsMifMasterRowsCached(load);
  assert.equal(loads, 2);
  assert.equal(afterWrite[0].rowId, 'r2');

  await loadIlsMifMasterRowsCached(load, { fresh: true });
  assert.equal(loads, 3);

  // A failed read is not cached.
  invalidateIlsMifMasterCache();
  await assert.rejects(loadIlsMifMasterRowsCached(async () => Promise.reject(new Error('offline'))));
  await loadIlsMifMasterRowsCached(load);
  assert.equal(loads, 4);

  console.log('ils mif master cache ok');
}

void main();
