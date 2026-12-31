// node-test.mts - the package's spec run: `node --test` over the patterns it is given, as many spec processes at once as the harness's heavy governor
// admitted the run with (STARCI_TEST_WORKERS, cli/src/shared/heavy/child.ts), each under the worker heap cap (STARCI_WORKER_HEAP_MB). Unbounded,
// `node --test` starts the cores less one at once whatever the pool planned, and on a busy host the run outgrows its plan: a spec's git or sh child then
// fails to commit memory (STATUS_COMMITMENT_LIMIT) and an unrelated spec goes red. With neither variable set (CI, a plain run) node's own defaults hold.
// The specs run without the caller's repository-local git variables (withoutGitLocalEnv): a fixture repository is judged by its own config, never by a
// GIT_DIR a hook exported or the GIT_CONFIG_PARAMETERS a terminal set (`safe.bareRepository=explicit` there makes every git run inside a fixture's
// bare remote die with exit 128).
// Nothing may hang the run: `--test-timeout` fails a test that outlives STARCI_TEST_TIMEOUT_MS (default 10 minutes, the longest legitimate spec is a
// real Jest run) and `--test-force-exit` ends a spec process whose tests are done but whose event loop is held open (a child, a socket, a timer left
// running). Without them `node --test` waits for such a process for ever.
// A process ended that way must not lose the last tests of its file: spec-end.mts, which spec-temp.mts loads, writes the results at once and turns a file that ended early
// red, and a file this run was given that never came to its end is red here (SPEC_NOT_ENDED), whatever node itself says of the run.
// A spec process that does not end is named and ended while the run goes on, and the run is red (SPEC_HUNG, spec-watch.mts).
// `--group light|heavy` takes one of the two groups of the files the patterns name and `--shard 2/4` one part of that (shard.mts): CI runs the parts of each group on machines of their own.
// STARCI_SPEC_SECONDS names a file that takes the seconds of each file of the run: CI hands it on for each part, and test/heavy-seconds.json is written from it.
// The run has one temporary folder of its own, removed when it ends (.github/scripts/spec-temp.mts).
import { spawn } from 'node:child_process';
import { existsSync, globSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { groupOf, parseShard, shardOf } from './shard.mjs';
import { limitsOf, recordsOf, watchSpecs } from './spec-watch.mjs';
import { withoutGitLocalEnv } from '../runtime/scripts/lib/git.mjs';

const workers = Number(process.env.STARCI_TEST_WORKERS);
const heapMb = Number(process.env.STARCI_WORKER_HEAP_MB);
const inherited = process.env.NODE_OPTIONS ?? '';
const base = withoutGitLocalEnv(process.env);
const env = heapMb > 0 ? { ...base, NODE_OPTIONS: `${inherited.replaceAll(/--max-old-space-size=\d+/gu, '').trim()} --max-old-space-size=${String(heapMb)}`.trim() } : base;
const concurrency = Number.isInteger(workers) && workers > 0 ? [`--test-concurrency=${String(workers)}`] : [];
const timeoutMs = Number(process.env.STARCI_TEST_TIMEOUT_MS);
const timeout = Number.isInteger(timeoutMs) && timeoutMs > 0 ? timeoutMs : 600_000;
const { values, positionals, tokens } = parseArgs({ options: { group: { type: 'string' }, shard: { type: 'string' } }, allowPositionals: true, strict: false, tokens: true });
if (values.group !== undefined && values.group !== 'light' && values.group !== 'heavy') throw new Error(`--group is light or heavy; got ${String(values.group)}`);
/** The files a pattern names; what a package installs and what it renders into an app hold no spec of its own. */
const named = positionals.flatMap((pattern) => globSync(pattern.replaceAll('\\', '/'), { exclude: (name) => name === 'node_modules' || name === 'templates' })).map((file) => file.replaceAll('\\', '/'));
const group = values.group === undefined ? named : groupOf(named, values.group);
/** What each heavy file took in CI. A light file has no entry, so light ones are dealt out evenly. */
const seconds = (): Record<string, number> => JSON.parse(readFileSync(new URL('../test/heavy-seconds.json', import.meta.url), 'utf8')) as Record<string, number>;
const chosen = typeof values.shard === 'string' ? shardOf(group, seconds(), parseShard(values.shard)) : group;
const asked = [...tokens.flatMap((token) => (token.kind === 'option' && token.name !== 'group' && token.name !== 'shard' ? [token.rawName + (token.value === undefined ? '' : `=${token.value}`)] : [])), ...(chosen.length === named.length ? positionals : chosen)];
// Node runs every test file it can find when it is given none: a part that names no file is refused before that.
if (chosen.length === 0) {
  process.stderr.write(`SPEC_NOT_ENDED: no spec file matches ${process.argv.slice(2).join(' ')}\n`);
  process.exit(1);
}
const folder = mkdtempSync(path.join(tmpdir(), 'spec-ends-'));
const ends = path.join(folder, 'ends');
const run = spawn(process.execPath, ['--import', new URL('../../../.github/scripts/spec-temp.mts', import.meta.url).href, '--test', `--test-timeout=${String(timeout)}`, '--test-force-exit', ...concurrency, ...asked], { stdio: 'inherit', env: { ...env, STARCI_SPEC_ENDS: ends } });
// A run that could not start has no process to watch and ends red.
const watch = run.pid === undefined ? undefined : watchSpecs(ends, run.pid, limitsOf(process.env));
const status = await new Promise<number | null>((resolve) => {
  run.once('error', () => resolve(null));
  run.once('exit', resolve);
});
const hung = watch?.stop() ?? 0;
const records = recordsOf(existsSync(ends) ? readFileSync(ends, 'utf8') : '');
const ended = new Set(records.flatMap((record) => (record.ended === undefined ? [] : [record.file])));
rmSync(folder, { recursive: true, force: true });
const files = chosen.map((file) => realpathSync(file));
if (process.env.STARCI_SPEC_SECONDS) {
  const took = new Map(records.flatMap(({ file, started, ended: end }) => (end === undefined ? [] : [[file, Math.round((end - started) / 1000)] as const])));
  writeFileSync(process.env.STARCI_SPEC_SECONDS, JSON.stringify(Object.fromEntries(chosen.flatMap((name, at) => { const s = took.get(files[at] as string); return s === undefined ? [] : [[name, s]]; })), null, 2));
}
const lost = files.filter((file) => !ended.has(file));
for (const file of lost) process.stderr.write(`SPEC_NOT_ENDED ${file}: the run has no word from the end of this file, so what it reports of it may be incomplete\n`);
process.exit(status !== 0 ? (status ?? 1) : Number(lost.length > 0 || hung > 0));
