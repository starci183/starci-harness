// proves: FE_HOOKS_ARE_HOOKS, FE_CLIENT_BOUNDARY, FE_STORAGE_OUTSIDE_MODULES, FE_COMPONENT_API, FE_I18N_NAVIGATION, FE_SERVER_ONLY_MARK, FE_PAGE_METADATA_MISSING
// The mold cases that rest on other files of an app (test/helpers/fe-mold/fe-project.cases.json: one app per entry, the file at `path`
// written from each case), judged by the machine.
import fs from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { withKeptCompilerLibraries } from '../typescript-programs.mjs';
import { archFixture, runArch } from '../../../../test/helpers/hfs-arch-fixture.mjs';

interface Project {
  sides: { apps: { name: string; kind: string }[] } & Record<string, unknown>;
  path: string;
  files: Record<string, string>;
  cases: { rule: string; code: string; errors: number }[];
}

/** The check that judges each rule. */
const CHECK_OF: Record<string, string> = {
  'hooks-folder-holds-hooks-only': 'feHooksMold', 'use-client-only-at-boundary': 'feClientMark', 'web-storage-only-in-modules': 'feWebStorage',
  'base-import-pair': 'feBaseImportPair', 'navigation-from-intl': 'feNavigation', 'server-module-marks-server-only': 'feServerMark',
  'page-exports-metadata': 'fePageMetadata',
};

test('the molds answer every case that rests on other files of an app', (t) => {
  const projects = JSON.parse(fs.readFileSync(new URL('../../../../test/helpers/fe-mold/fe-project.cases.json', import.meta.url), 'utf8')) as Project[];
  const wrong: string[] = [];
  for (const { sides: { apps, ...declaration }, path, files, cases } of projects) {
    // The compiler's library files are parsed once for the cases of an app; each case is still a check of its own.
    withKeptCompilerLibraries(() => {
      for (const item of cases) {
        const root = archFixture(t, { profile: 'fe', files: { ...files, [path]: item.code }, apps, declaration });
        const report = runArch(root);
        assert.ok(report.coverage && 'hfsMachine' in report.coverage, `the machine did not run: ${report.errors.map((error) => error.message).join('; ')}`);
        const found = report.violations.filter((violation) => violation.path === path && 'check' in violation && violation.check === CHECK_OF[item.rule]);
        if (item.errors ? found.length < item.errors : found.length > 0) wrong.push(`${item.rule} ${found.length}/${item.errors} ${path} ${JSON.stringify(item.code).slice(0, 150)}`);
      }
    });
  }
  assert.deepEqual(wrong, [], `${wrong.length} cases differ`);
});
