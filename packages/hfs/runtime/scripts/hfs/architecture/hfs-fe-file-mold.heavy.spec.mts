// proves: FE_SOURCE_FORM
import test from 'node:test';
import { assertMoldCases } from '../../../../test/helpers/fe-mold-fixture.mjs';

/** One check per rule of the file mold. */
const CHECKS: Record<string, string> = {
  'surface-folder-two-files-only': 'feSurfaceFolder',
  'no-helper-folder-in-components': 'feHelperFolder',
  'monorepo-tier-belongs-to-its-side': 'feTierSide',
  'route-tree-holds-routes-only': 'feRouteTree',
  'export-matches-folder': 'feFolderExport',
  'source-tier-marker-matches-folder': 'feTierMarker',
  'route-slot-fixed-name': 'feRouteSlotName',
  'no-shape-record-import': 'feShapeImport',
};

test('the file mold answers every case of the layout rules', (t) => assertMoldCases(t, 'fe-file-mold', (rule) => CHECKS[rule] as string));
