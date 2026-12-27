// CI judges the regular app modules and the command roots independently. Neither check consumes local verdicts.
import { runBootEntryChecks } from '../cache/boot-entry-check.mjs';
import { asOneStep } from '../cache/steps.mjs';
import type { Orchestrate } from '../runtime/scripts/api/node/plan.mjs';
import { childrenInTurn } from '../runtime/scripts/api/node/run-node.mjs';
import { appWiringAsync } from '../runtime/scripts/hfs/app-wiring.mjs';
import { activeProfile, offLine } from '../runtime/scripts/hfs/branch-profile.mjs';
import { trackedFiles } from '../runtime/scripts/hfs/check.mjs';
import { readJson } from '../runtime/scripts/hfs/rules/read.mjs';

interface BootIo {
  cwd: string;
  env: NodeJS.ProcessEnv;
  stdout: (text: string) => unknown;
  stderr: (text: string) => unknown;
  orchestrate: Orchestrate | undefined;
}

/** Run both proofs through the CLI. A wiring opt-out applies only to the regular modules. */
export async function ciBootMain(argv: readonly string[], { cwd: repoRoot, env, stdout, stderr, orchestrate }: BootIo): Promise<number> {
  if (argv.length) { stderr('CI_USAGE: starci app ci boot takes no arguments\n'); return 2; }
  const repo = readJson(repoRoot, 'hfs.json');
  if (!repo) { stderr('ci boot needs a readable hfs.json at the app root\n'); return 2; }
  const profile = activeProfile(repoRoot, env);
  return asOneStep(orchestrate, 'ci boot', async (execute) => {
    const children = childrenInTurn();
    const off = profile.modes.wiring === 'off';
    const wiring = off ? undefined : await children.of(() => appWiringAsync({ repoRoot, repo, files: trackedFiles(repoRoot), execute }));
    if (off) stdout(`wiring: ${offLine(profile, 'wiring')}\n`);
    if (wiring) stdout(`wiring: ${wiring.status}, ${wiring.apps.length} app(s)\n`);
    const entries = await children.of(() => runBootEntryChecks({ repoRoot, execute }));
    children.end();
    for (const line of entries?.lines ?? []) stdout(`${line}\n`);
    const findings = [...(wiring?.findings ?? []), ...(entries?.findings ?? [])];
    for (const item of findings) stdout(`${item.level} ${item.code} ${item.path ?? 'hfs.json'}: ${item.message ?? ''}\n`);
    return findings.some((item) => item.level === 'error') ? 1 : 0;
  });
}
