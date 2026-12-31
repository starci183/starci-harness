// fe-grammar.mts - the Grammar of an app: its install and style contract, and the entries product source may import.
import path from 'node:path';
import { canonical, isInside, type ArchitectureConfig, type GrammarContext } from '../../architecture/config.mjs';
import { checkGrammar } from '../../architecture/frontend-grammar.mjs';
import type { TypeContext } from '../../architecture/type-context.mjs';
import { exportTargetStrings, workspaceMetadata, type WorkspaceRecord } from '../../architecture/typescript.mjs';
import { sameOrUnder } from '../../../lib/path-key.mjs';
import { unpinnedManifestOr } from '../../../lib/unpinned-manifest.mjs';
import type { TreeRule } from '../rule.mjs';
import { atOf } from '../skeleton.mjs';
import { feTreeOf, referencesOf } from './fe-kit.mjs';

const BYPASS = 'ARCH_GRAMMAR_EXPORT_BYPASS';

interface Manifest { readonly exports?: Record<string, unknown> }
interface Consumer { readonly root: string; readonly packageRoot: string; readonly manifest: Manifest | null }

const isSafe = (target: string): boolean => target.startsWith('./') && !target.includes('\\') && !target.split('/').includes('..');
const exportsOf = (manifest: Manifest | null, name: string, specifier: string): readonly string[] => exportTargetStrings(manifest?.exports?.[specifier === name ? '.' : `.${specifier.slice(name.length)}`]);
/** Whether an install declares the specifier as a safe package export. */
const isExported = (manifest: Manifest | null, name: string, specifier: string): boolean => {
  const targets = exportsOf(manifest, name, specifier);
  return targets.length > 0 && targets.every(isSafe);
};
/** `<package>/core/ext/<name>` or one declared sub-entry of it; never a stylesheet. */
const isExtEntry = (name: string, specifier: string): boolean => specifier.startsWith(`${name}/core/ext/`) && /^[a-z0-9][a-z0-9-]*(?:\/[a-z0-9][a-z0-9-]*)?$/u.test(specifier.slice(`${name}/core/ext/`.length));

/** Each consumer manifest with the copy of the Grammar it resolves. */
const consumersOf = (config: ArchitectureConfig, grammar: GrammarContext, local: WorkspaceRecord | undefined): readonly Consumer[] => {
  const installRoot = config.packageRoot;
  const installed = (from: string): string => {
    for (let dir = from; isInside(installRoot, dir); dir = path.dirname(dir)) {
      const candidate = path.join(dir, 'node_modules', ...grammar.package.split('/'));
      if (unpinnedManifestOr(path.join(candidate, 'package.json')) !== null) return candidate;
      if (dir === installRoot || path.dirname(dir) === dir) break;
    }
    return path.join(installRoot, 'node_modules', ...grammar.package.split('/'));
  };
  return grammar.consumerManifests.map((relative) => {
    const root = path.dirname(path.join(config.root, ...relative.split('/')));
    const packageRoot = local?.root ?? installed(root);
    return { root, packageRoot, manifest: unpinnedManifestOr(path.join(packageRoot, 'package.json')) };
  });
};

/** The contract of the install and of the style sources: manifests and CSS, which the old judge reads with no program. */
const contract: TreeRule = {
  codes: ['ARCH_GRAMMAR_CONTRACT_INVALID', BYPASS], sides: ['fe'],
  judge({ tree, report }) {
    const { config } = tree;
    // reason: with no source files the old judge reads the workspaces of the context and nothing else of it
    const context = { workspaces: workspaceMetadata(config), files: [] } as unknown as TypeContext;
    for (const finding of checkGrammar(config, context, () => { throw new Error('no source is judged here'); })) {
      report(finding.ruleId, finding.path ?? null, finding.line === undefined ? null : atOf(finding.line, finding.column ?? 1), finding.message);
    }
  },
};

/** The imports of product source: a selected code entry, a style entry, or a core-ext entry the install exports. */
const entries: TreeRule = {
  codes: [BYPASS], sides: ['fe'],
  judge({ tree, report }) {
    const { config } = tree;
    const grammar = config.frontend.grammar;
    if (!grammar) return;
    const consumers = consumersOf(config, grammar, workspaceMetadata(config).find(item => item.name === grammar.package));
    const allowed = new Set([grammar.entry, grammar.styleEntry]);
    const styles = [...grammar.styleEntries, ...grammar.themeEntries.map(item => `${item} (optional)`)].join(', ');
    for (const file of feTreeOf(tree).files.values()) {
      const absolute = path.join(config.root, ...file.rel.split('/'));
      if (consumers.some(item => isInside(item.packageRoot, absolute))) continue;
      const owner = consumers.filter(item => isInside(item.root, absolute)).sort((a, b) => b.root.length - a.root.length)[0];
      if (!owner) continue;
      for (const use of referencesOf(file.skeleton)) {
        const { specifier } = use;
        if (!sameOrUnder(specifier, grammar.package)) continue;
        const exported = isExported(owner.manifest, grammar.package, specifier);
        const isAllowed = allowed.has(specifier) || (exported && (isExtEntry(grammar.package, specifier) || grammar.entries.includes(specifier)));
        const to = isAllowed ? tree.lead(file.rel, specifier) : null;
        const isDeclaredTarget = to === null || exportsOf(owner.manifest, grammar.package, specifier).filter(isSafe).some(target => canonical(path.resolve(owner.packageRoot, target)) === canonical(path.join(config.root, to)));
        if (isAllowed && isDeclaredTarget) continue;
        report(BYPASS, file.rel, use.at, `Product source must import a selected Grammar code entry (${grammar.entries.join(', ')}), its style entries (${styles}) or a core-ext entry (${grammar.package}/core/ext/<name>) the installed Grammar exports; ${specifier} is outside that contract.`);
      }
    }
  },
};

export const FE_GRAMMAR_RULES: readonly TreeRule[] = [contract, entries];
