// package-files.mts - the source of the workspace packages at the root of an app (`packages/<name>/src`): the molds of a side hold there too.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ArchitectureConfig } from '../architecture/config.mjs';
import { relativePath } from '../architecture/typescript.mjs';
import { globExpression } from '../../lib/glob.mjs';
import { byCodeUnit } from '../../lib/list.mjs';
import { walkFiles } from '../../lib/walk.mjs';
import { openPackagesHfsView } from '../view.mjs';

/** A file of a root package by its path from the side (`../packages/<name>/src/…`). `nivoos`: it is authored with the SDK of an app and holds that profile. */
export interface PackageFile { readonly rel: string; readonly nivoos: boolean }

type Side = 'be' | 'fe';
const RUNTIME_ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const OUTPUT: Readonly<Record<Side, ReadonlySet<string>>> = {
  be: new Set(['node_modules', 'dist', 'coverage']),
  fe: new Set(['node_modules', '.next', 'dist', 'coverage', '__generated__']),
};

export const sideOf = (config: ArchitectureConfig): Side => (config.kinds.includes('backend') ? 'be' : 'fe');

const matches = (globs: readonly string[], file: string): boolean => globs.some(glob => globExpression(glob).test(file));
const inScope = (scopes: readonly { files: string; ignores: readonly string[] }[], file: string): boolean => scopes.some(scope => matches([scope.files], file) && !matches(scope.ignores, file));

/** Which files under `packages/` a side judges, and by which profile (contexts/work/lane.md). */
const scopeOf = (side: Side, root: string): (file: string) => { nivoos: boolean } | null => {
  const lint = openPackagesHfsView({ runtimeRoot: RUNTIME_ROOT, repoRoot: root, side }).packageLint;
  if (side === 'fe') return file => (file.endsWith('.tsx') || (file.endsWith('.ts') && inScope(lint?.fe ?? [], file)) ? { nivoos: false } : null);
  return (file) => {
    if (!/\.[cm]?[jt]s$/u.test(file)) return null;
    const nivoos = matches(lint?.nivoos ?? [], file);
    return nivoos || !matches(lint?.frontEnd ?? [], file) || inScope(lint?.be ?? [], file) ? { nivoos } : null;
  };
};

/** The root package files the side judges, sorted. */
export const packageFilesOf = (config: ArchitectureConfig): PackageFile[] => {
  const root = config.packageRoot;
  const folder = path.join(root, 'packages');
  if (root === config.root || !fs.existsSync(folder)) return [];
  const side = sideOf(config);
  const covered = scopeOf(side, root);
  return fs.readdirSync(folder, { withFileTypes: true }).filter(entry => entry.isDirectory()).flatMap((entry) => {
    const source = path.join(folder, entry.name, 'src');
    return fs.existsSync(source) ? walkFiles(source, { exclude: name => OUTPUT[side].has(name) }) : [];
  }).flatMap((file) => {
    const found = covered(relativePath(root, file));
    return found ? [{ rel: relativePath(config.root, file), nivoos: found.nivoos }] : [];
  }).sort((a, b) => byCodeUnit(a.rel, b.rel));
};
