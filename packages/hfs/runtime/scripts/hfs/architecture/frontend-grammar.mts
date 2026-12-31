import fs from 'node:fs';
import path from 'node:path';
import { isInside } from './config.mjs';
import { unpinnedManifestOr } from '../../lib/unpinned-manifest.mjs';
import { exportTargetStrings, relativePath } from './typescript.mjs';
import { byCodeUnit } from '../../lib/list.mjs';
import type { ArchitectureConfig, GrammarContext } from './config.mjs';
import type { ArchitectureViolation } from './hfs-graph.mjs';
import type { TypeContext } from './type-context.mjs';
import type { WorkspaceRecord } from './typescript.mjs';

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

/** The peers an install requires: every declared peer not marked `optional: true` in peerDependenciesMeta. */
function requiredPeers(manifest: GrammarManifest | null | undefined): string[] {
  const meta = manifest?.peerDependenciesMeta ?? {};
  return Object.keys(manifest?.peerDependencies ?? {}).filter(peer => {
    const entry = meta[peer];
    return !(entry !== null && typeof entry === 'object' && (entry as { optional?: unknown }).optional === true);
  });
}

/** One consumer manifest of the grammar package with the install it resolves. */
interface GrammarConsumer {
  relative: string;
  root: string;
  packageRoot: string;
  packageManifest: GrammarManifest | null;
  manifest: GrammarManifest;
}

function grammarExport(manifest: GrammarManifest | null | undefined, packageName: string, specifier: string): boolean {
  const key = specifier === packageName ? '.' : `.${specifier.slice(packageName.length)}`;
  const value = manifest?.exports?.[key];
  const targets = exportTargetStrings(value);
  return targets.length > 0 && targets.every(target => target.startsWith('./') && !target.includes('\\') && !target.split('/').includes('..'));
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

function addGrammarStyleProblems(config: ArchitectureConfig, grammar: GrammarContext, consumers: GrammarConsumer[], installs: GrammarConsumer[], problems: string[]): void {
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
    }
  }
}

function grammarOwner(consumers: GrammarConsumer[], fileName: string): GrammarConsumer | null {
  return consumers.filter(consumer => isInside(consumer.root, fileName))
    .sort((a, b) => b.root.length - a.root.length)[0] ?? null;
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

export function checkGrammar(config: ArchitectureConfig, context: Pick<TypeContext, 'workspaces'>): ArchitectureViolation[] {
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
  for (const install of installs) addInstallContractProblems(install, installs, grammar, config.root, contractProblems);
  addConsumerDependencyProblems(grammar, consumers, contractProblems);
  addGrammarStyleProblems(config, grammar, consumers, installs, contractProblems);
  addGrammarContractFinding(config, grammar, manifestFile, contractProblems, violations);
  return violations;
}
