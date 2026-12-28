// The cases of a front-end mold spec (helpers/fe-mold/<name>.cases.json: the valid and invalid cases of the lint rules the mold
// replaces) judged by the machine over hermetic apps. Cases whose files do not collide share one app, so a run stays short.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import { archFixture, runArch, type FileMap } from './hfs-arch-fixture.mjs';

type Check = string | { check: string; message: RegExp };
interface Case { path: string; code: string; apps: string[]; packages: boolean; errors?: number }
interface Rule { rule: string; valid: Case[]; invalid: Case[] }

const read = <T,>(name: string): T => JSON.parse(fs.readFileSync(new URL(`./fe-mold/${name}`, import.meta.url), 'utf8')) as T;
const PACKAGES = ['repo.packages', 'fe.package.ui', 'fe.package.api', 'fe.package.i18n'];
const TSCONFIG = `${JSON.stringify({
  compilerOptions: { target: 'ES2022', module: 'ESNext', moduleResolution: 'Bundler', jsx: 'preserve', allowJs: true, strict: true, noEmit: true, types: [], lib: ['ES2022', 'DOM'] },
  include: ['src/**/*', 'apps/**/*', 'packages/**/*', 'scripts/**/*'],
})}\n`;

interface Placed extends Case { rule: string; invalid: boolean }
interface Bucket { apps: string[]; packages: boolean; cases: Map<string, Placed> }

/** A second copy of a path: a sibling instance of the same slot, so cases of one path still share an app. Null where the name is fixed. */
function sibling(file: string, n: number): string | null {
  const instance = /^(.*\/[A-Z][A-Za-z0-9]*)(\/[^/]+)$/.exec(file);
  if (instance) return `${instance[1]}${n}${instance[2]}`;
  const named = /^(apps\/[^/]+\/src\/(?:hooks|modules)\/.+\/(?!index\.)[^/.]+)(\.tsx?)$/.exec(file);
  // The number goes before the suffix a hook family fixes (`useXSwr`, `useXForm`).
  return named ? `${(named[1] as string).replace(/(Swr|Form)?$/, (suffix) => `${n}${suffix}`)}${named[2]}` : null;
}

/** TypeScript takes one file of `a.ts` and `a.tsx`, so two cases never share a stem. */
const stem = (file: string): string => file.replace(/\.tsx?$/, '');

function bucketsOf(rules: Rule[], renames: boolean): Bucket[] {
  const buckets: Bucket[] = [];
  for (const { rule, valid, invalid } of rules) {
    for (const item of [...valid.map((c) => ({ ...c, rule, invalid: false })), ...invalid.map((c) => ({ ...c, rule, invalid: true }))]) {
      const fits = (bucket: Bucket, file: string): boolean => bucket.packages === item.packages && bucket.apps.join() === item.apps.join() && ![...bucket.cases.keys()].some((other) => stem(other) === stem(file));
      let file = item.path;
      let bucket = buckets.find((entry) => fits(entry, file));
      for (let n = 2; !bucket && renames && n < 40; n += 1) {
        const other = sibling(item.path, n);
        if (other === null) break;
        bucket = buckets.find((entry) => fits(entry, other));
        if (bucket) file = other;
      }
      if (!bucket) buckets.push((bucket = { apps: item.apps, packages: item.packages, cases: new Map() }));
      bucket.cases.set(file, item);
    }
  }
  return buckets;
}

/**
 * Judges every case of `<name>.cases.json` with the machine check `checkOf(rule)` and fails with the list of cases it answers
 * otherwise: an invalid case with fewer findings than the lint rule's errors, a valid case with any.
 */
export function assertMoldCases(t: Pick<TestContext, 'after'>, name: string, checkOf: (rule: string) => Check, { renames = false } = {}): void {
  const support = read<FileMap>('support.json');
  const wrong: string[] = [];
  let judged = 0;
  for (const bucket of bucketsOf(read<Rule[]>(`${name}.cases.json`), renames)) {
    const files: FileMap = { ...support, 'tsconfig.json': TSCONFIG };
    // Each case is a module, as a source file of an app is: script files would share one global scope.
    for (const [file, item] of bucket.cases) files[file] = /^(?:import|export)\b/m.test(item.code) ? item.code : `${item.code}\nexport {}`;
    const root = archFixture(t, { profile: 'fe', files, apps: bucket.apps.map((app) => ({ name: app, kind: 'next' })), declaration: bucket.packages ? { optionalSlots: PACKAGES, grammar: 'core' } : {} });
    const report = runArch(root);
    assert.ok(report.coverage && 'hfsMachine' in report.coverage, `the machine did not run: ${report.errors.map((error) => `${error.ruleId} ${error.message}`).join('; ')}`);
    for (const [file, item] of bucket.cases) {
      judged += 1;
      const wanted = checkOf(item.rule);
      const { check, message } = typeof wanted === 'string' ? { check: wanted, message: null } : wanted;
      const found = report.violations.filter((violation) => violation.path === file && 'check' in violation && violation.check === check && (message === null || message.test(violation.message)));
      if (item.invalid ? found.length < (item.errors ?? 1) : found.length > 0) {
        wrong.push(`${item.rule} ${item.invalid ? `invalid (${found.length}/${item.errors})` : 'valid'} ${file} [${bucket.apps.join()}] ${JSON.stringify(item.code).slice(0, 160)}`);
      }
    }
  }
  assert.ok(judged > 0, 'no case was judged');
  assert.deepEqual(wrong, [], `${wrong.length} of ${judged} cases differ`);
}
