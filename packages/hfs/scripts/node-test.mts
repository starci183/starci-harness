// node-test.mts - the package's spec run: `node --test` over the patterns it is given, as many spec processes at once as the harness's heavy governor
// admitted the run with (STARCI_TEST_WORKERS, cli/src/shared/heavy/child.ts), each under the worker heap cap (STARCI_WORKER_HEAP_MB). Unbounded,
// `node --test` starts the cores less one at once whatever the pool planned, and on a busy host the run outgrows its plan: a spec's git or sh child then
// fails to commit memory (STATUS_COMMITMENT_LIMIT) and an unrelated spec goes red. With neither variable set (CI, a plain run) node's own defaults hold.
// The specs run without the caller's repository-local git variables (withoutGitLocalEnv): a fixture repository is judged by its own config, never by a
// GIT_DIR a hook exported or the GIT_CONFIG_PARAMETERS a terminal set (`safe.bareRepository=explicit` there makes every git run inside a fixture's
// bare remote die with exit 128).
// Nothing may hang the run: `--test-timeout` fails a test that outlives STARCI_TEST_TIMEOUT_MS (default 10 minutes, the longest legitimate spec is a
// real Jest run) and `--test-force-exit` ends a spec process whose tests are done but whose event loop is held open (a child, a socket, a timer left
// running). Without them `node --test` waits for such a process for ever: managed-prettier.spec.mts held a gate for 50 minutes until its worker was killed.
// A process ended that way must not lose the last tests of its file: spec-end.mts, which spec-temp.mts loads, writes the results at once and turns a file that ended early
// red, and a file this run was given that never came to its end is red here (SPEC_NOT_ENDED), whatever node itself says of the run.
// `--group light|heavy` takes one of the two groups of the files the patterns name and `--shard 2/4` one part of that (shard.mts): CI runs the parts on machines of their own.
// The run has one temporary folder of its own, removed when it ends (.github/scripts/spec-temp.mts).
import { spawnSync } from 'node:child_process';
import { existsSync, globSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { groupOf, parseShard, shardOf } from './shard.mjs';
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
/** What each heavy file took in CI; only a part of them needs it. */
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
const run = spawnSync(process.execPath, ['--import', new URL('../../../.github/scripts/spec-temp.mts', import.meta.url).href, '--test', `--test-timeout=${String(timeout)}`, '--test-force-exit', ...concurrency, ...asked], { stdio: 'inherit', env: { ...env, STARCI_SPEC_ENDS: ends } });
const ended = new Set(existsSync(ends) ? readFileSync(ends, 'utf8').split('\n') : []);
rmSync(folder, { recursive: true, force: true });
const files = chosen.map((file) => realpathSync(file));
const lost = files.filter((file) => !ended.has(file));
for (const file of lost) process.stderr.write(`SPEC_NOT_ENDED ${file}: the run has no word from the end of this file, so what it reports of it may be incomplete\n`);
process.exit(run.status !== 0 ? (run.status ?? 1) : Number(lost.length > 0));
