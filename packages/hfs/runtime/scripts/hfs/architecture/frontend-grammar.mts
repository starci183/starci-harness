import fs from 'node:fs';
import path from 'node:path';
import { canonical, isInside } from './config.mjs';
import { unpinnedManifestOr } from '../../lib/unpinned-manifest.mjs';
import { exportTargetStrings, isUnshadowedCommonJsRequire, relativePath } from './typescript.mjs';
import { byCodeUnit } from '../../lib/list.mjs';
import { sameOrUnder } from '../../lib/path-key.mjs';
import type { Node, SourceFile, TypeChecker } from 'typescript';
import type { ArchitectureConfig, GrammarContext, TypeScriptApi } from './config.mjs';
import type { ArchitectureViolation } from './hfs-graph.mjs';
import type { TypeContext } from './type-context.mjs';
import type { ImportEdge, WorkspaceRecord } from './typescript.mjs';

/** The slice of a grammar package's package.json this check reads. */
interface GrammarManifest {
  name?: unknown;
  exports?: Record<string, unknown>;
  dependencies?: Record<string, unknown>;
  peerDependencies?: Record<string, unknown>;
  peerDependenciesMeta?: Record<string, unknown>;
}

/** A core-ext stylesheet of the grammar package (`<package>/core/ext/<name>.css`, e.g. graph.css, markdown.css). */
function coreExtStylesheet(packageName: string, specifier: string): boolean {
  const prefix = `${packageName}/core/ext/`;
  return specifier.startsWith(prefix) && /^[a-z0-9][a-z0-9-]*\.css$/u.test(specifier.slice(prefix.length));
}

/**
 * A core-ext code entry of the grammar package: `<package>/core/ext/<name>` or one declared sub-entry of it
 * (`core/ext/markdown/react`); never a stylesheet, which a TSX file does not import (contexts/code/fe/ui/one-stylesheet.yaml).
 */
function coreExtEntry(packageName: string, specifier: string): boolean {
  const prefix = `${packageName}/core/ext/`;
  return specifier.startsWith(prefix) && /^[a-z0-9][a-z0-9-]*(?:\/[a-z0-9][a-z0-9-]*)?$/u.test(specifier.slice(prefix.length));
}

/** The peers an install requires: every declared peer not marked `optional: true` in peerDependenciesMeta. */
function requiredPeers(manifest: GrammarManifest | null | undefined): string[] {
  const meta = manifest?.peerDependenciesMeta ?? {};
  return Object.keys(manifest?.peerDependencies ?? {}).filter(peer => {
    const entry = meta[peer];
    return !(entry !== null && typeof entry === 'object' && (entry as { optional?: unknown }).optional === true);
  });
}

/** One string-literal module name a source file references. */
interface LiteralModule {
  node: Node;
  specifier: string;
}

/** One consumer manifest of the grammar package with the install it resolves. */
interface GrammarConsumer {
  relative: string;
  root: string;
  packageRoot: string;
  packageManifest: GrammarManifest | null;
  manifest: GrammarManifest;
}

/** Builds one finding at a node of a source file; supplied by the frontend checker. */
export type MakeViolation = (config: ArchitectureConfig, sourceFile: SourceFile, node: Node, ruleId: string, message: string, extra?: Record<string, unknown>) => ArchitectureViolation;

/** What the per-source scan reads and updates. */
interface GrammarScan {
  config: ArchitectureConfig;
  context: TypeContext;
  grammar: GrammarContext;
  consumers: GrammarConsumer[];
  installs: GrammarConsumer[];
  allowed: Set<string>;
  violations: ArchitectureViolation[];
  makeViolation: MakeViolation;
}

function grammarExport(manifest: GrammarManifest | null | undefined, packageName: string, specifier: string): boolean {
  const key = specifier === packageName ? '.' : `.${specifier.slice(packageName.length)}`;
  const value = manifest?.exports?.[key];
  const targets = exportTargetStrings(value);
  return targets.length > 0 && targets.every(target => target.startsWith('./') && !target.includes('\\') && !target.split('/').includes('..'));
}

function grammarExportTargets(manifest: GrammarManifest | null | undefined, packageRoot: string, packageName: string, specifier: string): string[] {
  const key = specifier === packageName ? '.' : `.${specifier.slice(packageName.length)}`;
  return exportTargetStrings(manifest?.exports?.[key]).filter(target => target.startsWith('./') && !target.includes('\\') && !target.split('/').includes('..'))
    .map(target => canonical(path.resolve(packageRoot, target)));
}

function literalModules(ts: TypeScriptApi, sourceFile: SourceFile, checker: TypeChecker | null): LiteralModule[] {
  const modules: LiteralModule[] = [];
  const visit = (node: Node): void => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteralLike(node.moduleSpecifier)) {
      modules.push({ node: node.moduleSpecifier, specifier: node.moduleSpecifier.text });
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)
      && node.moduleReference.expression && ts.isStringLiteralLike(node.moduleReference.expression)) {
      modules.push({ node: node.moduleReference.expression, specifier: node.moduleReference.expression.text });
    } else if (ts.isCallExpression(node) && node.arguments.length > 0 && node.arguments[0] !== undefined && ts.isStringLiteralLike(node.arguments[0])
      && (node.expression.kind === ts.SyntaxKind.ImportKeyword || isUnshadowedCommonJsRequire(ts, checker, node.expression))) {
      modules.push({ node: node.arguments[0], specifier: node.arguments[0].text });
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return modules;
}

function cssImports(content: string): { specifier: string; index: number }[] {
  const imports: { specifier: string; index: number }[] = [];
  const withoutComments = content.replace(/\/\*[\s\S]*?\*\//g, match => match.replace(/[^\r\n]/g, ' '));
  const pattern = new RegExp([String.raw`@import\s+(?:url\(\s*(?:(["'])`, String.raw`(.*?)\1|([^\s)]+))\s*\)|(["'])(.*?)\4)`].join(''), 'gi');
  for (const match of withoutComments.matchAll(pattern)) {
    const specifier = match[2] ?? match[3] ?? match[5];
    if (specifier === undefined || match.index === undefined) continue; // one alternative of the pattern always matches
    imports.push({ specifier, index: match.index });
  }
  return imports;
}

function installRootFor(config: ArchitectureConfig): string {
  return config.packageRoot ?? config.root;
}

function installedPackageRoot(installRoot: string, packageName: string, from: string): string {
  for (let dir = from; isInside(installRoot, dir); dir = path.dirname(dir)) {
    const candidate = path.join(dir, 'node_modules', ...packageName.split('/'));
    if (fs.existsSync(path.join(candidate, 'package.json'))) return candidate;
    if (dir === installRoot || path.dirname(dir) === dir) break;
  }
  return path.join(installRoot, 'node_modules', ...packageName.split('/'));
}

function grammarConsumers(config: ArchitectureConfig, grammar: GrammarContext, local: WorkspaceRecord | undefined, installRoot: string): GrammarConsumer[] {
  return grammar.consumerManifests.map((relative): GrammarConsumer => {
    const root = path.dirname(path.join(config.root, ...relative.split('/')));
    const packageRoot = local?.root ?? installedPackageRoot(installRoot, grammar.package, root);
    return { relative, root, packageRoot, packageManifest: unpinnedManifestOr(path.join(packageRoot, 'package.json')),
      manifest: unpinnedManifestOr(path.join(config.root, ...relative.split('/'))) ?? {} };
  });
}

function uniqueGrammarInstalls(consumers: GrammarConsumer[]): GrammarConsumer[] {
  return [...new Map(consumers.map((consumer): [string, GrammarConsumer] => [consumer.packageRoot, consumer])).values()];
}

function grammarPackageRoot(installs: GrammarConsumer[], local: WorkspaceRecord | undefined, installRoot: string, packageName: string): string {
  return installs[0]?.packageRoot ?? local?.root ?? path.join(installRoot, 'node_modules', ...packageName.split('/'));
}

function addInstallContractProblems(install: GrammarConsumer, installs: GrammarConsumer[], grammar: GrammarContext, configRoot: string, problems: string[]): void {
  const where = installs.length > 1 ? ` (as ${install.relative} resolves it, ${relativePath(configRoot, install.packageRoot)})` : '';
  if (install.packageManifest?.name !== grammar.package) problems.push(`installed package ${grammar.package} is unavailable or has a different name${where}`);
  if (!grammarExport(install.packageManifest, grammar.package, grammar.entry)) problems.push(`${grammar.entry} is not a safe declared package export${where}`);
  if (!grammarExport(install.packageManifest, grammar.package, grammar.styleEntry)) problems.push(`${grammar.styleEntry} is not a safe declared style export${where}`);
  // Optional peers (peerDependenciesMeta optional: true, the core ext's libraries) are no part of the contract;
  // the required ones must equal the selected peers exactly.
  const actualPeers = requiredPeers(install.packageManifest).sort(byCodeUnit);
  const selectedPeers = [...grammar.peers].sort(byCodeUnit);
  if (JSON.stringify(actualPeers) !== JSON.stringify(selectedPeers)) {
    problems.push(`${grammar.package} required peerDependencies (those not optional in peerDependenciesMeta) must exactly match the selected peers ${selectedPeers.join(', ')}${where}`);
  }
}

function addConsumerDependencyProblems(grammar: GrammarContext, consumers: GrammarConsumer[], problems: string[]): void {
  for (const consumer of consumers) if (!Object.hasOwn(consumer.manifest.dependencies ?? {}, grammar.package)) {
    problems.push(`${consumer.relative} does not declare ${grammar.package} as a runtime dependency`);
  }
  for (const peer of grammar.peers) {
    for (const consumer of consumers) if (!Object.hasOwn(consumer.manifest.dependencies ?? {}, peer) && !Object.hasOwn(consumer.manifest.peerDependencies ?? {}, peer)) {
      problems.push(`${consumer.relative} does not declare Grammar peer ${peer}`);
    }
  }
}

/**
 * Beside the selected style entry, a style source may import a core-ext stylesheet (`<package>/core/ext/<name>.css`)
 * that the Grammar install it resolves declares as a safe package export (graph.css, markdown.css). The install is the
 * one of the consumer owning the source; a source no consumer owns needs every install to declare it.
 */
function extStylesheetAllowed(grammar: GrammarContext, consumers: GrammarConsumer[], installs: GrammarConsumer[], sourceFile: string, specifier: string): boolean {
  if (!coreExtStylesheet(grammar.package, specifier)) return false;
  const owner = grammarOwner(consumers, sourceFile);
  const judged = owner ? [owner] : installs;
  return judged.length > 0 && judged.every(install => grammarExport(install.packageManifest, grammar.package, specifier));
}

/**
 * The lock-layer declaration of the grammar package (`<package>/layers.css`): the `@layer` order every app `globals.css`
 * imports first, before `tailwindcss` (stylelint `starci/globals-shape`, `fe-style-token-only`). It carries no rules, only the order, so it
 * is part of every family's style contract; admitted when the Grammar install the source resolves declares it as a safe export.
 */
function layersStylesheetAllowed(grammar: GrammarContext, consumers: GrammarConsumer[], installs: GrammarConsumer[], sourceFile: string, specifier: string): boolean {
  if (specifier !== `${grammar.package}/layers.css`) return false;
  const owner = grammarOwner(consumers, sourceFile);
  const judged = owner ? [owner] : installs;
  return judged.length > 0 && judged.every(install => grammarExport(install.packageManifest, grammar.package, specifier));
}

/**
 * A stylesheet of the selected family's own (its base sheet `<package>/<family>/styles.css` or its optional palette `theme.css`) that the
 * Grammar install the source resolves declares as a safe package export; judged like a core-ext stylesheet. `themes` admits the palettes too.
 */
function familyStylesheetAllowed(grammar: GrammarContext, consumers: GrammarConsumer[], installs: GrammarConsumer[], sourceFile: string, specifier: string, themes: boolean): boolean {
  if (specifier === grammar.styleEntry || !(grammar.styleEntries.includes(specifier) || (themes && grammar.themeEntries.includes(specifier)))) return false;
  const owner = grammarOwner(consumers, sourceFile);
  const judged = owner ? [owner] : installs;
  return judged.length > 0 && judged.every(install => grammarExport(install.packageManifest, grammar.package, specifier));
}

function addGrammarStyleProblems(config: ArchitectureConfig, grammar: GrammarContext, consumers: GrammarConsumer[], installs: GrammarConsumer[], problems: string[], styleBypasses: ArchitectureViolation[]): void {
  for (const source of grammar.styleSources) {
    const sourceFile = path.join(config.root, ...source.split('/'));
    const content = fs.readFileSync(sourceFile, 'utf8');
    const grammarStyles = cssImports(content).filter(item => item.specifier === grammar.package || item.specifier.startsWith(`${grammar.package}/`));
    const base = (specifier: string): boolean => specifier === grammar.styleEntry || familyStylesheetAllowed(grammar, consumers, installs, sourceFile, specifier, false);
    if (!grammarStyles.some(item => base(item.specifier))) problems.push(`${source} does not import ${grammar.styleEntries.join(' or ')}`);
    for (const imported of grammarStyles) {
      if (imported.specifier === grammar.styleEntry || familyStylesheetAllowed(grammar, consumers, installs, sourceFile, imported.specifier, true)
        || extStylesheetAllowed(grammar, consumers, installs, sourceFile, imported.specifier)
        || layersStylesheetAllowed(grammar, consumers, installs, sourceFile, imported.specifier)) continue;
      problems.push(`${source} imports Grammar style ${imported.specifier} outside the selected style entries, the family theme, the lock-layer order and the declared core-ext stylesheets`);
      styleBypasses.push({ ruleId: 'ARCH_GRAMMAR_EXPORT_BYPASS', path: source,
        line: content.slice(0, imported.index).split(/\r?\n/u).length, column: 1, package: grammar.package, specifier: imported.specifier,
        message: `Style source must use a selected Grammar style entry (${styleContract(grammar)}), beside which only the lock-layer order (${grammar.package}/layers.css) and a core-ext stylesheet (${grammar.package}/core/ext/<name>.css) the installed Grammar exports may be imported; ${imported.specifier} is outside that contract.` });
    }
  }
}

/** The style entries a message names: the base sheets, then the optional family theme. */
function styleContract(grammar: GrammarContext): string {
  return [...grammar.styleEntries, ...grammar.themeEntries.map(entry => `${entry} (optional)`)].join(', ');
}

function grammarOwner(consumers: GrammarConsumer[], fileName: string): GrammarConsumer | null {
  return consumers.filter(consumer => isInside(consumer.root, fileName))
    .sort((a, b) => b.root.length - a.root.length)[0] ?? null;
}

function sourceEdges(context: TypeContext, sourceFile: SourceFile): Map<number, ImportEdge> {
  return new Map((context.edges.get(path.resolve(sourceFile.fileName)) ?? []).map((edge): [number, ImportEdge] => [edge.node.getStart(sourceFile), edge]));
}

function grammarReferenceAllowed(reference: LiteralModule, sourceFile: SourceFile, owner: GrammarConsumer, edgesByStart: Map<number, ImportEdge>, grammar: GrammarContext, allowed: Set<string>): boolean {
  // Beside the selected entries, a core-ext code entry the install this source resolves declares as a safe export.
  // Beside them, the family's own code entry (`@starci/grammar/<family>`) where that install exports it.
  const exported = grammarExport(owner.packageManifest, grammar.package, reference.specifier);
  const extEntry = coreExtEntry(grammar.package, reference.specifier) && exported;
  const familyEntry = grammar.entries.includes(reference.specifier) && exported;
  if (!allowed.has(reference.specifier) && !extEntry && !familyEntry) return false;
  const edge = edgesByStart.get(reference.node.getStart(sourceFile));
  const expected = grammarExportTargets(owner.packageManifest, owner.packageRoot, grammar.package, reference.specifier);
  return !edge || expected.includes(canonical(edge.to));
}

function reportGrammarReference(scan: GrammarScan, sourceFile: SourceFile, reference: LiteralModule, owner: GrammarConsumer, edgesByStart: Map<number, ImportEdge>): void {
  const { config, grammar, allowed, violations, makeViolation } = scan;
  if (!sameOrUnder(reference.specifier, grammar.package)) return;
  if (grammarReferenceAllowed(reference, sourceFile, owner, edgesByStart, grammar, allowed)) return;
  violations.push(makeViolation(config, sourceFile, reference.node, 'ARCH_GRAMMAR_EXPORT_BYPASS',
    `Product source must import a selected Grammar code entry (${grammar.entries.join(', ')}), its style entries (${styleContract(grammar)}) or a core-ext entry (${grammar.package}/core/ext/<name>) the installed Grammar exports; ${reference.specifier} is outside that contract.`,
    { specifier: reference.specifier, package: grammar.package }));
}

function inspectGrammarSource(scan: GrammarScan, sourceFile: SourceFile): void {
  const { context, consumers, installs } = scan;
  if (installs.some(install => isInside(install.packageRoot, sourceFile.fileName))) return;
  const owner = grammarOwner(consumers, sourceFile.fileName);
  if (!owner) return;
  const edgesByStart = sourceEdges(context, sourceFile);
  const references = literalModules(context.ts, sourceFile, context.checkerFor(sourceFile.fileName));
  for (const reference of references) reportGrammarReference(scan, sourceFile, reference, owner, edgesByStart);
}

function addGrammarContractFinding(config: ArchitectureConfig, grammar: GrammarContext, manifestFile: string, problems: string[], violations: ArchitectureViolation[]): void {
  if (!problems.length) return;
  violations.push({
    ruleId: 'ARCH_GRAMMAR_CONTRACT_INVALID',
    path: fs.existsSync(manifestFile) && isInside(config.root, manifestFile) ? relativePath(config.root, manifestFile) : 'package.json',
    line: 1,
    column: 1,
    package: grammar.package,
    message: `Grammar contract is invalid: ${problems.join('; ')}.`,
  });
}

export function checkGrammar(config: ArchitectureConfig, context: TypeContext, makeViolation: MakeViolation): ArchitectureViolation[] {
  const grammar = config.frontend.grammar;
  if (!grammar) return [];
  const violations: ArchitectureViolation[] = [];
  const local = context.workspaces.find(workspace => workspace.name === grammar.package);
  // Node resolution per consumer: in an npm-workspaces monorepo a consumer whose range differs from the
  // hoisted copy gets its own apps/<app>/node_modules/<package> (one consumer: apps/app on 0.5.0 beside a hoisted
  // 0.4.11). Every consumer is judged against the copy it actually resolves, never the hoisted one alone.
  // An app installs once, at its root (config.packageRoot): a side folder has no node_modules of its own.
  const installRoot = installRootFor(config);
  const consumers = grammarConsumers(config, grammar, local, installRoot);
  const installs = uniqueGrammarInstalls(consumers);
  const packageRoot = grammarPackageRoot(installs, local, installRoot, grammar.package);
  const manifestFile = path.join(packageRoot, 'package.json');
  const contractProblems: string[] = [];
  const styleBypasses: ArchitectureViolation[] = [];
  for (const install of installs) addInstallContractProblems(install, installs, grammar, config.root, contractProblems);
  addConsumerDependencyProblems(grammar, consumers, contractProblems);
  addGrammarStyleProblems(config, grammar, consumers, installs, contractProblems, styleBypasses);
  addGrammarContractFinding(config, grammar, manifestFile, contractProblems, violations);
  const allowed = new Set([grammar.entry, grammar.styleEntry]);
  violations.push(...styleBypasses);
  const scan: GrammarScan = { config, context, grammar, consumers, installs, allowed, violations, makeViolation };
  for (const sourceFile of context.files) inspectGrammarSource(scan, sourceFile);
  return violations;
}
