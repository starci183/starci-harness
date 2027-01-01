// related-specs.mts - which unit specs load a file, for `starci app check --gate test --files`: the specs of the app's own Jest and every module Jest's own resolver reaches from
// each (with the project's moduleNameMapper, jest.mock targets and setup files). An import of a barrel leads to the files that define the names, as it does when the preset runs
// the spec (its straight imports), so a change of one file of a barrel does not name every spec that imports another.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { JEST_ROOT } from './test-family.mjs';

const PROJECT = 'unit';

/** The part of a Jest project config the closure needs. A project's `roots` are where its haste map finds its files. */
interface ProjectConfigLike {
  readonly rootDir: string;
  readonly displayName?: { readonly name?: string };
  readonly setupFiles?: readonly string[];
  readonly setupFilesAfterEnv?: readonly string[];
  readonly [key: string]: unknown;
}
interface JestContextLike {
  readonly hasteFS: { exists(file: string): boolean };
  readonly resolver: unknown;
}
interface RuntimeLike { createContext(config: ProjectConfigLike, options: Record<string, unknown>): Promise<JestContextLike> }
interface SearchSourceLike { findMatchingTests(pattern: string): { tests: { path: string }[] } }
/** What `straightImportsOf` of the preset answers for a file, as far as it is read: the files its straight imports load and the ones it names and does not load. */
interface Straightened { readonly targets: readonly string[]; readonly passed: readonly string[] }
type TypeScript = typeof import('typescript');
interface StraightModule { straightImportsOf(ts: TypeScript, config: ProjectConfigLike): (file: string) => Straightened }
interface DependencyResolverLike { resolve(file: string): string[] }
interface ReadConfigsResult { readonly configs: readonly ProjectConfigLike[]; readonly globalConfig: Readonly<Record<string, unknown>> }

/** The unit specs of an app and what each loads. All paths are app-relative posix. */
export interface SpecIndex {
  readonly specs: readonly string[];
  /** Every local module the spec loads, transitively, the setup files of the project included. Never a path under `node_modules`. */
  closureOf(spec: string): readonly string[];
}

/** The snapshot file Jest keeps beside a spec. */
export const snapshotOf = (spec: string): string => `${path.posix.dirname(spec)}/__snapshots__/${path.posix.basename(spec)}.snap`;

/** Every string a config holds. */
function stringsOf(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  return typeof value === 'object' && value !== null ? Object.values(value).flatMap(stringsOf) : [];
}

/** The files of the app (never of an installed package) that a config names: a transformer, a resolver, a global setup written in the repository. */
function configFiles(config: unknown, appRoot: string): string[] {
  const named = stringsOf(config).filter((value) => {
    if (!path.isAbsolute(value)) return false;
    const relative = path.relative(appRoot, value);
    return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative) && !isInstalled(relative) && fs.statSync(value, { throwIfNoEntry: false })?.isFile() === true;
  });
  return [...new Set(named.map((file) => path.resolve(file)))];
}

/** The Jest config files of the folder a run starts from. */
const jestConfigFiles = (root: string): string[] => fs.readdirSync(root).filter((name) => /^jest\.config\.[cm]?(?:js|ts|json)$/u.test(name)).map((name) => path.join(root, name));

const isInstalled = (file: string): boolean => file.split(/[\\/]/u).includes('node_modules');

/** The TypeScript the code of `folder` resolves, else the one beside this package. */
function typescriptFrom(folder: string): TypeScript {
  const own = createRequire(path.join(folder, 'package.json'));
  try { own.resolve('typescript'); } catch { return createRequire(import.meta.url)('typescript') as TypeScript; }
  return own('typescript') as TypeScript;
}

/** `read` asked once per file: many specs reach the same modules. */
function once<T>(read: (file: string) => T): (file: string) => T {
  const known = new Map<string, T>();
  return (file) => {
    if (!known.has(file)) known.set(file, read(file));
    return known.get(file) as T;
  };
}

/** A spec that puts a mock on a module loads what the source of each file says (the preset's runtime): a mock of a barrel must stand for whoever imports it. */
const mocks = (spec: string): boolean => /\bjest\s*\.\s*(?:mock|doMock|setMock|unstable_mockModule|enableAutomock|autoMockOn)\b/u.test(fs.readFileSync(spec, 'utf8'));

/** The specs of the app's own Jest, resolved from its back end, read in this process: its unit projects' configuration, search index, haste map and resolver. */
export async function indexSpecs(appRoot: string): Promise<SpecIndex> {
  const root = path.resolve(appRoot, JEST_ROOT);
  const fromApp = createRequire(path.join(root, 'package.json'));
  const fromJest = createRequire(fromApp.resolve('jest/package.json'));
  const fromCore = createRequire(fromJest.resolve('@jest/core'));
  const { SearchSource } = fromJest('@jest/core') as { SearchSource: new (context: JestContextLike) => SearchSourceLike };
  const { readConfigs } = fromCore('jest-config') as { readConfigs(argv: Record<string, unknown>, paths: string[]): Promise<ReadConfigsResult> };
  const Runtime = (fromCore('jest-runtime') as { default: RuntimeLike }).default;
  const { DependencyResolver } = fromCore('jest-resolve-dependencies') as { DependencyResolver: new (resolver: unknown, hasteFS: unknown, snapshotResolver: unknown) => DependencyResolverLike };
  let straight: StraightModule;
  try {
    straight = fromApp('@starci/jest-preset/straight-imports') as StraightModule;
  } catch (error) {
    throw new Error(`@starci/jest-preset/straight-imports is not installed under ${root} (${(error as { code?: string }).code ?? (error as Error).message}); install the canon @starci/jest-preset`, { cause: error });
  }
  const ts = typescriptFrom(root);

  interface Project { readonly config: ProjectConfigLike; readonly hasteFS: JestContextLike['hasteFS']; readonly written: (file: string) => readonly string[]; readonly followed: (file: string) => readonly string[] }
  const projects: Project[] = [];
  const found: string[] = [];
  let run: Readonly<Record<string, unknown>> = {};
  // The preset's config reads the working directory (the back end it describes), so it is read from the Jest root. Several projects may carry the name
  // (the back end's unit project and the one of the app's root packages, rooted at the app root): each keeps its own haste map and resolver.
  const previous = process.cwd();
  try {
    process.chdir(root);
    const { configs, globalConfig } = await readConfigs({ $0: 'jest', _: [], selectProjects: [PROJECT] }, [root]);
    run = globalConfig;
    for (const config of configs.filter((entry) => entry.displayName?.name === PROJECT)) {
      const context = await Runtime.createContext(config, { maxWorkers: 1, watchman: false, console: { log: () => undefined, warn: () => undefined, error: () => undefined } });
      found.push(...new SearchSource(context).findMatchingTests('').tests.map((spec) => spec.path));
      const resolver = new DependencyResolver(context.resolver, context.hasteFS, undefined), straightOf = straight.straightImportsOf(ts, config);
      const written = once((file) => resolver.resolve(file).filter((target) => !isInstalled(target)));
      const followed = once((file) => {
        const { passed, targets } = straightOf(file);
        return passed.length === 0 ? written(file) : [...new Set([...written(file).filter((target) => !passed.includes(target)), ...targets])];
      });
      projects.push({ config, hasteFS: context.hasteFS, written, followed });
    }
  } finally {
    process.chdir(previous);
  }
  const [first] = projects;
  if (first === undefined) throw new Error(`the Jest config under ${JEST_ROOT}/ has no project named ${PROJECT}`);

  const closureFrom = (roots: readonly string[], dependencies: (file: string) => readonly string[]): string[] => {
    const seen = new Set<string>(), queue = roots.filter((file) => !isInstalled(file));
    for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
      if (seen.has(file)) continue;
      seen.add(file);
      queue.push(...dependencies(file));
    }
    return [...seen];
  };
  // Every file of the app the config names (setup files, a global setup, a transformer of its own) is part of every spec's closure, with what it imports.
  const setup = new Map(projects.map((project) => [project, closureFrom([...(project.config.setupFiles ?? []), ...(project.config.setupFilesAfterEnv ?? []), ...jestConfigFiles(root), ...configFiles([project.config, run], path.resolve(appRoot))], project.followed)]));
  const relative = (file: string): string => path.relative(appRoot, file).split(path.sep).join('/');
  return {
    specs: found.map((file) => relative(path.resolve(file))).sort(),
    closureOf: once((spec) => {
      const file = path.resolve(appRoot, spec);
      // A module is resolved the way the project that runs its spec resolves it: the one whose haste map holds the spec.
      const owner = projects.find(({ hasteFS }) => hasteFS.exists(file)) ?? first;
      const own = closureFrom([file], mocks(file) ? owner.written : owner.followed);
      return [...new Set([...own, ...(setup.get(owner) ?? [])].map(relative))].filter((entry) => entry !== spec).sort();
    }),
  };
}
