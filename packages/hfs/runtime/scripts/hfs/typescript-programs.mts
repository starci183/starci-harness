import path from 'node:path';
import type * as TypeScript from 'typescript';
import { withoutBuildArtifacts } from './program-artifacts.mjs';
import { slash } from '../lib/path-key.mjs';

// One TypeScript program per (compiler, root names, compiler options, project references) inside a program run, and
// one value per (kind, compiler, input) for what callers derive from those programs (the architecture context).
// A caller (canon-scan's architecture machine, a script checker) opens one run around its work and releases it after,
// so nothing built here outlives the run that built it. Outside a run every call
// builds afresh.
/** The caller's TypeScript compiler module. */
type TsApi = typeof import('typescript');

/** A tsconfig read by readTypeScriptProject: the parsed project, or null with the read error. */
export type ProjectRead =
  | { read: { config?: unknown; error: TypeScript.Diagnostic }; parsed: null }
  | { read: { config?: unknown; error?: undefined }; parsed: TypeScript.ParsedCommandLine };

/** Read and expand a tsconfig with the caller's TypeScript compiler, an optional tracked file reader and an optional test of which files it names are source. */
export function readTypeScriptProject(ts: TsApi, configFile: string, readFile: (file: string) => string | undefined = ts.sys.readFile, sourceOf: (folder: string, files: readonly string[]) => string[] = withoutBuildArtifacts): ProjectRead {
  const read = ts.readConfigFile(slash(configFile), readFile);
  if (read.error) return { read: read as typeof read & { error: TypeScript.Diagnostic }, parsed: null };
  const host = readFile === ts.sys.readFile ? ts.sys : { ...ts.sys, readFile };
  const parsed = ts.parseJsonConfigFileContent(read.config, host, path.dirname(configFile), undefined, configFile);
  // A build artifact the include globs reach (git ignores it, it is no generated code) is no root of the program: every checkout of one commit builds the same one.
  const fileNames = sourceOf(path.dirname(configFile), parsed.fileNames);
  return { read: read as typeof read & { error?: undefined }, parsed: fileNames.length === parsed.fileNames.length ? parsed : { ...parsed, fileNames } };
}

/** Resolve a project reference with the compiler's API, including older compiler fallback. */
export function typeScriptProjectReferencePath(ts: TsApi, reference: TypeScript.ProjectReference): string {
  if (typeof ts.resolveProjectReferencePath === 'function') return ts.resolveProjectReferencePath(reference);
  return path.extname(reference.path) ? reference.path : path.join(reference.path, 'tsconfig.json');
}

/** Resolve an import using the selected project's compiler options. */
export function resolveTypeScriptModule(ts: TsApi, specifier: string, from: string, options: TypeScript.CompilerOptions, host?: TypeScript.ModuleResolutionHost, cache?: TypeScript.ModuleResolutionCache): string | undefined {
  const resolverHost = host === undefined ? ts.sys : host;
  return ts.resolveModuleName(specifier, from, options, resolverHost, cache).resolvedModule?.resolvedFileName;
}
