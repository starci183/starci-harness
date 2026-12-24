// node-test.mts - the package's spec run: `node --test` over the patterns it is given, as many spec processes at once as the harness's heavy governor
// admitted the run with (STARCI_TEST_WORKERS, cli/src/core/resources/heavy.ts testRunEnv), each under the worker heap cap (STARCI_WORKER_HEAP_MB). Unbounded,
// `node --test` starts the cores less one at once whatever the slot planned, and on a busy host the run outgrows its plan: a spec's git or sh child then
// fails to commit memory (STATUS_COMMITMENT_LIMIT) and an unrelated spec goes red. With neither variable set (CI, a plain run) node's own defaults hold.
// The specs run without the caller's repository-local git variables (withoutGitLocalEnv): a fixture repository is judged by its own config, never by a
// GIT_DIR a hook exported or the GIT_CONFIG_PARAMETERS a terminal set (`safe.bareRepository=explicit` there makes every git run inside a fixture's
// bare remote die with exit 128).
// Nothing may hang the run: `--test-timeout` fails a test that outlives STARCI_TEST_TIMEOUT_MS (default 10 minutes, the longest legitimate spec is a
// real Jest run) and `--test-force-exit` ends a spec process whose tests are done but whose event loop is held open (a child, a socket, a timer left
// running). Without them `node --test` waits for such a process for ever: managed-prettier.spec.mts held a gate for 50 minutes until its worker was killed.
// The run has one temporary folder of its own, removed when it ends (.github/scripts/spec-temp.mts).
import { spawnSync } from 'node:child_process';
import { withoutGitLocalEnv } from '../runtime/scripts/lib/git.mjs';

const workers = Number(process.env.STARCI_TEST_WORKERS);
const heapMb = Number(process.env.STARCI_WORKER_HEAP_MB);
const inherited = process.env.NODE_OPTIONS ?? '';
const base = withoutGitLocalEnv(process.env);
const env = heapMb > 0 ? { ...base, NODE_OPTIONS: `${inherited.replaceAll(/--max-old-space-size=\d+/gu, '').trim()} --max-old-space-size=${String(heapMb)}`.trim() } : base;
const concurrency = Number.isInteger(workers) && workers > 0 ? [`--test-concurrency=${String(workers)}`] : [];
const timeoutMs = Number(process.env.STARCI_TEST_TIMEOUT_MS);
const timeout = Number.isInteger(timeoutMs) && timeoutMs > 0 ? timeoutMs : 600_000;
const run = spawnSync(process.execPath, ['--import', new URL('../../../.github/scripts/spec-temp.mts', import.meta.url).href, '--test', `--test-timeout=${String(timeout)}`, '--test-force-exit', ...concurrency, ...process.argv.slice(2)], { stdio: 'inherit', env });
process.exit(run.status ?? 1);
