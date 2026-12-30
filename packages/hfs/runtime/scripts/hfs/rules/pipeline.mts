// pipeline.mts - HFS_CI_LINT_GATE_MISSING (`ci-lint-gate-missing`): CI runs the pinned lint gate of `starci app check`.
//   .github/workflows/ci.yml   a `run:` step that runs the lint gate: `starci app check --gate lint`,
//                              `npx starci-harness[@<version>] app check --gate lint`, or `npm run <script>` whose command runs it
//                              (`npm run lint`, arguments after `--` allowed);
//                              a version named in the step is the starci-harness pin,
//                              the version of the CLI that runs the check (canon-pins.mts; an installed one is pinned by the pin check, `canon-pin-drift`)
//   (the push hook is no lint or typecheck step: it checks the release gate, scripts/hfs/runtime-rules/hook-shape.mts keeps its shape)
// An app whose stack declaration switches the lint gate off (contexts/lane/lint/gate-off.yaml) renders no lint step and is not required one; one that drops the step
// without the declaration is refused.
// A missing file is the slot manifest's finding (HFS_SLOT_REQUIRED_MISSING); a file that is present and lacks the step is this rule's.
// The redirect of `core.hooksPath` away from husky is the architecture machine's (HFS_HOOKS_PATH_REDIRECTED).
import { found, readJson, readText } from './read.mjs';
import { isRuntimeExampleApp } from '../../lib/runtime-example.mjs';
import { declaredGatesOff } from '../../lib/stack-declaration.mjs';
import type { Parsed } from './rule-types.mjs';

const CI_LINT_GATE_MISSING = 'HFS_CI_LINT_GATE_MISSING';
const CI_FILE = '.github/workflows/ci.yml';
const hfsPackage = 'starci-harness';
const RUN_PREFIX = /^\s*(?:-\s+)?run:/;
const NPX_PREFIX = /^npx\s+(?:(?:--no-install|-y)\s+)?/;
const LINT_COMMAND = /^(?:starci-harness(?:@(\S+))?|starci)\s+app\s+check/;
const GATE_ARGUMENT = /(?:^|\s)--gate(?:=|\s+)(\S+)/g;
const NPM_RUN_PREFIX = 'npm run ';
const EXAMPLE_RUN_PREFIX = 'node node_modules/@starci/hfs/runtime/scripts/hfs/example-secrets.mjs --run . -- ';
const SCRIPT_NAME = /^[\w:.-]+/;
const ARGS_SEPARATOR = /^\s+--\s+/;
const LINE_TERMINATOR = /[\n\r\u2028\u2029]/;
const WHITESPACE = /\s/;

/** The command of a workflow `run:` line (`run: <command>` or `- run: <command>`): the text after `run:` without surrounding whitespace, on one line. */
function runCommandOf(line: string) {
  const prefix = RUN_PREFIX.exec(line);
  if (!prefix) return undefined;
  const rest = line.slice(prefix[0].length);
  const command = rest.trim();
  if (command) return LINE_TERMINATOR.test(command) ? undefined : command;
  return [...rest].findLast((character) => !LINE_TERMINATOR.test(character));
}

const commandsOf = (text: string) => text.split(/\r?\n/).map(runCommandOf).filter((command): command is string => Boolean(command)).map((command: string) => command.replace(/^["']|["']$/g, ''));

/** The commands of a `a && b` chain: the whitespace around each `&&` belongs to the separator. */
function chainedCommands(command: string) {
  const pieces = command.split('&&');
  const last = pieces.length - 1;
  return pieces.map((piece: Parsed, index: number) => {
    const head = index > 0 ? piece.trimStart() : piece;
    return index < last ? head.trimEnd() : head;
  });
}

/** `npm run <script>` or `npm run <script> -- <args>` as { script, args } (args undefined without `--`), else null. */
function parseNpmRun(command: string) {
  if (!command.startsWith(NPM_RUN_PREFIX)) return null;
  const rest = command.slice(NPM_RUN_PREFIX.length);
  const script = SCRIPT_NAME.exec(rest)?.[0];
  if (!script) return null;
  const tail = rest.slice(script.length);
  if (!tail) return { script, args: undefined };
  const separator = ARGS_SEPARATOR.exec(tail);
  const args = separator ? tail.slice(separator[0].length) : null;
  return args !== null && !LINE_TERMINATOR.test(args) ? { script, args } : null;
}

/** Whether the arguments of an `app check` select the lint gate: `--gate lint` (or `--gate=lint`) among them. */
const runsLintGate = (tail: string) => [...tail.matchAll(GATE_ARGUMENT)].some((gate) => gate[1] === 'lint');

/** { version } of a `starci app check` command that runs the lint gate (`version` undefined when no starci-harness version is named), else null. */
function lintCommandOf(command: string) {
  const rest = command.replace(NPX_PREFIX, '');
  const match = LINT_COMMAND.exec(rest);
  if (!match) return null;
  const tail = rest.slice(match[0].length);
  if (tail && !(WHITESPACE.test(tail[0]!) && !LINE_TERMINATOR.test(tail.slice(1)))) return null;
  return runsLintGate(tail) ? { version: match[1] } : null;
}

/** `npm run <script> -- <args>` spelled out as the root package.json script it runs; any other command is itself. */
function expanded(command: string, scripts: Parsed) {
  const run = parseNpmRun(command);
  if (!run || typeof scripts[run.script] !== 'string') return command;
  return run.args ? `${scripts[run.script]} ${run.args}` : scripts[run.script];
}

/** Only the bundled example runner with its fixed current-app arguments delegates to the following argv. */
const exampleCommandOf = (command: string) => command.startsWith(EXAMPLE_RUN_PREFIX) ? command.slice(EXAMPLE_RUN_PREFIX.length) : command;

/** The findings of `ci-lint-gate-missing` over the repository at `repoRoot`; `harness` is the CLI that runs the check, whose version is the starci-harness pin (canon-pins.mts). */
export function pipelineFindings({ repoRoot, files, harness }: { repoRoot: string; files: string[]; harness?: { version?: string | undefined } | undefined }) {
  const findings = [];
  const pinned = harness?.version;
  const ci = files.includes(CI_FILE) && declaredGatesOff(repoRoot).lint === undefined ? readText(repoRoot, CI_FILE) : null;
  if (ci !== null) {
    const scripts = readJson(repoRoot, 'package.json')?.scripts ?? {};
    const commands = commandsOf(ci);
    const selected = isRuntimeExampleApp(repoRoot) ? commands.map(exampleCommandOf) : commands;
    const lints = selected.flatMap((command: string) => chainedCommands(expanded(command, scripts))).map(lintCommandOf).filter(Boolean);
    if (!lints.length) findings.push(found(CI_LINT_GATE_MISSING, CI_FILE, `${CI_FILE} has no step that runs \`starci app check --gate lint\` (directly or through \`npm run lint\`); CI runs the lint gate of the one app check`, { step: 'starci app check --gate lint' }));
    else if (pinned && !lints.some((match: Parsed) => match.version === undefined || match.version === pinned)) {
      findings.push(found(CI_LINT_GATE_MISSING, CI_FILE, `${CI_FILE} runs starci app check at ${lints[0]!.version}, but ${hfsPackage} is pinned at ${pinned}; run the pinned version`, { step: 'starci app check --gate lint', pinned }));
    }
  }
  return findings;
}
