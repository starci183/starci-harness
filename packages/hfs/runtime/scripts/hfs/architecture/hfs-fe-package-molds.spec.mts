// proves: FE_STACK_FORBIDDEN, FE_ENV_OWNER, FE_TRANSPORT_OWNER, FE_CLIENT_BOUNDARY, FE_SERVER_ACTION_FORBIDDEN
// The molds over the root packages answer as the front-end canon's config of the root packages did: test/helpers/fe-mold/fe-packages.cases.json
// holds, per file, the lint rules that config reported there (a run of the canon over every case of the mold specs).
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { archFixture, runArch, type FileMap } from '../../../../test/helpers/hfs-arch-fixture.mjs';

const read = <T,>(name: string): T => JSON.parse(fs.readFileSync(new URL(`../../../../test/helpers/fe-mold/${name}`, import.meta.url), 'utf8')) as T;

/** The check that took over each lint rule. */
const CHECK_OF: Record<string, string> = {
  'use-client-only-at-boundary': 'feClientMark', 'client-no-server-import': 'feClientImport', 'server-module-marks-server-only': 'feServerMark',
  'web-storage-only-in-modules': 'feWebStorage', 'no-server-action': 'serverActions', 'fe-stack-import': 'feStackImport', 'no-env-outside-config': 'feEnvOwner',
  'fetch-only-in-api-client': 'feWireOwner', 'no-second-i18n-stack': 'feSecondI18nStack', 'i18n-stack-in-one-module': 'feI18nModule',
  'page-exports-metadata': 'fePageMetadata', 'hooks-folder-holds-hooks-only': 'feHooksMold', 'class-names-in-colocated-file': 'feClassNamesFile', 'base-import-pair': 'feBaseImportPair',
  'surface-folder-two-files-only': 'feSurfaceFolder', 'no-helper-folder-in-components': 'feHelperFolder', 'monorepo-tier-belongs-to-its-side': 'feTierSide', 'route-tree-holds-routes-only': 'feRouteTree', 'export-matches-folder': 'feFolderExport', 'source-tier-marker-matches-folder': 'feTierMarker', 'route-slot-fixed-name': 'feRouteSlotName',
  'navigation-from-intl': 'feNavigation', 'next-font-owner': 'feFontOwner', 'swr-only-in-family': 'feSwrOwner',
};
const MOLD_CHECKS = new Set(Object.values(CHECK_OF));

test('the molds judge the root packages where the front-end lint did', (t) => {
  const cases = read<{ file: string; code: string; red: string[] }[]>('fe-packages.cases.json');
  const files: FileMap = Object.fromEntries(Object.entries(read<Record<string, string>>('support.json')).filter(([file]) => file.startsWith('../node_modules/')));
  Object.assign(files, {
    '../package.json': JSON.stringify({ name: 'fixture', private: true, workspaces: ['packages/*'] }),
    '../ext/manifest.json': JSON.stringify({ schema: 'starci/project-ext', api: 1, packages: { 'packages/tools': { closed: false, slots: [{ id: 'views', path: 'src/views/**', lint: 'fe', coverage: { none: 'front-end views of the package' } }] } } }),
    '../packages/tools/package.json': JSON.stringify({ name: '@fixture/tools', version: '0.1.0', private: true }),
    '../packages/tools/tsconfig.json': JSON.stringify({ compilerOptions: { target: 'ES2022', module: 'ESNext', moduleResolution: 'Bundler', jsx: 'preserve', strict: true, noEmit: true, types: [], lib: ['ES2022', 'DOM'] }, include: ['src/**/*'] }),
    'tsconfig.json': JSON.stringify({ compilerOptions: { module: 'ESNext', moduleResolution: 'Bundler', jsx: 'preserve', strict: true, noEmit: true, types: [] }, include: ['apps/**/*'] }),
    'apps/web/src/modules/utils/index.ts': 'export const one = 1\n',
  });
  for (const item of cases) files[`../${item.file}`] = item.code;
  const root = archFixture(t, { profile: 'fe', files, apps: [{ name: 'web', kind: 'next' }, { name: 'admin', kind: 'next' }], declaration: { grammar: 'core' } });
  const report = runArch(root);
  assert.ok(report.coverage && 'hfsMachine' in report.coverage, `the machine did not run: ${report.errors.map((error) => error.message).join('; ')}`);
  const found = new Map<string, Set<string>>();
  for (const violation of report.violations) {
    if (!('check' in violation) || !violation.path?.startsWith('../') || !MOLD_CHECKS.has(violation.check as string)) continue;
    found.set(violation.path.slice(3), (found.get(violation.path.slice(3)) ?? new Set()).add(violation.check as string));
  }
  const wrong = cases.flatMap((item) => {
    const expected = [...new Set(item.red.map((rule) => CHECK_OF[rule] ?? rule))].sort().join();
    const actual = [...(found.get(item.file) ?? [])].sort().join();
    return expected === actual ? [] : [`${path.posix.basename(item.file)} ${item.file.split('/')[3]} canon[${expected}] hfs[${actual}] ${JSON.stringify(item.code).slice(0, 110)}`];
  });
  assert.deepEqual(wrong.slice(0, 25), [], `${wrong.length} of ${cases.length} files differ`);
});
