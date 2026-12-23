// The child process of one whole-program analysis of a side (side-analysis.mts): reads its job, runs the analysis with the app's own TypeScript and writes the answer as JSON.
import fs from 'node:fs';
import { checkArchitecture } from '../runtime/scripts/hfs/architecture/index.mjs';
import { unusedSymbolFindings } from '../runtime/scripts/hfs/rules/unused-symbol.mjs';
import type { SideAnalysis, SideAnalysisAnswer, SideAnalysisJob } from './side-analysis.mjs';

const run = (analysis: SideAnalysis): unknown => (analysis.step === 'machine'
  ? checkArchitecture({ repositoryRoot: analysis.sideRoot, surface: 'check', nativeLint: analysis.nativeLint === undefined ? undefined : new Set(analysis.nativeLint) })
  : unusedSymbolFindings({ repoRoot: analysis.sideRoot, files: [...analysis.files], repo: analysis.profile === undefined ? {} : { profile: analysis.profile }, ts: undefined }));

const { analysis, answer } = JSON.parse(fs.readFileSync(process.argv[2] as string, 'utf8')) as SideAnalysisJob;
let result: SideAnalysisAnswer;
try { result = { value: run(analysis) }; } catch (error) { result = { error: String((error as { message?: unknown } | null | undefined)?.message ?? error) }; }
fs.writeFileSync(answer, JSON.stringify(result));
