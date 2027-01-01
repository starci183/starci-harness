import fs from 'node:fs';
import path from 'node:path';
import { lsFiles } from '../../api/git/ls-files.mjs';
import { revParseQuery } from '../../api/git/rev-parse-query.mjs';
import { gitOutputOf } from '../../lib/git.mjs';
import type { Resolver } from '../slot/slots.mjs';
import type { GitSpawnResult } from '../../lib/git.mjs';

/** The repository tree as file and directory sets over posix relatives. */
interface RepositoryTree {
  files: Set<string>;
  directories: Set<string>;
}

/**
 * The repository tree the checks of one run read: the tracked files (`git ls-files` from the root, minus files deleted on disk), else
 * the filesystem without node_modules, .git, dist and .next. What the slot manifest requires to be there is HFS_SLOT_REQUIRED_MISSING
 * and HFS_MIN_INSTANCES (check-structure.mts).
 */
const SKIPPED_DIRECTORIES = new Set(['node_modules', '.git', 'dist', '.next']);

function gitFiles(root: string): string[] | null {
  try {
    // gitOutputOf threw unless git exited 0, whose stdout is text
    const run = (call: (args: string[], options: { cwd: string; maxBuffer: number }) => GitSpawnResult, args: string[]): string => gitOutputOf(call(args, { cwd: root, maxBuffer: 256 * 1024 * 1024 })) as string;
    run(revParseQuery, ['--is-inside-work-tree']);
    const deleted = new Set(run(lsFiles, ['--deleted', '-z', '--', '.']).split('\0').filter(Boolean));
    return run(lsFiles, ['--cached', '-z', '--', '.']).split('\0').filter(file => file && !deleted.has(file));
  } catch {
    return null;
  }
}

/** The files git does not track yet and does not ignore; none where there is no git (the tree is then the whole disk). */
export function newFilesOf(root: string): readonly string[] {
  let files = runTrees?.fresh.get(root);
  if (files === undefined) {
    files = askNewFiles(root);
    runTrees?.fresh.set(root, files);
  }
  return files;
}

function askNewFiles(root: string): string[] {
  try {
    return (gitOutputOf(lsFiles(['--others', '--exclude-standard', '-z', '--', '.'], { cwd: root, maxBuffer: 256 * 1024 * 1024 })) as string).split('\0').filter(Boolean);
  } catch (error) {
    // in a repository no answer is not "no new file"
    if (inRepository(root)) throw error;
    return [];
  }
}

const inRepository = (folder: string): boolean => fs.existsSync(path.join(folder, '.git')) || (path.dirname(folder) !== folder && inRepository(path.dirname(folder)));

function diskFiles(root: string, relative = ''): string[] {
  const out: string[] = [];
  let entries: fs.Dirent[];
  try { entries = fs.readdirSync(path.join(root, ...relative.split('/').filter(Boolean)), { withFileTypes: true }); } catch { return out; }
  for (const entry of entries) {
    if (SKIPPED_DIRECTORIES.has(entry.name)) continue;
    const child = relative ? `${relative}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...diskFiles(root, child));
    else out.push(child);
  }
  return out;
}

let runTrees: { readonly trees: Map<string, RepositoryTree>; readonly fresh: Map<string, readonly string[]> } | null = null;

/** Runs `run` with one listing per root, of the tree and of the files git does not track yet: every checker of one machine run shares the repository listing instead of spawning git again. */
export function withTreeCache<T>(run: () => T): T {
  const outer = runTrees;
  runTrees = outer ?? { trees: new Map(), fresh: new Map() };
  try {
    return run();
  } finally {
    runTrees = outer;
  }
}

function readTree(root: string): RepositoryTree {
  const list = gitFiles(root) ?? diskFiles(root);
  const files = new Set(list);
  const directories = new Set<string>();
  for (const file of list) {
    const parts = file.split('/');
    for (let i = 1; i < parts.length; i += 1) directories.add(parts.slice(0, i).join('/'));
  }
  return { files, directories };
}

/** The repository tree as file and directory sets over posix relatives. */
export function treeOf(root: string): RepositoryTree {
  if (!runTrees) return readTree(root);
  let tree = runTrees.trees.get(root);
  if (!tree) {
    tree = readTree(root);
    runTrees.trees.set(root, tree);
  }
  return tree;
}

/** A file directly in the folder that holds the instances of a folder slot is no instance; that it lies there is another rule's finding (BE_KIND_EMPTY). */
export const liesBesideInstances = (resolver: Resolver, file: string, slotId: string, root: string): boolean => root === file && resolver.slot(slotId)?.path.endsWith('/') === true;
