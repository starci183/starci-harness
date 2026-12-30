// next-config.mts - the config a Next app really builds with. Two Next apps cannot hold the same next.config.ts (FE_CROSS_APP_DUPLICATE: a copied file is
// moved to a package and re-exported), so an app's file may only re-export the shared one. HFS_DOCKER_ENTRY judges the file the re-export leads to, through
// any number of hops: a relative specifier, a workspace package (by its `exports`, a built target read back to its source) or an installed package.
import { createRequire } from 'node:module';
import path from 'node:path';
import type { SourceFile } from 'typescript';
import { workspaceSourceEntry, type PackageJson, type WorkspaceRecord } from '../architecture/typescript.mjs';
import { readText } from './read.mjs';
import type { Ts } from './rule-types.mjs';

/** Where a config's re-exports end: the file that holds it, or why they lead to none. */
export type ConfigTarget = { readonly file: string; readonly text: string } | { readonly nowhere: string };

interface Hop {
  readonly specifier: string;
  readonly name: string;
}

const EXTENSIONS = ['.ts', '.mts', '.cts', '.js', '.mjs', '.cjs', '.tsx'];

const parse = (ts: Ts, file: string, text: string): SourceFile => ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);

/** The names a file imports: local name -> where it comes from. */
function importsOf(ts: Ts, source: SourceFile): Map<string, Hop> {
  const found = new Map<string, Hop>();
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    const specifier = statement.moduleSpecifier.text;
    const clause = statement.importClause;
    if (clause?.name) found.set(clause.name.text, { specifier, name: 'default' });
    const bindings = clause?.namedBindings;
    if (bindings && ts.isNamedImports(bindings)) for (const element of bindings.elements) found.set(element.name.text, { specifier, name: (element.propertyName ?? element.name).text });
  }
  return found;
}

/** Where `wanted` comes from when the file only passes it on (a file of import and export statements alone), else null: the file holds it itself. */
function hopOf(ts: Ts, source: SourceFile, wanted: string): Hop | null {
  const passesOn = source.statements.every((statement) => ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement)
    || (ts.isExportAssignment(statement) && ts.isIdentifier(statement.expression)));
  if (!passesOn) return null;
  const imports = importsOf(ts, source);
  for (const statement of source.statements) {
    if (wanted === 'default' && ts.isExportAssignment(statement) && ts.isIdentifier(statement.expression)) return imports.get(statement.expression.text) ?? null;
    if (!ts.isExportDeclaration(statement) || !statement.exportClause || !ts.isNamedExports(statement.exportClause)) continue;
    const element = statement.exportClause.elements.find((entry) => entry.name.text === wanted);
    if (!element) continue;
    const name = (element.propertyName ?? element.name).text;
    const from = statement.moduleSpecifier;
    if (from && ts.isStringLiteral(from)) return { specifier: from.text, name };
    return imports.get(name) ?? null;
  }
  return null;
}

/** The first of a relative specifier's candidate files that can be read, app-relative. */
function relativeFile(repoRoot: string, from: string, specifier: string): string | null {
  const base = path.posix.join(path.posix.dirname(from), specifier);
  if (base === '..' || base.startsWith('../')) return null;
  const sources = base.replace(/\.([cm]?)js$/u, '.$1ts');
  const candidates = [base, ...(sources === base ? [] : [sources]), ...EXTENSIONS.map((extension) => base + extension), ...EXTENSIONS.map((extension) => `${base}/index${extension}`)];
  return candidates.find((candidate) => readText(repoRoot, candidate) !== null) ?? null;
}

const manifestAt = (repoRoot: string, file: string): (PackageJson & Record<string, unknown>) | null => {
  try {
    const value: unknown = JSON.parse(readText(repoRoot, file) ?? 'null');
    return value !== null && typeof value === 'object' ? value as PackageJson & Record<string, unknown> : null; // reason: parsed from disk; each field read is checked at use
  } catch {
    return null;
  }
};

/** The file a package specifier names: a package of the repository read at its source, else what node resolves from the importing file. */
function packageFile(ts: Ts, repoRoot: string, tracked: readonly string[], from: string, specifier: string): string | null {
  for (const file of tracked) {
    if (path.posix.basename(file) !== 'package.json') continue;
    const manifest = manifestAt(repoRoot, file);
    const name = manifest?.name;
    if (typeof name !== 'string' || (specifier !== name && !specifier.startsWith(`${name}/`))) continue;
    const relative = path.posix.dirname(file);
    const workspace: WorkspaceRecord = { root: path.join(repoRoot, relative), relative, name, exports: manifest?.exports, manifest: manifest as PackageJson, workspace: true, app: false };
    const source = workspaceSourceEntry(ts, workspace, specifier);
    return source === null ? null : path.relative(repoRoot, source).replaceAll('\\', '/');
  }
  try {
    const resolved = createRequire(path.join(repoRoot, from)).resolve(specifier);
    return path.isAbsolute(resolved) ? path.relative(repoRoot, resolved).replaceAll('\\', '/') : null;
  } catch {
    return null;
  }
}

/** Follows the re-exports of the default export of `config` to the file that holds it; `config` itself when it re-exports nothing. */
export function configTarget({ ts, repoRoot, tracked, config, text }: { ts: Ts; repoRoot: string; tracked: readonly string[]; config: string; text: string }): ConfigTarget {
  let at = { file: config, text };
  let wanted = 'default';
  const seen = new Set<string>();
  for (;;) {
    const hop = hopOf(ts, parse(ts, at.file, at.text), wanted);
    if (!hop) return at;
    seen.add(`${at.file}#${wanted}`);
    const found = hop.specifier.startsWith('.') ? relativeFile(repoRoot, at.file, hop.specifier) : packageFile(ts, repoRoot, tracked, at.file, hop.specifier);
    const next = found === null ? null : readText(repoRoot, found);
    if (found === null || next === null) return { nowhere: `${at.file} re-exports "${hop.specifier}", and no file is there` };
    if (seen.has(`${found}#${hop.name}`)) return { nowhere: `${at.file} re-exports "${hop.specifier}", which comes back to ${found}` };
    at = { file: found, text: next };
    wanted = hop.name;
  }
}
