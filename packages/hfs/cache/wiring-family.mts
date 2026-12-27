// wiring-family.mts - `app check --wiring`: the boot proof of every app, a back end's composition with doubles. One record per app. It stands while these are
// unchanged: the code of the proof (judge-digest.mts), the node that runs it, what its worker reported it read (every source its compiler took in and every module it
// loaded: an installed package by its lockfile digest, a file of the app by its hash), the names of every file of the back end (a new file can shadow a module), the
// names of the installed packages (one that appears can be picked up), and the content of every back-end, package and root file that is no TypeScript source (a boot
// may read it with no import). So an edit of a TypeScript file re-runs the apps whose closure holds it. A verdict is kept, green or red, when its worker said what it
// read; one that reached none (a timeout, a worker that failed) is not.
import fs from 'node:fs';
import type { HeavyNodeRun } from '../runtime/scripts/api/node/run-node.mjs';
import path from 'node:path';
import { appWiringAsync, BOOT_PROOF_TIMEOUT, wiringAppsOf, type WiringFinding, type WiringRepo, type WiringResult, unjudged } from '../runtime/scripts/hfs/app-wiring.mjs';
import { loadSlotManifest, readRepoDeclaration } from '../runtime/scripts/hfs/slots.mjs';
import { trackedFiles } from '../runtime/scripts/hfs/check.mjs';
import { inCacheDir } from './content-index.mjs';
import { lockEntries, manifestShape } from './fingerprint.mjs';
import { combineHashes, hashFile } from './hash.mjs';
import { judgeDigest } from './judge-digest.mjs';
import { keyWithReads, readsContext, readsJson, readsOfData, readsOfPaths, sessionReadsContext } from './package-closure.mjs';
import { RecordSet, hostData, portableData } from './records.mjs';
import { makeReport } from './report.mjs';
import { sideKey } from './side-key.mjs';
import type { CheckSession, FamilyReport, Finding, JsonValue } from './types.mjs';

export const WIRING_FOLDER = 'check/wiring';
const STEP = 'boot-proof';
const TS_SOURCE = /\.[cm]?tsx?$/u;

const compact = (finding: WiringFinding): Finding => ({ path: finding.path, line: 0, column: 0, rule: finding.code, message: finding.message });

export interface WiringFamilyResult {
  readonly wiring: WiringResult;
  readonly report: FamilyReport;
}

/** The key every app's proof shares, and the files whose content it holds. */
function baseKey(session: CheckSession, repoRoot: string, judge: string): { key: string; covered: ReadonlySet<string>; inputs: readonly string[]; hashes: Readonly<Record<string, string>> } {
  const side = sideKey(repoRoot, session.index, 'be');
  const rest = session.index.paths.filter((file) => !file.startsWith('be/') && !inCacheDir(file) && (file.startsWith('packages/') || (!file.includes('/') && file !== 'package-lock.json' && !file.endsWith('.md'))));
  const parts: Record<string, string> = {
    '#judge': judge, '#node': process.versions.node.split('.')[0] ?? '', '#platform': `${process.platform}-${process.arch}`,
    '#installed': combineHashes(Object.fromEntries(Object.keys(lockEntries(repoRoot)).map((name) => [name, '']))),
  };
  const covered = new Set<string>();
  for (const file of new Set([...side.inputs, ...rest])) {
    parts[`name:${file}`] = '';
    if (TS_SOURCE.test(file) || inCacheDir(file)) continue;
    parts[`content:${file}`] = path.posix.basename(file) === 'package.json' ? manifestShape(path.join(repoRoot, file)) : session.index.hashOf(file) ?? hashFile(path.join(repoRoot, file)) ?? 'absent';
    covered.add(file);
  }
  return { key: combineHashes(parts), covered, inputs: side.inputs, hashes: side.hashes };
}

/** The repository's declaration as the proof reads it. */
function declarationOf(repoRoot: string): WiringRepo {
  try { return readRepoDeclaration(loadSlotManifest(), repoRoot) as never; } catch {
    try { return JSON.parse(fs.readFileSync(path.join(repoRoot, 'hfs.json'), 'utf8')) as WiringRepo; } catch { return {}; }
  }
}

/** The boot proof family. `explicit` is the whole-tree proof of `--wiring`; without it a missing install leaves the compile unjudged, as the content finder does. */
export async function runWiringFamily(session: CheckSession, { repoRoot, files, run, execute }: { repoRoot: string; files?: readonly string[] | undefined; run?: ((repoRoot: string, app?: string) => WiringResult | Promise<WiringResult>) | undefined; execute?: HeavyNodeRun | undefined }): Promise<WiringFamilyResult> {
  const decision = session.decide('wiring');
  const records = new RecordSet(session.records(WIRING_FOLDER).filter((record) => record.path.startsWith('be/apps/')));
  const judge = judgeDigest(repoRoot, [new URL('../runtime/scripts/hfs/app-wiring.mjs', import.meta.url), new URL('./wiring-family.mjs', import.meta.url)]);
  const base = baseKey(session, repoRoot, judge ?? 'unknown');
  const context = sessionReadsContext(session);
  const repo = declarationOf(repoRoot);
  const tracked = [...(files ?? trackedFiles(repoRoot))];
  const installed = run !== undefined || fs.existsSync(path.join(repoRoot, 'node_modules')) || fs.existsSync(path.join(repoRoot, 'be', 'node_modules'));
  const prove = async (app: string | undefined): Promise<WiringResult> => {
    if (run) return run(repoRoot, app);
    const proof = await appWiringAsync({ repoRoot, repo: repo as never, files: tracked, execute, only: app === undefined ? undefined : [app] });
    const findings = proof.findings.filter((finding) => installed || finding.reason !== 'module or proof could not be compiled');
    return { ...proof, findings, ok: findings.length === 0 };
  };
  const apps = wiringAppsOf(repo, tracked);
  const step = session.progress.step('wiring', 'boot proof', Math.max(1, apps.length));
  const results: WiringResult[] = [];
  let reused = 0;
  for (const app of apps) {
    const at = `be/apps/${app}`;
    const held = records.get(at, STEP);
    const heldReads = held === undefined ? null : readsOfData(held.data);
    const heldResult = held?.data !== null && typeof held?.data === 'object' && !Array.isArray(held.data) ? (held.data as { readonly [name: string]: JsonValue })['result'] : undefined;
    if (decision.mode === 'diff' && judge !== null && held !== undefined && heldReads !== null && heldResult !== undefined && held.hash === keyWithReads(base.key, heldReads, context)) {
      results.push(hostData(heldResult, session.root, path.sep) as unknown as WiringResult);
      reused += 1;
      step.tick(1, 1, 0);
      continue;
    }
    const result = await prove(app);
    results.push(result);
    step.tick(1, 0, 1);
    records.delete(at, STEP);
    if (judge === null || !installed || result.loaded === null || result.findings.some((finding) => finding.code === BOOT_PROOF_TIMEOUT || unjudged(finding.reason))) continue;
    const reads = readsOfPaths(session.root, result.loaded, (file) => base.covered.has(file));
    if (reads === null) continue;
    const key = keyWithReads(base.key, reads, context);
    if (session.unchanged(base.inputs, base.hashes) && keyWithReads(base.key, reads, readsContext(session.root, () => undefined)) === key) {
      records.put({ path: at, step: STEP, hash: key, findings: result.findings.map(compact), data: { reads: readsJson(reads), result: portableData(JSON.parse(JSON.stringify(result)) as JsonValue, session.root) } });
    }
  }
  step.end();
  if (apps.length === 0) results.push(await prove(undefined));
  const findings = results.flatMap((result) => result.findings);
  const loaded = results.some((result) => result.loaded === null) ? null : [...new Set(results.flatMap((result) => result.loaded ?? []))].sort();
  const wiring: WiringResult = results.length === 1 ? (results[0] as WiringResult) : { ok: findings.length === 0, status: results.some((result) => result.status === 'checked') ? 'checked' : 'skipped', findings, apps: results.flatMap((result) => result.apps), loaded };
  const previousRecords = session.records(WIRING_FOLDER).flatMap((record) => record.findings);
  session.replace(WIRING_FOLDER, records.toArray());
  const report = makeReport({ family: 'wiring', mode: decision.mode, reason: decision.reason, checked: results.length - reused, reused, previous: previousRecords, current: wiring.findings.map(compact) });
  session.report(report);
  return { wiring, report };
}
