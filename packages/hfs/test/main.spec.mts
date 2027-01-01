// The clean-install proof of @starci/hfs (scripts/gates/package-clean-test.mjs runs `npm test` in a copy of this folder with
// nothing installed): the CLI's whole static module graph loads from the published folders alone - hfs declares no
// dependency, so any bare import here would fail - and a call with no verb prints the usage and refuses with exit 2.
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { USAGE, findingText, main, VERBS } from '../src/main.mjs';

test('the published entry ships every sibling module it loads, including worker-only imports', () => {
  const published = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).files as string[];
  const shipped = (file: string): boolean => published.some((entry) => entry === file || (entry.endsWith('/**') && file.startsWith(entry.slice(0, -2))));
  const modules = new Set(['src/main.mjs']);
  for (const name of modules) {
    const text = fs.readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
    for (const match of text.matchAll(/(?:from\s+|import\s*\(\s*|import\s+)['"](\.\.?\/[a-z0-9./-]+\.mjs)['"]/gu)) modules.add(path.posix.join(path.posix.dirname(name), match[1]!));
  }
  assert.ok(modules.size > 1);
  assert.deepEqual([...modules].filter(name => !shipped(name)), []);
});

test('the app implementation loads with no installed dependency and refuses a missing verb with its usage', async () => {
  let err = '';
  const code = await main([], { stdout: () => {}, stderr: (s) => { err += s; } });
  assert.equal(code, 2);
  assert.match(err, /^starci app check /m);
  assert.match(err, /^starci app scaffold <name>/m);
  assert.match(err, /^starci app secret list/m);
  assert.match(err, /^starci app coverage merge --out <lcov>/m);
  assert.deepEqual(VERBS, ['scaffold', 'add', 'check', 'stack', 'world', 'desktop', 'release', 'slot', 'emit', 'secret', 'ci', 'db', 'data', 'coverage', 'audit', 'draw', 'artifact']);
  assert.match(err, /^starci app desktop build /m);
});

test('global options use cwd', async (t) => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'starci-app-main-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const wanted = path.join(base, 'app');
  fs.mkdirSync(wanted);
  let call: { argv: string[]; cwd: string } | undefined;
  const stackMain = async (argv: string[], io: { cwd: string }) => { call = { argv, cwd: io.cwd }; return 0; };
  assert.equal(await main(['world', 'status', '--cwd', 'app'], { cwd: base, stackMain }), 0);
  assert.deepEqual(call, { argv: ['status'], cwd: wanted });
});

test('world refuses with exit 2 and an install hint when the app has no test-world package', async (t) => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'starci-app-stack-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  let err = '';
  const code = await main(['world', 'status'], { cwd, stdout: () => {}, stderr: (text) => { err += text; } });
  assert.equal(code, 2);
  assert.match(err, /needs @starci\/test-world installed in the app/);
});

/** Runs `starci app <argv>` in a fresh folder; returns { code, out, err }. */
async function app(t: TestContext, argv: string[]) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'starci-app-flags-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  let out = '';
  let err = '';
  const code = await main(argv, { cwd, stdout: (text) => { out += text; }, stderr: (text) => { err += text; } });
  return { code, out, err };
}

test('the shared parser refuses a flag of another verb and a value flag that would swallow the next flag', async (t) => {
  for (const [argv, message] of [
    [['check', '--event', 'x'], 'starci app check takes no --event'],
    [['emit', '--json'], 'starci app emit takes no --json'],
    [['slot', 'be/x.ts', '--full'], 'unknown flag --full'],
    [['scaffold', 'shop', '--inject', 'A=b'], 'starci app scaffold takes no --inject'],
    [['add', 'job', 'x', '--inject', 'A=b'], 'starci app add job takes no --inject; only add service does'],
    [['add', 'image', '--event', 'x'], 'starci app add image takes no --event'],
    [['add', 'spec', 'be/x.service.ts', '--inject', 'A=b'], 'starci app add spec takes no --inject; only add service does'],
    [['add', 'service', 'be/x', 'y', '--form'], 'starci app add service takes no --form'],
    [['check', '--staged', '--json'], 'starci app check --staged is the guard of the staged files alone and takes no --json'],
    [['check', '--staged', '--shard', '1/2', '--gate', 'hfs'], 'starci app check --staged is the guard of the staged files alone and takes no --shard, --gate'],
    [['check', '--bogus'], 'unknown flag --bogus'],
    [['check', '--fast'], 'unknown flag --fast'],
    [['check', '--fresh'], 'unknown flag --fresh'],
    [['check', '--coverage-from', '--json'], '--coverage-from needs a value'],
    [['add', 'job', 'x', '--event', '--from', 'y'], '--event needs a value'],
    [['check', '--coverage-from', 'a', '--coverage-from=b'], '--coverage-from may be given only once'],
  ] as Array<[string[], string]>) {
    const run = await app(t, argv);
    assert.equal(run.code, 2, argv.join(' '));
    assert.ok(run.err.startsWith(`starci app: ${message}\n`), `${argv.join(' ')}: ${run.err.split('\n')[0]}`);
  }
});

/** The flag lists a verb's parser table may carry. */
interface FlagsSpec { boolean?: readonly string[]; value?: readonly string[]; list?: readonly string[] }

// CONTRIBUTING.md: the actions behind `starci app`; cli/src/command/check/registry.test.ts holds the commands themselves.
test('no verb, action or flag is named after migrating or syncing code; the named ones change no code', () => {
  const NOT_CODE = {
    'db migrate': 'a database',
    'data sync': 'seed data',
    'ci var sync': 'the variables of a GitHub repository',
  };
  const names = USAGE.split('\n').filter((text) => text.startsWith('starci app ')).flatMap((text) => {
    const words = text.slice('starci app '.length).split(' ');
    const end = words.findIndex((word) => !/^[a-z][a-z-]*$/.test(word));
    const action = words.slice(0, end < 0 ? words.length : end).join(' ');
    return [action, ...[...text.matchAll(/--[a-z][a-z-]*/g)].map((match) => `${action} ${match[0]}`)];
  });
  const named = [...new Set(names.filter((name) => /(?:^|[ -])(?:migrate|sync)(?=$|[ -])/.test(name.includes(' --') ? name.slice(name.indexOf(' --') + 1) : name)))];
  assert.deepEqual(named.sort(), Object.keys(NOT_CODE).sort());
});

test('--help after a verb prints the lines of that verb alone; an unknown verb gets them all', async (t) => {
  const world = await app(t, ['world', '--help']);
  assert.match(world.out, /^starci test world <up\|down\|status> .*\nevery verb: .*\n$/);
  const release = await app(t, ['release', 'push', '--help']);
  assert.ok(release.out.trimEnd().split('\n').slice(0, -1).every((text) => text.startsWith('starci app release ')), release.out);
  assert.equal((await app(t, ['nope', '--help'])).out, (await app(t, ['--help'])).out);
});

test('the usage is generated from the parser tables: every flag every verb parses appears on that verb\'s lines', async (t) => {
  const { out } = await app(t, ['--help']);
  const { FLAGS: STACK_FLAGS, ACTIONS: STACK_ACTIONS } = await import('../stack/cli.mjs');
  const { RELEASE_CHECK_FLAGS, RELEASE_FLAGS } = await import('../release/index.mjs');
  const { SECRET_FLAGS } = await import('../runtime/scripts/hfs/secret/secret.mjs');
  const { COMMANDS: CI_COMMANDS } = await import('../ci/cli.mjs');
  const { LOCAL_FLAGS } = await import('../ci/local.mjs');
  const { BASELINE_OPTIONS } = await import('../runtime/scripts/hfs/database/db-baseline-verb.mjs');
  const { RESTAMP_OPTIONS } = await import('../runtime/scripts/hfs/database/db-restamp-verb.mjs');
  const db = Object.fromEntries(await Promise.all(['migrate', 'post-cutover', 'dump', 'new', 'drift'].map(async (verb: string): Promise<[string, FlagsSpec]> => [verb, (await import(`../db/${verb}.mjs`)).SPEC])));
  const flagsOfSpec = (spec: FlagsSpec) => [...(spec.boolean ?? []), ...(spec.value ?? []), ...(spec.list ?? [])];
  const lines = (prefix: string) => out.split('\n').filter((text) => text.startsWith(`starci app ${prefix} `) || text === `starci app ${prefix}`);
  const expect = (prefix: string, flags: readonly string[]) => {
    const text = lines(prefix).join('\n');
    assert.ok(text, `no usage line for starci app ${prefix}`);
    for (const flag of flags.filter((name: string) => name !== '--cwd')) assert.ok(text.includes(`[${flag}]`) || text.includes(`[${flag} `), `starci app ${prefix} usage lacks ${flag}`);
  };
  assert.deepEqual(new Set(Object.keys(STACK_FLAGS)), new Set(STACK_ACTIONS), 'every stack action declares its flags');
  for (const action of STACK_ACTIONS) expect(`stack ${action}`, [...STACK_FLAGS[action], '--json']);
  for (const [action, spec] of Object.entries(RELEASE_FLAGS)) expect(`release ${action}`, flagsOfSpec(spec));
  expect('check --release', flagsOfSpec(RELEASE_CHECK_FLAGS));
  for (const flag of flagsOfSpec(SECRET_FLAGS).filter((name) => name !== '--cwd')) assert.ok(lines('secret').some((text) => text.includes(`${flag} `) || text.includes(`${flag}]`)), `secret usage lacks ${flag}`);
  for (const [command, options] of Object.entries(CI_COMMANDS)) expect(`ci ${command}`, options.map((name) => `--${name}`));
  expect('ci local', flagsOfSpec(LOCAL_FLAGS));
  for (const [verb, names] of [['baseline', BASELINE_OPTIONS], ['restamp', RESTAMP_OPTIONS]] as Array<[string, readonly string[]]>) expect(`db ${verb}`, names.map((name: string) => `--${name}`));
  for (const [verb, spec] of Object.entries(db)) expect(`db ${verb}`, flagsOfSpec(spec));
  expect('check', ['--gate', '--side', '--fix', '--out', '--coverage-from', '--shard', '--json', '--staged']);
  // The canonical spellings are on the usage lines.
  for (const line of ['starci app slot <path> [--json]', 'starci test world <up|down|status>', 'starci app add service <dir> <name> [--inject <binding>]...', 'starci app add spec <file>.service.ts', 'starci app add image',
    'starci app check [--staged]']) assert.ok(out.includes(line), line);
  assert.match(out, /^starci app check .*\[--fix\] .*\[--side be\|fe\|packages\] \[--out <path>\]/m);
  assert.match(out, /^starci app scaffold <name> \[--registry-visibility public\|private\] \[--without <be\|fe\|packages>\[,\.\.\.\]\] \[--contract graphql\|rest\] \[--base-port <port>\]$/m);
  assert.doesNotMatch(out, /app (hygiene|explain|new|sonar)\b|--plan|--write|--check\b|--into\b(?!-)|--report|app stack <up/, 'the usage lists no old spelling');
});

test('no template names an app command that does not exist', () => {
  const folder = fileURLToPath(new URL('../templates/', import.meta.url));
  const named = fs.readdirSync(folder, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).flatMap((entry) => {
    const text = fs.readFileSync(path.join(entry.parentPath, entry.name), 'utf8').replaceAll('{{appBinary}}', 'starci app');
    return [...text.matchAll(/\bstarci app ([a-z][a-z-]*)/g)].map(([, verb = '']) => ({ file: entry.name, verb }));
  });
  assert.ok(named.length > 0);
  // These are commands of the CLI alone (cli/src/command/app/).
  const known = [...VERBS, 'push', 'master-plan', 'images'];
  assert.deepEqual(named.filter(({ verb }) => !known.includes(verb)), []);
});

test('the scaffold hint and the managed scripts name commands that exist', async () => {
  const source = fs.readFileSync(new URL('../src/main.mjs', import.meta.url), 'utf8');
  assert.match(source, /next: npm ci \(the lockfile/);
  const { ACTIONS: STACK_ACTIONS } = await import('../stack/cli.mjs');
  const scripts = fs.readFileSync(new URL('../templates/app/package-scripts/package.json', import.meta.url), 'utf8');
  // The template names the binary through {{appBinary}}, which renders as `starci app`.
  const calls = [...scripts.replaceAll('{{appBinary}}', 'starci app').matchAll(/"starci app ([a-z-]+)((?: [a-z-]+)*)"/g)];
  assert.ok(calls.length > 0);
  for (const [, verb = '', rest = ''] of calls) {
    assert.ok(VERBS.includes(verb), `starci app ${verb}`);
    if (verb === 'stack') assert.ok((STACK_ACTIONS as readonly string[]).includes(rest.trim().split(' ')[0] as string), `starci app stack${rest} names no action`);
    if (verb === 'world') assert.ok(['up', 'down', 'status'].includes(rest.trim().split(' ')[0] as string), `starci test world${rest} names no action`);
  }
});

test('the text report says where a linter finding is, and leaves a check finding, which names its own file, as it is', () => {
  const finding = { engine: 'eslint', path: 'fe/apps/web/src/app/page.tsx', line: 7, message: 'no such token' };
  assert.equal(findingText(finding), 'fe/apps/web/src/app/page.tsx:7: no such token');
  assert.equal(findingText({ ...finding, engine: 'stylelint', line: null }), 'fe/apps/web/src/app/page.tsx: no such token');
  assert.equal(findingText({ path: 'hfs.json', message: 'hfs.json: no apps' }), 'hfs.json: no apps');
});
