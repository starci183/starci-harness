// proves: FE_SWR_OUTSIDE_FAMILY
import test from 'node:test';
import { assertMoldCases } from '../../../../test/helpers/fe-mold-fixture.mjs';

test('the SWR mold answers every case of swr-only-in-family', (t) => assertMoldCases(t, 'fe-swr-mold', () => 'feSwrOwner', { renames: true }));
