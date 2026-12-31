// projects.mts - the TypeScript projects of a side: the files each one names and the options its imports are resolved with.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { CompilerOptions } from 'typescript';
import { isInside, slash } from '../architecture/config.mjs';
import type { ArchitectureConfig, TypeScriptApi } from '../architecture/config.mjs';
import { compilerError } from '../architecture/typescript.mjs';
import type { ArchitectureError } from '../architecture/typescript.mjs';
import { isGeneratedCode } from '../check/program-artifacts.mjs';
import { readTypeScriptProject, typeScriptProjectReferencePath } from '../check/typescript-programs.mjs';

export interface Project {
  /** The tsconfig, from the root of the side. */
  readonly name: string;
  /** Its folder, absolute, and how many names its path has: the deepest project around a file is the file's own. */
  readonly folder: string;
  readonly depth: number;
  readonly options: CompilerOptions;
  /** The files it names, absolute. */
  readonly roots: readonly string[];
  /** The tsconfigs it refers to, by `name`. */
  readonly references: readonly string[];
}

const EVERY_FILE = 64 * 1024 * 1024;

/** Takes the build artifacts out of the files a tsconfig names: what git neither tracks nor would take in, but for generated code. One question to git for the whole app; outside a repository nothing is one. */
const sourceFilter = (root: string): ((folder: string, files: readonly string[]) => string[]) => {
  const answer = spawnSync('git', ['-C', root, 'ls-files', '-co', '--exclude-standard', '-z'], { encoding: 'utf8', maxBuffer: EVERY_FILE, windowsHide: true });
  if (answer.error !== undefined || answer.status !== 0) return (_folder, files) => [...files];
  const listed = new Set(answer.stdout.split('\0'));
  // Git answers for what lies below the root of the app; a file beyond it is kept, as its own repository tracks it.
  return (_folder, files) => files.filter(file => !isInside(root, file) || isGeneratedCode(file) || listed.has(slash(path.relative(root, file))));
};

const readOne = (ts: TypeScriptApi, config: ArchitectureConfig, name: string, sourceOf: ReturnType<typeof sourceFilter>, errors: ArchitectureError[]): Project | null => {
  const file = path.join(config.root, ...name.split('/'));
  if (!fs.existsSync(file)) {
    errors.push({ ruleId: 'ARCH_TSCONFIG_MISSING', project: name, message: `${name} does not exist.` });
    return null;
  }
  const { read, parsed } = readTypeScriptProject(ts, file, ts.sys.readFile, sourceOf);
  const wrong = parsed === null ? [read.error] : parsed.errors;
  errors.push(...wrong.map(item => compilerError(ts, config.root, item, name)));
  if (parsed === null || wrong.length > 0) return null;
  const references = (parsed.projectReferences ?? []).flatMap(reference => {
    const target = path.resolve(typeScriptProjectReferencePath(ts, reference));
    if (isInside(config.root, target)) return [slash(path.relative(config.root, target))];
    errors.push({ ruleId: 'ARCH_TSCONFIG_REFERENCE_OUTSIDE', project: name, message: `Project reference leaves the repository: ${slash(path.relative(config.root, target))}.` });
    return [];
  });
  return { name, folder: path.dirname(file), depth: name.split('/').length, options: parsed.options, roots: parsed.fileNames.map(item => path.resolve(item)), references };
};

/** The projects of the configuration and those they refer to, each once. */
export function readProjects(ts: TypeScriptApi, config: ArchitectureConfig): { projects: Project[]; errors: ArchitectureError[] } {
  const errors: ArchitectureError[] = [];
  const projects: Project[] = [];
  const names = new Set(config.projects);
  const sourceOf = sourceFilter(config.packageRoot);
  for (const name of names) {
    const project = readOne(ts, config, name, sourceOf, errors);
    if (!project) continue;
    projects.push(project);
    for (const reference of project.references) names.add(reference);
  }
  return { projects, errors };
}
