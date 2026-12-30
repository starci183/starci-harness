// proves: FE_ENV_OWNER
import test from 'node:test';
import { assertMoldCases } from '../../../../test/helpers/fe-mold-fixture.mjs';

test('the env owner mold answers every case of no-env-outside-config', (t) => assertMoldCases(t, 'fe-env-mold', () => 'feEnvOwner', { renames: true }));
