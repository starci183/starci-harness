import { createHash } from 'node:crypto';
import path from 'node:path';
import type { JsxText, Node, SourceFile } from 'typescript';
import type { TypeScriptApi } from './config.mjs';
import { isNextConfig } from './clones.mjs';
import type { ArchitectureViolation, HfsGraph } from './hfs-graph.mjs';

type SyntaxKinds = TypeScriptApi['SyntaxKind'];

/** The files to compare, and the slots they lie in. */
interface Compared {
  readonly files: ReadonlyMap<string, { readonly rel: string; readonly sourceFile: SourceFile }>;
  readonly resolver: HfsGraph['resolver'];
}

/** One comparable file: its repository-relative path and the app that holds it. */
interface AppFile {
  rel: string;
  app: string;
}

/**
 * `duplicate-code` `cross-app-duplicate` (FE_CROSS_APP_DUPLICATE): the slot manifest's `crossApp` law says apps never import each other and
 * shared code is a `packages/<pkg>` slot. `HFS_DUPLICATE_CODE` sees blocks of a size inside the owner graph; this sees whole
 * files of any size, route-tree files included: two TypeScript files under different apps whose token-normalised content is
 * equal (comments and whitespace do not exist in the token sequence; identifiers and literals are kept) are one file copied
 * instead of moved to a package.
 *
 * Exempt: a file made only of import and export statements. It is the sanctioned shape of a Next route file that must exist
 * per app and re-exports one package symbol (`export { default } from "@family/ui/global-error"`), and it holds nothing to move.
 * Exempt too: the `next.config.ts` of a Next app. Next reads it from the app's own root and the Docker rule reads `output: "standalone"`
 * in it, so it can neither be moved to a package nor become a re-export.
 * Not source, so not judged: declaration files and everything that is not .ts/.tsx (JSON catalogs, CSS).
 */
export const CROSS_APP_DUPLICATE_RULE_IDS = ['FE_CROSS_APP_DUPLICATE'];

const RULE = 'FE_CROSS_APP_DUPLICATE';
const SOURCE = /\.[cm]?tsx?$/u;

/** The app a file belongs to: the slot binding when a slot owns it, else the declared app whose directory holds it. */
const appOf = (resolver: HfsGraph['resolver'], declaredApps: string[], rel: string): string | null => resolver.classifyPath(rel).bindings?.app ?? declaredApps.find(name => rel.startsWith(`apps/${name}/`)) ?? null;

const onlyModuleEdges = (ts: TypeScriptApi, file: { readonly sourceFile: SourceFile }): boolean => file.sourceFile.statements.every(statement => ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement)
  || (ts.isExportAssignment(statement) && ts.isIdentifier(statement.expression)));

const leafText = (SyntaxKind: SyntaxKinds, node: Node, sourceFile: SourceFile): string => (node.kind === SyntaxKind.JsxText ? node.getText(sourceFile).replace(/\s+/gu, ' ').trim() : node.getText(sourceFile));

function collectTokens(SyntaxKind: SyntaxKinds, sourceFile: SourceFile, node: Node, parts: string[]): void {
  if (node.kind >= SyntaxKind.FirstJSDocNode && node.kind <= SyntaxKind.LastJSDocNode) return;
  if (node.kind === SyntaxKind.JsxText && (node as JsxText).containsOnlyTriviaWhiteSpaces) return;
  const children = node.getChildren(sourceFile);
  if (!children.length) {
    if (node.kind !== SyntaxKind.EndOfFileToken) parts.push(leafText(SyntaxKind, node, sourceFile));
    return;
  }
  for (const child of children) collectTokens(SyntaxKind, sourceFile, child, parts);
}

const tokenText = (SyntaxKind: SyntaxKinds, sourceFile: SourceFile): string => {
  const parts: string[] = [];
  collectTokens(SyntaxKind, sourceFile, sourceFile, parts);
  return parts.join('\u0000');
};

/** Groups the comparable files by the hash of their token text; returns the groups and the number of files compared. */
function groupByContent(graph: Compared, ts: TypeScriptApi, declaredApps: string[]): { groups: Map<string, AppFile[]>; files: number } {
  const groups = new Map<string, AppFile[]>();
  let files = 0;
  for (const file of graph.files.values()) {
    if (!SOURCE.test(file.rel) || /\.d\.[cm]?tsx?$/u.test(file.rel)) continue;
    if (isNextConfig(graph.resolver, file.rel)) continue;
    const app = appOf(graph.resolver, declaredApps, file.rel);
    if (!app || onlyModuleEdges(ts, file) || !file.sourceFile.statements.length) continue;
    files += 1;
    const key = createHash('sha256').update(tokenText(ts.SyntaxKind, file.sourceFile)).digest('hex');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)?.push({ rel: file.rel, app });
  }
  return { groups, files };
}

const duplicateViolation = (group: AppFile[], item: AppFile): ArchitectureViolation => {
  const twins = group.filter(other => other.app !== item.app).map(other => other.rel);
  return {
    ruleId: RULE, path: item.rel, line: 1, column: 1, twins,
    message: `${item.rel} is token-for-token the same file as ${twins.join(', ')} in another app (comments and whitespace ignored); shared code is a packages/<pkg> slot. Move it to a package (packages/<pkg>) and let each app re-export it (${path.posix.basename(item.rel)} keeps only an import or export statement).`,
  };
};

export function checkCrossAppDuplicate({ graph, context }: { graph: Compared; context: { ts: TypeScriptApi } }): { violations: ArchitectureViolation[]; coverage: { status: string; files: number; duplicatedGroups: number } } {
  const ts = context.ts;
  const declaredApps = graph.resolver.repo.apps.map((app: { name: string }) => app.name);
  const { groups, files } = groupByContent(graph, ts, declaredApps);
  const violations: ArchitectureViolation[] = [];
  let duplicated = 0;
  for (const group of groups.values()) {
    if (new Set(group.map(item => item.app)).size < 2) continue;
    duplicated += 1;
    group.sort((a, b) => a.rel.localeCompare(b.rel));
    for (const item of group) violations.push(duplicateViolation(group, item));
  }
  return { violations, coverage: { status: 'checked', files, duplicatedGroups: duplicated } };
}
