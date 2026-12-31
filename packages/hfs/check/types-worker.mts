// types-worker.mts - one program judged by the native compiler (TypeScript 7), in a child of its own: `<compiler module> <tsconfig>`, run from the app root, prints
// `{ files, findings }` as JSON. It is `tsc -p <tsconfig> --noEmit` with one difference: a root file that is a build artifact (runtime/scripts/hfs/check/program-artifacts.mts) is
// left out, so every checkout of one commit judges the same program. An import of a build output still resolves to it.
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type * as Native from '@typescript/native/sync';
import { withoutBuildArtifacts } from '../runtime/scripts/hfs/check/program-artifacts.mjs';
import type { Finding } from './types.mjs';

/** What the child prints. */
export interface ProgramVerdict {
  /** How many files the program was built from, its imports not counted. */
  readonly files: number;
  readonly findings: readonly Finding[];
}

const ERROR = 1;

/** The message with the reasons under it, one a line, as `tsc` prints them. */
const messageOf = (diagnostic: Native.Diagnostic): string => [diagnostic.text, ...(diagnostic.messageChain ?? []).map((each) => messageOf(each))].join('\n');

/** The diagnostics `tsc --noEmit` reports, in its order: what does not parse ends the run, and the declarations are asked for when nothing else is wrong. */
function diagnosticsOf(program: Native.Program, declares: boolean): readonly Native.Diagnostic[] {
  const unparsed = program.getSyntacticDiagnostics();
  const settings = [...program.getConfigFileParsingDiagnostics(), ...unparsed, ...program.getProgramDiagnostics()];
  if (unparsed.length > 0) return settings;
  const found = [...settings, ...program.getGlobalDiagnostics(), ...program.getSemanticDiagnostics()];
  return found.length === 0 && declares ? program.getDeclarationDiagnostics() : found;
}

function judge(native: typeof Native, tsconfig: string): ProgramVerdict {
  const root = process.cwd();
  const config = path.resolve(root, tsconfig);
  const local = (file: string): string => path.relative(root, file).split(path.sep).join('/');
  const api = new native.API({ cwd: root });
  try {
    const parsed = api.parseConfigFile(config);
    const files = withoutBuildArtifacts(path.dirname(config), parsed.fileNames);
    const options = { ...parsed.options, noEmit: true };
    const program = api.createProgram(files, options, { projectReferences: parsed.projectReferences, configFileParsingDiagnostics: [...parsed.errors] });
    const declares = parsed.options.declaration === true || parsed.options.composite === true;
    const findings = diagnosticsOf(program, declares).filter((diagnostic) => diagnostic.category === ERROR).map((diagnostic) => ({
      path: diagnostic.fileName === undefined ? local(config) : local(diagnostic.fileName),
      line: (diagnostic.startPosition?.line ?? 0) + 1,
      column: (diagnostic.startPosition?.character ?? 0) + 1,
      rule: `TS${String(diagnostic.code)}`,
      message: messageOf(diagnostic),
    }));
    return { files: files.length, findings };
  } finally {
    api.close();
  }
}

const [compiler, tsconfig] = process.argv.slice(2);
if (compiler === undefined || tsconfig === undefined) throw new Error('types-worker: usage: types-worker <compiler module> <tsconfig>');
process.stdout.write(JSON.stringify(judge(await import(pathToFileURL(compiler).href) as typeof Native, tsconfig)));
