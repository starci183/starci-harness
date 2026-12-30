// cli-failure.mts - BE_CLI_FAILURE_EXIT (`be-cli-bootstrap`): a command that fails ends its process non-zero. nest-commander catches what a command throws in its
// `serviceErrorHandler`, and its default one prints the error and lets the process exit 0: a CronJob, a deploy step and an operator's script then take the failure
// for success. `errorHandler` is no substitute, it receives only commander's own refusals (an unknown option). So the entry of every cli app hands
// `CommandFactory` a `serviceErrorHandler`, and one written inline sets a non-zero exit code.
import { found, readText } from './read.mjs';
import type { Finding, Parsed, Repo, Ts } from './rule-types.mjs';

export const BE_CLI_FAILURE_EXIT = 'BE_CLI_FAILURE_EXIT';

const nonZero = (ts: Ts, node: Parsed): boolean => ts.isNumericLiteral(node) ? Number(node.text) !== 0 : true;

/** `process.exitCode = <not 0>`, `process.exit(<not 0>)` or a throw, anywhere under `node`. */
function fails(ts: Ts, node: Parsed): boolean {
  if (ts.isThrowStatement(node)) return true;
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken && node.left.getText() === 'process.exitCode' && nonZero(ts, node.right)) return true;
  if (ts.isCallExpression(node) && node.expression.getText() === 'process.exit' && node.arguments[0] !== undefined && nonZero(ts, node.arguments[0])) return true;
  return ts.forEachChild(node, (child: Parsed) => fails(ts, child) || undefined) ?? false;
}

/** What the entry hands to `serviceErrorHandler`: nothing, a function written here, or something defined elsewhere, which its own unit spec proves. */
function handler(ts: Ts, node: Parsed): 'absent' | 'silent' | 'given' {
  if ((ts.isPropertyAssignment(node) || ts.isMethodDeclaration(node) || ts.isShorthandPropertyAssignment(node)) && node.name.getText() === 'serviceErrorHandler') {
    const body = ts.isPropertyAssignment(node) ? node.initializer : node;
    const inline = ts.isMethodDeclaration(body) || ts.isArrowFunction(body) || ts.isFunctionExpression(body);
    return inline && !fails(ts, body) ? 'silent' : 'given';
  }
  return ts.forEachChild(node, (child: Parsed) => { const at = handler(ts, child); return at === 'absent' ? undefined : at; }) ?? 'absent';
}

export function cliFailureFindings({ repoRoot, files, repo, ts }: { repoRoot: string; files: readonly string[]; repo: Repo; ts: Ts | null }): Finding[] {
  if (ts === null) return [];
  return (repo?.sides?.be?.apps ?? []).filter((app: Parsed) => app.kind === 'cli' || app.kind === 'client-cli').flatMap((app: Parsed) => {
    const file = `be/apps/${app.name}/src/main.ts`;
    const text = files.includes(file) ? readText(repoRoot, file) : null;
    if (text === null || !text.includes('CommandFactory.')) return [];
    const state = handler(ts, ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true));
    if (state === 'given') return [];
    const what = state === 'absent' ? 'hands CommandFactory no `serviceErrorHandler`' : 'has a `serviceErrorHandler` that leaves the exit code 0';
    return [found(BE_CLI_FAILURE_EXIT, file, `${file} ${what}: a command that throws exits 0. Log the failure and set \`process.exitCode = 1\` in \`serviceErrorHandler\`, as createCommandFailureHandler of the template's platform/logging does`)];
  });
}
