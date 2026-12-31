import type { CompilerOptions, Program, SourceFile, TypeChecker } from 'typescript';
import type { TypeScriptApi } from './config.mjs';
import type { ArchitectureError, ImportEdge, LoadedTypeScript, WorkspaceRecord } from './typescript.mjs';

/** One parsed tsconfig with its compiler program. */
interface TypeScriptProject {
  relative: string;
  program: Program;
  options: CompilerOptions;
}

/** The program context every checker receives: parsed projects, the production source files, the import graph and workspace metadata. */
export interface TypeContext {
  loaded: LoadedTypeScript;
  errors: ArchitectureError[];
  files: SourceFile[];
  edges: Map<string, ImportEdge[]>;
  programs: Program[];
  program: Program | null;
  projects: TypeScriptProject[];
  ts: TypeScriptApi;
  workspaces: WorkspaceRecord[];
  checkerFor: (file: string) => TypeChecker;
  workspaceOf: (file: string) => WorkspaceRecord | null;
}
