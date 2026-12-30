// proves: FE_CLIENT_BOUNDARY, FE_CLIENT_SERVER_IMPORT, FE_SERVER_ONLY_MARK, FE_STORAGE_OUTSIDE_MODULES
import test from 'node:test';
import { assertMoldCases } from '../../../../test/helpers/fe-mold-fixture.mjs';

const CHECKS: Record<string, string> = {
  'no-server-action': 'serverActions', 'use-client-only-at-boundary': 'feClientMark', 'client-no-server-import': 'feClientImport',
  'server-module-marks-server-only': 'feServerMark', 'web-storage-only-in-modules': 'feWebStorage',
};

test('the client boundary molds answer every case of the client boundary rules', (t) => assertMoldCases(t, 'fe-boundary-mold', (rule) => CHECKS[rule] as string));
