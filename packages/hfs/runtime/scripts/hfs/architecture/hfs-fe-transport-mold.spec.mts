// proves: FE_TRANSPORT_OWNER
import test from 'node:test';
import { assertMoldCases } from '../../../../test/helpers/fe-mold-fixture.mjs';

test('the transport mold answers every case of fetch-only-in-api-client', (t) => assertMoldCases(t, 'fe-transport-mold', () => 'feWireOwner', { renames: true }));
