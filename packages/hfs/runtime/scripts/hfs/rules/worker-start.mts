// worker-start.mts - BE_WORKER_START_EXIT (`docker-entry`): a worker whose start fails ends its process. A worker serves no port, so its HEALTHCHECK proves only that the process
// exists; `process.exitCode = 1` leaves a process alive that an open database pool or broker connection keeps running, and it looks healthy while it consumes nothing.
// The entry `be/apps/<app>/src/main.ts` therefore calls `process.exit(<non-zero>)` in the handler of its bootstrap's failure: a `.catch(...)` callback or a catch block.
// Judged: an entry that boots a Nest application (`NestFactory.`). One that starts nothing asynchronously (a one-shot runner) ends by itself when it throws.
import { found, readText } from './read.mjs';
import type { Finding, Parsed, Repo, Ts } from './rule-types.mjs';

export const BE_WORKER_START_EXIT = 'BE_WORKER_START_EXIT';

/** `process.exit(<non-zero literal>)` anywhere under `node`. */
function exits(ts: Ts, node: Parsed): boolean {
  if (ts.isCallExpression(node) && node.expression.getText() === 'process.exit' && node.arguments[0] !== undefined && ts.isNumericLiteral(node.arguments[0]) && Number(node.arguments[0].text) !== 0) return true;
  return ts.forEachChild(node, (child: Parsed) => exits(ts, child) || undefined) ?? false;
}

function handlesFailure(ts: Ts, node: Parsed): boolean {
  if (ts.isCatchClause(node) && exits(ts, node.block)) return true;
  if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'catch' && node.arguments.some((argument: Parsed) => exits(ts, argument))) return true;
  return ts.forEachChild(node, (child: Parsed) => handlesFailure(ts, child) || undefined) ?? false;
}

export function workerStartFindings({ repoRoot, files, repo, ts }: { repoRoot: string; files: readonly string[]; repo: Repo; ts: Ts | null }): Finding[] {
  if (ts === null) return [];
  return (repo?.sides?.be?.apps ?? []).filter((app: Parsed) => app.kind === 'worker').flatMap((app: Parsed) => {
    const file = `be/apps/${app.name}/src/main.ts`;
    const text = files.includes(file) ? readText(repoRoot, file) : null;
    if (text === null || !text.includes('NestFactory.') || handlesFailure(ts, ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true))) return [];
    return [found(BE_WORKER_START_EXIT, file, `${file} does not end the process when the start fails: call \`process.exit(1)\` in the bootstrap's catch, after the failure is logged; \`process.exitCode\` alone leaves a worker that consumes nothing and looks healthy`)];
  });
}
