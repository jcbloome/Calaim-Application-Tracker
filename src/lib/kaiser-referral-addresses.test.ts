import { strict as assert } from 'node:assert';
import {
  isUsableKaiserReferralAddress,
  resolveKaiserReferralCurrentLocation,
} from './kaiser-referral-addresses';

assert.equal(isUsableKaiserReferralAddress('CA'), false);
assert.equal(isUsableKaiserReferralAddress('Los Angeles, CA'), false);
assert.equal(
  isUsableKaiserReferralAddress('20801 Devonshire St, Los Angeles, CA 91311'),
  true
);

const alf = resolveKaiserReferralCurrentLocation({
  currentLocation: 'Assisted Living',
  currentLocationName: 'Chatsworth Commons Senior Living',
  currentAddress: '20801 Devonshire St',
  currentCity: 'Los Angeles',
  currentState: 'CA',
  currentZip: '91311',
  caspioRaw: {
    Name_Where_Residing: 'Chatsworth Commons Senior Living',
    Current_State: 'CA',
  },
});
assert.equal(alf.name, 'Chatsworth Commons Senior Living');
assert.equal(alf.address, '20801 Devonshire St, Los Angeles, CA 91311');

const caspioFull = resolveKaiserReferralCurrentLocation({
  Current_Address: '100 Main St',
  Current_City: 'Chatsworth',
  Current_State: 'CA',
  Current_Zip: '91311',
  currentAddress: '20801 Devonshire St',
  currentCity: 'Los Angeles',
  currentState: 'CA',
  currentZip: '91311',
});
assert.equal(caspioFull.address, '100 Main St, Chatsworth, CA 91311');

console.log('kaiser-referral-addresses tests passed');
