// merge.mts - the one merge of istanbul reports (coverage-final.json) into an lcov: the app's own installed preset (`@starci/jest-preset/merge`), for the shards of CI
// (`starci app coverage merge`) and for the unit run of `starci app check --gate test` (check/test-family.mts), which writes the same report.
import path from 'node:path';
import { createRequire } from 'node:module';

/** The preset's merge: coverage maps (files, or folders searched for every one below) in, `<outDir>/lcov.info` and `<outDir>/coverage-final.json` out. The lcov names its sources from the working directory. */
export type MergeCoverage = (args: { inputs: string[]; outDir: string }) => { reports: number; files: number };

/** The merge installed for the app at `root`, resolved from there like the presets the managed templates render from. */
export function installedMerge(root: string): MergeCoverage {
  try { return createRequire(path.join(root, 'package.json'))('@starci/jest-preset/merge').mergeCoverage as MergeCoverage; } catch (error) {
    throw new Error(`@starci/jest-preset/merge is not installed under ${root} (${(error as { code?: string; message: string }).code ?? (error as Error).message}); install the canon @starci/jest-preset`, { cause: error });
  }
}
