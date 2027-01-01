// boot-entry-check.mts - the boot entry check of `starci app ci boot` (`be-boot-entry-failed`, contexts/code/be.md): for each back-end app hfs.json
// `sides.be.apps[].boot` declares, the composition root a command of the app boots is composed for real, without listening (runtime/scripts/hfs/app/app-boot.mts).
// It runs beside the boot proof of the regular modules (ci/boot.mts) and does not read the wiring gate: a project that switched that gate off still has the entry it
// declared composed (the incident: wiring off, a provider injecting a token its module did not import, the stack seed down for forty minutes).
import fs from 'node:fs';
import path from 'node:path';
import { allChildren, childrenInTurn, type HeavyNodeRun } from '../runtime/scripts/api/node/run-node.mjs';
import { appBootAsync, bootEntries, type BootEntry, type BootRepo, type BootResult } from '../runtime/scripts/hfs/app/app-boot.mjs';
import type { WiringFinding } from '../runtime/scripts/hfs/app/app-wiring.mjs';
import type { CheckFinding } from '../runtime/scripts/hfs/check/check.mjs';

/** hfs.json at `repoRoot`, or undefined when it cannot be read (the structure pass judges that). */
function declarationOf(repoRoot: string): BootRepo | undefined {
  try { return JSON.parse(fs.readFileSync(path.join(repoRoot, 'hfs.json'), 'utf8')) as BootRepo; } catch { return undefined; }
}

/** `repo` with `entry` as its only app. */
const onlyOf = (repo: BootRepo, entry: BootEntry): BootRepo => ({ ...repo, sides: { ...repo.sides, be: { ...repo.sides?.be, apps: (repo.sides?.be?.apps ?? []).filter((app) => app.name === entry.app) } } });

const finding = (item: WiringFinding): CheckFinding => ({ code: item.code, level: item.level, path: item.path, message: item.message });

/**
 * Runs the declared boot entries: their findings (a Nest wiring error, an error; a failure outside the wiring, an error too: nobody judged the entry) and one line per declared app,
 * `boot entry <app>: green|red|not judged`. `boot` replaces the run (a spec's seam). An app that declares none runs nothing.
 */
export async function runBootEntryChecks({ repoRoot, execute, boot }: { repoRoot: string; execute?: HeavyNodeRun | undefined; boot?: ((repo: BootRepo) => Promise<BootResult> | BootResult) | undefined }): Promise<{ findings: CheckFinding[]; lines: string[] }> {
  const repo = declarationOf(repoRoot);
  if (repo === undefined) return { findings: [], lines: [] };
  const children = childrenInTurn();
  // Each boot has its own process. Let the CLI allocate slots, then report in declaration order.
  const results = await allChildren(bootEntries(repo).map((entry) => () => children.of(async () => {
    const one = onlyOf(repo, entry);
    return boot === undefined ? appBootAsync({ repoRoot, repo: one, execute }) : boot(one);
  })));
  children.end();
  const judged = results.filter((result) => result !== undefined);
  return { findings: judged.flatMap((result) => result.findings.map(finding)), lines: judged.flatMap((result) => result.states.map(({ app, state }) => `  boot entry ${app}: ${state}`)) };
}
