// project-checks.mts - the `checks` step of `starci app check` (`project-check-failed`, contexts/work/lane.md): the project checks the project's extension manifest declares
// (`ext/manifest.json` `checks`, each { id, run, why } with `run` the program path), which the step runs with the Node that runs the
// check, from the app root, through the heavy governor (a `build` child of the step's parity port), one after another in declaration order: a check may write what the next one reads.
// A check is green when it exits 0 and red otherwise: its finding HFS_PROJECT_CHECK_FAILED names the check, its file, its exit and the last lines it
// printed. A check reads what it reads (the tree, a generated file, the network), so every one runs on every run that selects hfs and nothing is kept of it. The shape of the
// declaration is judged with the rest of the manifest (scripts/lib/project-ext.mts, `ext-invalid`).
import fs from 'node:fs';
import path from 'node:path';
import { makeTempDir } from '../runtime/scripts/api/fs/make-temp-dir.mjs';
import { childrenInTurn } from '../runtime/scripts/api/node/run-node.mjs';
import { judgeChecks, PROJECT_EXT_API, PROJECT_EXT_MANIFEST, PROJECT_EXT_SCHEMA, type ExtCheck } from '../runtime/scripts/lib/project-ext.mjs';
import type { CheckFinding } from '../runtime/scripts/hfs/check/check.mjs';
import type { CommandRun } from './steps.mjs';

/** The finding of a project check that failed or could not run. */
export const PROJECT_CHECK_FAILED = 'HFS_PROJECT_CHECK_FAILED';
/** The most lines of a red check's output its finding carries. */
const TAIL_LINES = 20;

/** One check the manifest declares: its id, the file it runs and why the project keeps it. */
export type ProjectCheck = ExtCheck;

/** The checks ext/manifest.json `checks` declares at `repoRoot`, in order; none when it declares none or cannot be read (`ext-invalid` judges the manifest's shape). */
export function declaredChecks(repoRoot: string): ProjectCheck[] {
  let declaration: { checks?: unknown; schema?: unknown; api?: unknown } | null;
  try { declaration = JSON.parse(fs.readFileSync(path.join(repoRoot, PROJECT_EXT_MANIFEST), 'utf8')) as typeof declaration; } catch { return []; }
  if (declaration?.schema !== PROJECT_EXT_SCHEMA || declaration.api !== PROJECT_EXT_API) return [];
  return judgeChecks(declaration.checks).checks;
}

/** The last TAIL_LINES non-empty lines of a check's output, joined. */
const tailOf = (text: string): string => text.split(/\r?\n/u).map((line) => line.trimEnd()).filter((line) => line.trim() !== '').slice(-TAIL_LINES).join('\n');

/** Runs every declared check: its findings (one per red check) and one line per check, `project check <id> (<file>): green|red (exit n)`. `packagesLint` are the files of packages/ the blocking lint of this run judged. */
export async function runProjectChecks({ repoRoot, run, env, packagesLint = [] }: { repoRoot: string; run: CommandRun; env: NodeJS.ProcessEnv; packagesLint?: readonly string[] }): Promise<{ findings: CheckFinding[]; lines: string[] }> {
  const checks = declaredChecks(repoRoot);
  if (checks.length === 0) return { findings: [], lines: ['  project checks: none declared (ext/manifest.json checks)'] };
  // Pass coverage by file so a large package does not overflow the process environment on Windows.
  const dir = packagesLint.length > 0 ? makeTempDir('starci-packages-lint-') : null;
  try {
    const file = dir === null ? '' : path.join(dir, 'files.json');
    if (dir !== null) fs.writeFileSync(file, JSON.stringify([...packagesLint].sort()));
    return await runChecks(checks, repoRoot, run, { ...env, STARCI_PROJECT_PACKAGES_LINT_BLOCKING: dir === null ? '0' : '1', STARCI_PROJECT_PACKAGES_LINT_FILES: file });
  } finally {
    if (dir !== null) fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function runChecks(checks: readonly ProjectCheck[], repoRoot: string, run: CommandRun, env: NodeJS.ProcessEnv) {
  const findings: CheckFinding[] = [];
  const lines: string[] = [];
  const children = childrenInTurn();
  for (const check of checks) {
    if (!fs.statSync(path.join(repoRoot, check.run), { throwIfNoEntry: false })?.isFile()) {
      findings.push({ code: PROJECT_CHECK_FAILED, level: 'error', path: check.run, message: `project check ${check.id} runs ${check.run}, which the app does not hold: restore the file or remove the check from ext/manifest.json checks` });
      lines.push(`  project check ${check.id} (${check.run}): red, the file is missing`);
      continue;
    }
    const result = await children.of(() => run({ kind: 'build', label: `app check project check ${check.id}`, cwd: repoRoot, argv: [process.execPath, check.run], env }));
    if (result === undefined) continue;
    const output = tailOf(`${result.stdout}\n${result.stderr}`);
    if (result.status === 0 && result.error === undefined) {
      lines.push(`  project check ${check.id} (${check.run}): green (exit 0)${output === '' ? '' : `: ${output.split('\n').at(-1) ?? ''}`}`);
      continue;
    }
    const exit = result.error === undefined ? `exit ${String(result.status)}` : result.error.message;
    findings.push({ code: PROJECT_CHECK_FAILED, level: 'error', path: check.run, message: `project check ${check.id} (${check.run}) failed (${exit}); it guards: ${check.why}${output === '' ? '' : `\n${output}`}` });
    lines.push(`  project check ${check.id} (${check.run}): red (${exit})`);
  }
  children.end();
  return { findings, lines };
}
