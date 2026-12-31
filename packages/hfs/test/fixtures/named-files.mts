// What `app check --files` finds on the named files, as a spec reads it: the real command of `main`, its json report.
import path from 'node:path';
import { main } from '../../src/main.mjs';
import type { CheckFinding } from '../../runtime/scripts/hfs/check/check.mjs';
import { nativeOrchestrate } from './orchestrate.mts';

export async function namedFindings(root: string, files: string[], gate = 'hfs'): Promise<CheckFinding[]> {
  let out = '';
  let err = '';
  await main(['check', '--gate', gate, '--files', files.join(','), '--json'], { cwd: root, orchestrate: nativeOrchestrate, env: { STARCI_CACHE_HOME: path.join(root, '.scratch') }, stdout: (text) => { out += text; }, stderr: (text) => { err += text; } });
  if (!out) throw new Error(`app check --files gave no report: ${err}`);
  return (JSON.parse(out) as { findings: CheckFinding[] }).findings;
}
