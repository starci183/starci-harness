// leads.mts - every file the projects of one side reach, as a skeleton, and where each import leads.
import fs from 'node:fs';
import path from 'node:path';
import type { ModuleResolutionCache } from 'typescript';
import { isInside, slash } from '../architecture/config.mjs';
import type { ArchitectureConfig, TypeScriptApi } from '../architecture/config.mjs';
import { crossesSide } from '../architecture/side-boundary.mjs';
import { ASSET_EXTENSION, assetFileSpecifiers, isProductionFile, packageExported, pathAliasMatches, rootPackageEntries, rootPackageEntryDeclared, rootPackageOf, workspaceExportSources, workspaceMetadata, workspaceOf, workspaceSourceEntry } from '../architecture/typescript.mjs';
import type { ArchitectureError, WorkspaceRecord } from '../architecture/typescript.mjs';
import { resolveTypeScriptModule } from '../typescript-programs.mjs';
import { sameOrUnder } from '../../lib/path-key.mjs';
import type { Disk } from './disk.mjs';
import { readProjects } from './projects.mjs';
import type { Project } from './projects.mjs';
import { isSourceName, placeOf } from './skeleton.mjs';
import type { At, Skeleton, Use } from './skeleton.mjs';

/** One import between two files the machine judges, paths from the root of the side. */
export interface Link {
  readonly from: string;
  readonly to: string;
  readonly specifier: string;
  readonly at: At;
  readonly runtime: boolean;
  /** It is an `export … from`. */
  readonly reexport: boolean;
  /** Absent for a data file a template import takes in. */
  readonly use?: Use;
}

export interface SideReading {
  readonly projects: readonly Project[];
  /** The source the machine judges, sorted. */
  readonly files: ReadonlyMap<string, Skeleton>;
  /** What else the projects reach below the side: specs and declaration files. */
  readonly beside: ReadonlyMap<string, Skeleton>;
  /** Of each file its imports of other files, in the order of the text. */
  readonly links: ReadonlyMap<string, readonly Link[]>;
  /** The file of the side a specifier written in `from` leads to, or null: a package, a data file, nothing. */
  lead(from: string, specifier: string): string | null;
  /** The source files the `exports` of the workspace package at a folder of the side map. */
  packageEntries(folder: string): readonly string[];
  readonly errors: readonly ArchitectureError[];
}

export interface LeadsInput {
  readonly ts: TypeScriptApi;
  readonly config: ArchitectureConfig;
  readonly disk: Disk;
  /** The skeleton of a file by its absolute path; both sides and every project share one. */
  readonly skeletonOf: (absolute: string) => Skeleton;
}

const SCRIPT = /\.[cm]?jsx?$/iu;
const GENERATED = /(?:^|\/)__generated__(?:\/|$)/u;
const isInstalled = (absolute: string): boolean => slash(absolute).includes('/node_modules/');

/** Resolves the imports of one project, each question once. */
interface Resolver {
  readonly project: Project;
  isAlias(specifier: string): boolean;
  /** The absolute file with its links followed, or null. */
  resolve(from: string, specifier: string): string | null;
}

const resolverOf = ({ ts, disk }: LeadsInput, project: Project): Resolver => {
  const answers = new Map<string, string | null>();
  const cache: ModuleResolutionCache = ts.createModuleResolutionCache(project.folder, file => (ts.sys.useCaseSensitiveFileNames ? file : file.toLowerCase()), project.options);
  const isAlias = (specifier: string): boolean => pathAliasMatches(specifier, project.options.paths);
  return {
    project, isAlias,
    resolve(from, specifier) {
      const alias = `*\0${specifier}`;
      const key = `${path.dirname(from)}\0${specifier}`;
      const known = answers.get(alias) ?? answers.get(key);
      if (known !== undefined) return known;
      const found = resolveTypeScriptModule(ts, specifier, from, project.options, disk.host, cache);
      const answer = found === undefined ? null : disk.real(found);
      // An alias leads to one place from everywhere; only the search through `node_modules` hangs on where it starts.
      answers.set(answer !== null && isAlias(specifier) && !isInstalled(answer) ? alias : key, answer);
      return answer;
    },
  };
};

interface Workspaces { readonly records: WorkspaceRecord[]; readonly names: readonly string[] }
const readWorkspaces = (config: ArchitectureConfig): Workspaces => {
  const records = workspaceMetadata(config);
  return { records, names: [...new Set(records.flatMap(item => (item.name ? [item.name] : [])))] };
};

/** A file the projects reach, with the resolver of the project it belongs to. */
interface Known { readonly absolute: string; readonly rel: string; readonly resolver: Resolver; readonly skeleton: Skeleton }

/** Whether a specifier can name source of this repository. The rest are packages, and nobody asks where they lie. */
const canLeadInside = (config: ArchitectureConfig, names: readonly string[], resolver: Resolver, specifier: string): boolean => /^[./#]/u.test(specifier)
  || resolver.isAlias(specifier) || resolver.project.options.baseUrl !== undefined || names.some(name => sameOrUnder(specifier, name)) || rootPackageOf(config, specifier) !== null;

/** The compiler's walk over one project: its roots and what they reach, installed packages and the sources of a referenced project left out. */
const reach = (input: LeadsInput, names: readonly string[], resolver: Resolver, referenced: ReadonlySet<string>, found: (absolute: string, skeleton: Skeleton) => void): void => {
  const { config, disk, skeletonOf } = input;
  const { options, roots } = resolver.project;
  const isScriptRead = options.allowJs ?? options.checkJs ?? false;
  const files = new Set<string>();
  const add = (absolute: string | null): void => {
    if (absolute !== null && isSourceName(absolute) && !isInstalled(absolute) && !referenced.has(absolute) && (isScriptRead || !SCRIPT.test(absolute))) files.add(absolute);
  };
  for (const root of roots) if (isSourceName(root)) files.add(disk.real(root));
  // The set grows while it is walked.
  for (const file of files) {
    const skeleton = skeletonOf(file);
    found(file, skeleton);
    for (const use of skeleton.uses) if ((use.form !== 'require' || SCRIPT.test(file)) && canLeadInside(config, names, resolver, use.specifier)) add(resolver.resolve(file, use.specifier));
    for (const reference of skeleton.references ?? []) add(disk.real(path.resolve(path.dirname(file), reference)));
  }
};

const dataFiles = (folder: string, head: string, tail: string): string[] => (fs.statSync(folder, { throwIfNoEntry: false })?.isDirectory() ? assetFileSpecifiers(folder, head, tail) : []);

/** Asks each import of a file where it leads: a link, a finding, or nothing. */
const createJudge = (input: LeadsInput, workspaces: Workspaces, files: ReadonlyMap<string, Known>, errors: ArchitectureError[]) => {
  const { ts, config } = input;
  const sources = new Map<string, string | null>();
  const report = (file: Known, ruleId: string, at: At, message: string, specifier?: string): void => {
    errors.push({ ruleId, project: file.resolver.project.name, path: file.rel, ...placeOf(at), ...(specifier === undefined ? {} : { specifier }), message });
  };

  /** The source a workspace package is read at, never its build: an import resolves the same whether it was built or not. */
  const workspaceSource = (specifier: string): string | null => {
    let known = sources.get(specifier);
    if (known === undefined) sources.set(specifier, known = workspaces.records.filter(item => item.relative !== '.').map(item => workspaceSourceEntry(ts, item, specifier)).find(Boolean) ?? null);
    return known;
  };
  const isAsked = (file: Known, specifier: string): boolean => canLeadInside(config, workspaces.names, file.resolver, specifier);
  const target = (file: Known, specifier: string): string | null => (isAsked(file, specifier) ? workspaceSource(specifier) ?? file.resolver.resolve(file.absolute, specifier) : null);

  /** An import of a package of the app's root goes through its entry points, never past them. True when nothing is left to ask. */
  const isRootPackage = (file: Known, specifier: string, at: At): boolean => {
    const item = config.rootPackages?.length ? rootPackageOf(config, specifier) : null;
    if (item === null) return false;
    if (!rootPackageEntryDeclared(item, specifier)) {
      report(file, 'ARCH_INTERNAL_IMPORT_OUTSIDE', at, `Internal import ${specifier} reaches into the package ${item.name} past its package entry points; import ${rootPackageEntries(item).join(', ')} instead.`, specifier);
      return true;
    }
    // An entry point that an alias sends elsewhere is none: the boundary judges it.
    const found = file.resolver.resolve(file.absolute, specifier);
    return found === null || isInside(item.root, found);
  };

  const isOutside = (file: Known, specifier: string, at: At, found: string): boolean => {
    if (crossesSide(config, found)) {
      report(file, 'ARCH_INTERNAL_IMPORT_OUTSIDE', at, `Internal import ${specifier} leaves the ${path.basename(config.root)} side for ${slash(path.relative(config.packageRoot, found))}; nothing crosses the sides of an app.`, specifier);
      return true;
    }
    if (isInside(config.root, found) || (config.repository !== null && isInside(config.repository, found) && !isInstalled(found))) return false;
    report(file, 'ARCH_INTERNAL_IMPORT_OUTSIDE', at, `Internal import ${specifier} resolves outside the checked repository.`, specifier);
    return true;
  };

  const judgePackages = (file: Known, link: Link, found: string): void => {
    const from = workspaceOf(workspaces.records, file.absolute);
    const to = workspaceOf(workspaces.records, found);
    if (!from || !to || from === to) return;
    const refuse = (ruleId: string, message: string): void => {
      errors.push({ ruleId, path: link.from, ...placeOf(link.at), specifier: link.specifier, resolvedPath: link.to, message, fromPackage: from.name ?? from.relative, toPackage: to.name ?? to.relative });
    };
    if (!from.app && to.app) refuse('ARCH_PACKAGE_IMPORTS_APP', 'A reusable workspace package cannot depend on an application workspace.');
    if (!packageExported(ts, to, link.specifier, found)) refuse('ARCH_PACKAGE_EXPORT_BYPASS', 'Cross-package imports must use the target package name and a declared package export.');
  };

  const linkOf = (file: Known, specifier: string, at: At, runtime: boolean, use?: Use): Link | null => {
    if (!isAsked(file, specifier) || isRootPackage(file, specifier, at)) return null;
    const internal = specifier.startsWith('.') || file.resolver.isAlias(specifier) || workspaces.names.some(name => sameOrUnder(specifier, name));
    const found = target(file, specifier);
    if (found === null) {
      // `__generated__/` is written by the app's codegen step, which the compiler proves after it ran.
      if (internal && !ASSET_EXTENSION.test(specifier) && !GENERATED.test(specifier)) report(file, 'ARCH_INTERNAL_IMPORT_UNRESOLVED', at, `Internal import ${specifier} is not resolvable with ${file.resolver.project.name}.`, specifier);
      return null;
    }
    if (internal && isOutside(file, specifier, at, found)) return null;
    const to = files.get(found);
    if (!to) return null;
    const link: Link = { from: file.rel, to: to.rel, specifier, at, runtime, reexport: use?.form === 'export', ...(use ? { use } : {}) };
    judgePackages(file, link, found);
    return link;
  };

  const linksOf = (file: Known): Link[] => {
    const links = new Map<string, Link>();
    const add = (link: Link | null): void => { if (link) links.set(`${String(link.at)}\0${link.specifier}\0${link.to}`, link); };
    const refuse = (kind: string, at: At): void => { report(file, 'ARCH_DYNAMIC_DEPENDENCY_UNPROVEN', at, `${kind} must use a string-literal module name so architecture coverage can resolve its dependency.`); };
    for (const item of file.skeleton.unproven ?? []) refuse(item.kind, item.at);
    for (const use of file.skeleton.uses) add(linkOf(file, use.specifier, use.at, use.runtime, use));
    for (const folder of file.skeleton.folders ?? []) {
      const names = dataFiles(path.resolve(path.dirname(file.absolute), folder.head), folder.head, folder.tail);
      if (names.length === 0) refuse('dynamic import()', folder.from);
      for (const name of names) add(linkOf(file, name, folder.at, true));
    }
    return [...links.values()].filter(link => link.to !== link.from);
  };
  return { linksOf, target };
};

/** The deepest project around a file is its own; of two as deep, and for a file in no project's folder, the first. */
const rankOf = (project: Project, absolute: string): number => (isInside(project.folder, absolute) ? project.depth : -1);

/** Every file below the side its projects reach, each with its own project's resolver. */
const reachAll = (input: LeadsInput, workspaces: Workspaces, projects: readonly Project[], errors: ArchitectureError[]): Map<string, Known> => {
  const { config, disk } = input;
  const all = new Map<string, Known>();
  const roots = new Map(projects.map(project => [project.name, project.roots.map(root => disk.real(root))]));
  for (const project of projects) {
    const resolver = resolverOf(input, project);
    reach(input, workspaces.names, resolver, new Set(project.references.flatMap(name => roots.get(name) ?? [])), (absolute, skeleton) => {
      if (!isInside(config.root, absolute)) return;
      const known = all.get(absolute);
      const rel = slash(path.relative(config.root, absolute));
      if (!known || rankOf(project, absolute) > rankOf(known.resolver.project, absolute)) all.set(absolute, { absolute, rel, resolver, skeleton });
      for (const error of skeleton.errors ?? []) errors.push({ ruleId: 'ARCH_SYNTAX_INVALID', project: project.name, path: rel, ...placeOf(error.at), message: error.message });
    });
  }
  return all;
};

export function readSide(input: LeadsInput): SideReading {
  const { ts, config } = input;
  const { projects, errors } = readProjects(ts, config);
  const workspaces = readWorkspaces(config);
  const all = reachAll(input, workspaces, projects, errors);
  const order = new Intl.Collator().compare;
  const judged = [...all.values()].filter(file => isProductionFile(config.root, file.absolute)).sort((a, b) => order(a.absolute, b.absolute));
  const { linksOf, target } = createJudge(input, workspaces, new Map(judged.map(file => [file.absolute, file])), errors);
  const files = new Map(judged.map(file => [file.rel, file.skeleton]));
  const links = new Map(judged.map(file => [file.rel, linksOf(file)]));
  if (projects.length > 0 && judged.length === 0) errors.push({ ruleId: 'ARCH_NO_SOURCE', message: 'The configured TypeScript projects contain no production TypeScript or JavaScript source.' });
  const byRel = new Map([...all.values()].map(file => [file.rel, file]));
  const resolvers = projects.map(project => resolverOf(input, project));
  /** A file no project reaches, such as a spec: the project around it answers for it. */
  const knownOf = (rel: string): Known | null => {
    const known = byRel.get(rel);
    if (known) return known;
    const absolute = path.resolve(config.root, rel);
    let resolver: Resolver | undefined;
    for (const item of resolvers) if (!resolver || rankOf(item.project, absolute) > rankOf(resolver.project, absolute)) resolver = item;
    if (!resolver) return null;
    const file = { absolute, rel, resolver, skeleton: input.skeletonOf(absolute) };
    byRel.set(rel, file);
    return file;
  };
  const isOwn = (rel: string, found: string): boolean => isInside(config.root, found) || (rel.startsWith('../packages/') && isInside(path.join(config.packageRoot, 'packages'), found));
  return {
    projects, files, links, errors,
    beside: new Map([...byRel].filter(([rel]) => !files.has(rel)).map(([rel, file]) => [rel, file.skeleton])),
    packageEntries: folder => workspaces.records.filter(item => item.relative === folder).flatMap(item => workspaceExportSources(ts, item)).map(file => slash(path.relative(config.root, file))),
    lead(from, specifier) {
      const file = knownOf(from);
      const found = file ? target(file, specifier) : null;
      return found !== null && isOwn(from, found) ? slash(path.relative(config.root, found)) : null;
    },
  };
}
