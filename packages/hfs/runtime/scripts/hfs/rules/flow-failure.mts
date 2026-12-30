// `be-flow-failure-swallowed`: every job and saga flow runs itself again after a failure of any kind (contexts/code/be/resilience/flow.yaml, contexts/code/be/jobs/dead-letter.yaml). A processor, a job step, a saga
// step or compensation, a message consumer and a domain method that takes a `ClaimedJob` (the work a job calls) let a failure reach the
// runner, which classifies it, retries a transient one on its ladder and dead-letters any other with one item for a person; a `catch` that
// neither rethrows nor parks swallows the failure (feature and domain code never catches to wait, loop, retry, count or swallow), and BullMQ's `removeOnFail` set to
// `true` or a bare count deletes the failed job that a resume needs, a silent final dead letter either way. The runner parks a failure durably
// (`JobClaims.park`, `failed_awaiting_fix` in PostgreSQL), so the broker's copy is a cache: a bounded retention of it, an object literal naming
// `age` or `count` (`removeOnFail: { age: KEEP_FAILED_SECONDS }`), keeps Redis bounded under noeviction and is accepted, as are
// `removeOnFail: false` and a type member that declares the option without setting it (`readonly removeOnFail: Retention`, `removeOnFail?: ...`).
// Judged: every tracked flow file of the back end (`*.processor.ts`, `*.step.ts`, `*.saga-step.ts`, `*.compensation.ts`, `*.consumer.ts`,
// and a `modules/domain/**` file that names `ClaimedJob`) for a swallowing catch, and every tracked back-end source for `removeOnFail`, read through readText with comments stripped.
import { found, readText } from './read.mjs';
import type { Repo, Resolver } from './rule-types.mjs';

export const BE_FLOW_FAILURE_SWALLOWED = 'BE_FLOW_FAILURE_SWALLOWED';

const FLOW_FILE = /^be\/src\/.+\.(?:processor|step|saga-step|compensation|consumer)\.ts$/u;
const BE_SOURCE = /^be\/(?:src|apps)\/.+\.ts$/u;
const JOB_DOMAIN_FILE = /^be\/src\/modules\/domain\/.+\.ts$/u;
const CLAIMED_JOB = /\bClaimedJob\b/u;
const SPEC = /\.spec\.ts$/u;
const COMMENT = /\/\*[\s\S]*?\*\/|\/\/[^\n]*/gu;
const CATCH = /\bcatch\s*(?:\([^)]*\))?\s*\{/gu;
const HANDS_ON = /\bthrow\b|\.park\(/u;
const REMOVE_ON_FAIL = /(\breadonly\s+)?\bremoveOnFail\b(\s*\?)?(\s*:\s*)?/gu;
const BOUNDED = /(?:^|[{,\s])(?:age|count)\s*:/u;

/** The body of the block whose opening brace ends at `open`, or the rest of the text when it never closes. */
function blockAt(text: string, open: number): string {
  let depth = 1;
  for (let at = open; at < text.length; at += 1) {
    const char = text[at];
    if (char === '{') depth += 1;
    else if (char === '}') depth -= 1;
    if (depth === 0) return text.slice(open, at);
  }
  return text.slice(open);
}

/**
 * True when some `removeOnFail` of the source deletes failed jobs: every use except a type member (readonly or optional), `false`, and an object
 * literal that names `age` or `count` (a bounded retention of the broker copy; the parked row in PostgreSQL is the durable failure).
 */
function deletesFailed(source: string): boolean {
  return [...source.matchAll(REMOVE_ON_FAIL)].some((match) => {
    const [whole, readonly, optional, colon] = match;
    if (readonly !== undefined || optional !== undefined) return false;
    if (colon === undefined) return true;
    const rest = source.slice(match.index + whole.length);
    if (/^false\b/u.test(rest)) return false;
    return !(rest.startsWith('{') && BOUNDED.test(blockAt(source, match.index + whole.length + 1)));
  });
}

/**
 * True when some non-empty catch block of the source neither rethrows nor parks. An empty catch is the canon lint's `catch-must-account`
 * (`be-logger-required`, its `empty` report) on every back-end file, so it is never a second finding here: one swallowed failure reaches one rule.
 */
const swallows = (source: string): boolean => [...source.matchAll(CATCH)].some((match) => {
  const body = blockAt(source, match.index + match[0].length);
  return body.trim() !== '' && !HANDS_ON.test(body);
});

/** The `be-flow-failure-swallowed` findings: a flow file or job domain file that swallows a failure, and a source that deletes failed jobs. */
export function flowFailureFindings({ repoRoot, files = [], all = files, repo, isRoot, inScope = () => true }: { repoRoot: string; files?: string[]; all?: string[]; repo: Repo; resolver?: Resolver; isRoot: boolean; inScope?: (file: string) => boolean }) {
  if (repo?.kind !== 'app' || isRoot === false) return [];
  return [...new Set(all)].filter((file) => BE_SOURCE.test(file) && !SPEC.test(file) && inScope(file)).flatMap((file) => {
    const text = readText(repoRoot, file);
    if (text === null) return [];
    const source = text.replace(COMMENT, '');
    const findings = [];
    const flowFile = FLOW_FILE.test(file) || (JOB_DOMAIN_FILE.test(file) && CLAIMED_JOB.test(source));
    if (flowFile && swallows(source))
      findings.push(found(BE_FLOW_FAILURE_SWALLOWED, file, `${file} catches a failure and neither rethrows nor parks it, so the flow ends without a retry, a dead letter or an item for a person; let it reach the runner, which retries a transient failure on its ladder and dead-letters the rest (\`be-flow-failure-swallowed\`, contexts/code/be/resilience/flow.yaml)`));
    if (deletesFailed(source))
      findings.push(found(BE_FLOW_FAILURE_SWALLOWED, file, `${file} sets removeOnFail to delete failed jobs (true, a bare count or a value the rule cannot read), which drops the failed job before its durable park is proven; a failure is parked as failed_awaiting_fix, and the broker copy is kept (removeOnFail: false) or kept bounded with an object literal naming age or count (removeOnFail: { age: <seconds> }) (\`be-flow-failure-swallowed\`, contexts/code/be/resilience/broker-copy.yaml)`));
    return findings;
  });
}
