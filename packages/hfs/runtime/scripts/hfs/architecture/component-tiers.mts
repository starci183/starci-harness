import fs from 'node:fs';
import path from 'node:path';
import { byCodeUnit } from '../../lib/list.mjs';
import { fileText } from '../../lib/tree-texts.mjs';
import type { ArchitectureViolation } from './hfs-graph.mjs';

/** One tier of the matrix: the tiers it may import. */
export interface TierMatrixEntry { mayImport: readonly string[] }
/** The result of a check: findings and the coverage line. */
interface ComponentTierResult { violations: ArchitectureViolation[]; coverage: { status: string; [field: string]: unknown } }

const SKIPPED = new Set(['node_modules', '.git', 'dist', '.next', 'storybook-static', 'proof']);
const SOURCE = /\.(?:ts|tsx)$/u;
const TEST_OR_STORY = /\.(?:stories|spec|test)\.[jt]sx?$/u;
const IMPORT = /(?:\bimport|\bexport)\b[^'"`;]*?\bfrom\s*['"]([^'"]+)['"]|\bimport\s*['"]([^'"]+)['"]|\bimport\(\s*['"]([^'"]+)['"]\s*\)/gu;
const STAMP = /["']?data-tier["']?\s*[=:]\s*\{?\s*["']([a-z-]+)["']/gu;
const LIBRARY_FILE = /^(.*?)src\/core\/(leaf|branch|composite|frame)\/([^/]+)\//u;

function walk(root: string, dir = ''): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    if (SKIPPED.has(entry.name)) continue;
    const rel = dir === '' ? entry.name : `${dir}/${entry.name}`;
    if (entry.isDirectory()) out.push(...walk(root, rel));
    else if (SOURCE.test(entry.name) && !entry.name.endsWith('.d.ts') && !TEST_OR_STORY.test(entry.name)) out.push(rel);
  }
  return out;
}

const lineOf = (text: string, index: number): number => text.slice(0, index).split('\n').length;

/** The file an import specifier names, as a repo-relative path in `files`, or null (a package, or a file outside the walk). */
function resolveImport(files: ReadonlySet<string>, from: string, specifier: string): string | null {
  if (!specifier.startsWith('.')) return null;
  const base = path.posix.normalize(path.posix.join(path.posix.dirname(from), specifier)).replace(/\.(?:js|mjs|cjs)$/u, '');
  for (const candidate of [`${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`, base]) if (files.has(candidate)) return candidate;
  return null;
}

interface Edge { to: string; line: number; specifier: string }

function edgesOf(root: string, files: ReadonlySet<string>, cache: Map<string, { text: string; edges: Edge[] }>, file: string) {
  const cached = cache.get(file);
  if (cached) return cached;
  const text = fileText(path.join(root, ...file.split('/')));
  const edges: Edge[] = [];
  for (const match of text.matchAll(IMPORT)) {
    const specifier = match[1] ?? match[2] ?? match[3] ?? '';
    const to = resolveImport(files, file, specifier);
    if (to !== null) edges.push({ to, line: lineOf(text, match.index ?? 0), specifier });
  }
  const entry = { text, edges };
  cache.set(file, entry);
  return entry;
}

/** The tier (the folder under `src/core`) and the component of a grammar source file, or null for a file outside the ladder. */
const gradeOf = (file: string): { tier: string; unit: string } | null => {
  const match = LIBRARY_FILE.exec(file);
  return match === null ? null : { tier: match[2] as string, unit: `${match[1]}${match[2]}/${match[3]}` };
};

/**
 * Check the component libraries under `root` against `matrix` (`tiers.grammar`). Not applicable when no folder holds
 * `src/core/<tier>/<Name>/`. A file outside the tier folders (a shared helper under `src/core`) is not a tier, but an import that
 * reaches a higher tier through it is the importing tier's edge.
 */
export function checkGrammarLibraries({ root, matrix }: { root: string; matrix: Readonly<Record<string, TierMatrixEntry>> }): ComponentTierResult {
  const all = walk(root).filter(file => /(?:^|\/)src\//u.test(file));
  const library = all.filter(file => gradeOf(file) !== null);
  if (!library.length) return { violations: [], coverage: { status: 'not-applicable' } };
  const files = new Set(all);
  const cache = new Map<string, { text: string; edges: Edge[] }>();
  const violations: ArchitectureViolation[] = [];
  const tiers = new Set(Object.keys(matrix));
  let edgesChecked = 0;
  let stamps = 0;
  for (const file of library.sort(byCodeUnit)) {
    const from = gradeOf(file) as { tier: string; unit: string };
    const { text, edges } = edgesOf(root, files, cache, file);
    for (const stamp of text.matchAll(STAMP)) {
      stamps += 1;
      if (stamp[1] !== from.tier) {
        violations.push({ ruleId: 'FE_GRAMMAR_TIER_STAMP', path: file, line: lineOf(text, stamp.index ?? 0), column: 1,
          message: `${file} stamps data-tier="${stamp[1]}" and sits in the ${from.tier} folder: the stamp is the folder (${[...tiers].join(', ')}).` });
      }
    }
    // Follow shared untiered modules, so a leaf cannot reach a frame by one hop of indirection.
    const queue = edges.map(edge => ({ edge, via: [] as string[] }));
    const seen = new Set<string>();
    for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
      const { edge, via } = next;
      const target = gradeOf(edge.to);
      if (target === null) {
        if (seen.has(edge.to) || !edge.to.includes('/src/') && !edge.to.startsWith('src/')) continue;
        seen.add(edge.to);
        for (const onward of edgesOf(root, files, cache, edge.to).edges) queue.push({ edge: { ...onward, line: edge.line }, via: [...via, edge.to] });
        continue;
      }
      if (target.unit === from.unit) continue;
      edgesChecked += 1;
      if ((matrix[from.tier]?.mayImport ?? []).includes(target.tier)) continue;
      violations.push({ ruleId: 'FE_GRAMMAR_TIER_DIRECTION', path: file, line: edge.line, column: 1, specifier: edge.specifier, resolvedPath: edge.to,
        message: `${file} (${from.tier}) imports ${edge.to} (${target.tier})${via.length ? ` through ${via.join(' -> ')}` : ''}: a ${from.tier} may import only ${(matrix[from.tier]?.mayImport ?? []).join(', ') || 'nothing'}. Type-only imports count.` });
    }
  }
  const unique = new Map(violations.map(violation => [`${violation.ruleId}|${violation.path}|${violation.line}|${violation.resolvedPath ?? ''}`, violation]));
  return { violations: [...unique.values()], coverage: { status: 'checked', files: library.length, edgesChecked, stamps } };
}
