// Drives an HFS mold check over the cases of the canon rule it takes over (mold-door-cases/*.json: file, code and message ids),
// typed by the canon's own fixture repository. Cases of different paths share one fixture app, so a run judges many at once.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { archFixture, ts, type FileMap } from './hfs-arch-fixture.mjs';
import { loadArchitectureConfig } from '../../runtime/scripts/hfs/architecture/config.mjs';
import { buildTypeScriptContext } from '../../runtime/scripts/hfs/architecture/typescript.mjs';
import type { ArchitectureViolation, CheckInput } from '../../runtime/scripts/hfs/architecture/hfs-graph.mjs';

export interface Case { rule: string; file: string | null; code: string; ids?: unknown[] | number; /** A file other cases import: it is laid down with every batch. */ shared?: boolean }

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TYPED = path.join(HERE, '../../../eslint-canon-be/fixtures/typed');

/** The canon's typed fixture repository; its `node_modules` stubs are placed at the app root, out of the judged side. */
function stubs(): FileMap {
  const files: FileMap = {};
  const read = (relative: string): void => {
    for (const entry of fs.readdirSync(path.join(TYPED, relative), { withFileTypes: true })) {
      const child = relative ? `${relative}/${entry.name}` : entry.name;
      if (entry.isDirectory()) read(child);
      else if (child.startsWith('node_modules/')) files[`../${child}`] = fs.readFileSync(path.join(TYPED, child), 'utf8');
      else if (/^(?:src|apps|packages|types)\//.test(child)) files[child] = fs.readFileSync(path.join(TYPED, child), 'utf8');
    }
  };
  read('');
  // Packages the canon's fixtures do not hold: one that re-exports another's classes, for the exotic spellings.
  const extra = JSON.parse(fs.readFileSync(path.join(HERE, 'mold-door-cases', 'stubs.json'), 'utf8')) as Record<string, string>;
  for (const [name, text] of Object.entries(extra)) files[`../node_modules/${name}`] = text;
  const tsconfig = JSON.parse(fs.readFileSync(path.join(TYPED, 'tsconfig.json'), 'utf8'));
  // The path aliases the cases write beyond the canon fixture's own.
  Object.assign(tsconfig.compilerOptions.paths, JSON.parse(fs.readFileSync(path.join(HERE, 'mold-door-cases', 'paths.json'), 'utf8')));
  files['tsconfig.json'] = JSON.stringify({ compilerOptions: tsconfig.compilerOptions, include: ['src/**/*', 'apps/**/*', 'types/**/*', 'packages/**/*'] });
  return files;
}

export interface Suite {
  /** The mold check under test, run on its own: the whole machine per batch of cases is too slow. */
  check: (input: CheckInput) => { violations: ArchitectureViolation[] };
  /** The finding code per canon rule. */
  codes: Readonly<Record<string, string>>;
  /** The message ids that stay in the lint rule (its logic half); a case with no other id is silent here. */
  logic?: Readonly<Record<string, readonly string[]>>;
  /** True for a case the lint rule keeps although its message id is shared with the mold half. */
  staysInLint?: (item: Case) => boolean;
  declaration: object;
  apps?: { name: string; kind: string }[];
}

export function cases(name: string): Case[] {
  return JSON.parse(fs.readFileSync(path.join(HERE, 'mold-door-cases', `${name}.json`), 'utf8')) as Case[];
}

/** Every case of `rule` is judged as the canon rule judged it: a finding of its code on the case file, or silence. */
export function judgeRule(t: TestContext, suite: Suite, all: readonly Case[], rule: string): void {
  const code = suite.codes[rule] as string;
  const base = stubs();
  const mine = all.filter((item) => item.rule === rule);
  assert.ok(mine.length, `no case of ${rule}`);
  const batches: Map<string, Case>[] = [];
  mine.forEach((item, index) => {
    const file = item.file ?? `src/modules/platform/case${index}/case.ts`;
    const alone = file in base;
    let batch = alone ? undefined : batches.find((entry) => !entry.has(file) && ![...entry.keys()].some((key) => key in base));
    if (!batch) batches.push(batch = new Map());
    batch.set(file, item);
  });
  const wrong: string[] = [];
  for (const batch of batches) {
    const files: FileMap = { ...base };
    for (const item of mine) if (item.shared) files[item.file as string] = item.code;
    for (const [file, item] of batch) files[file] = item.code;
    const root = archFixture(t, { files, declaration: suite.declaration, ...(suite.apps ? { apps: suite.apps } : {}) });
    const config = loadArchitectureConfig(root);
    const report = suite.check({ config, context: buildTypeScriptContext(config, ts) } as unknown as CheckInput);
    for (const [file, item] of batch) {
      const ids = Array.isArray(item.ids) ? item.ids.map(String) : item.ids === undefined ? [] : ['count'];
      const refused = item.ids !== undefined && !suite.staysInLint?.(item) && ids.some((id) => !suite.logic?.[rule]?.includes(id));
      const found = report.violations.filter((violation) => violation.ruleId === code && violation['mold'] === rule && violation.path === file);
      if (refused !== found.length > 0) wrong.push(`${refused ? 'MISSED' : 'FOUND'} ${file}\n${item.code.trim()}\n${found.map((violation) => violation.message).join('\n')}`);
    }
  }
  assert.equal(wrong.length, 0, `${wrong.length} of ${mine.length} cases of ${rule} differ:\n${wrong.map((entry) => entry.replace(/\n/g, ' | ').slice(0, 130) + ' || ' + entry.replace(/\n/g, ' | ').slice(-90)).join('\n')}`);
}
