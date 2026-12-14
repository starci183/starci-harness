// artifact-key.mts - the one content key of every built artifact (an image, a chart, later a package): "nothing unchanged is built again". A key is the sha256 over the artifact's
// kind and name, the git blob id of every file it is made from and a few named parts (a base image digest, the build arguments, the platforms); two builds of one key are one build.
// The ids are git's own blob ids (`git ls-files -s`, `git hash-object` for a file the work tree changed), the bytes a commit carries, so a Windows checkout with CRLF and a Linux CI
// runner agree on one key, the way the check cache's file ids do (cli check-cache.ts `fileIds`). The key is a pure function of what it is given: the callers (cache/image-inputs.mts,
// ci/artifact.mts) decide what an artifact is made from, and never from a hand list.
import fs from 'node:fs';
import path from 'node:path';
import { combineHashes } from './hash.mjs';
import { git } from './git.mjs';

/** The version of the recipe: bump it and every key differs once, so every artifact is built again. */
export const ARTIFACT_KEY_FORMAT = 'artifact-key@2';

/** What an artifact is made of: its kind (`image`, `chart`), its name, its files (repository path -> git blob id) and its named parts. */
export interface ArtifactKeyInput {
  readonly kind: string;
  readonly name: string;
  readonly files: Readonly<Record<string, string>>;
  readonly parts?: Readonly<Record<string, string>>;
}

/** The key (64 hex) of an artifact: order-independent over files and parts, unambiguous between kinds, names, files and parts. */
export function artifactKey({ kind, name, files, parts = {} }: ArtifactKeyInput): string {
  return combineHashes({ format: ARTIFACT_KEY_FORMAT, kind, name, files: combineHashes(files), parts: combineHashes(parts) });
}

/**
 * The git blob id of every file of the work tree under `root`, by repository path (forward slashes): the index's id for a tracked file, and for a file the work tree changed or git
 * does not track yet (and does not ignore) the id `git hash-object` gives its current bytes; a deleted file has none. A clean checkout (CI) takes the index alone.
 */
export function blobIds(root: string): Map<string, string> {
  const ids = new Map<string, string>();
  const listed = git(root, ['ls-files', '-s', '-z']);
  if (!listed.ok) throw new Error(`git ls-files failed in ${root}`);
  for (const entry of listed.stdout.split('\0')) {
    const tab = entry.indexOf('\t');
    if (tab < 0) continue;
    const id = entry.slice(0, tab).split(' ')[1];
    if (id !== undefined) ids.set(entry.slice(tab + 1), id);
  }
  const status = git(root, ['status', '--porcelain=v1', '-z', '--untracked-files=all', '--no-renames']);
  if (!status.ok) throw new Error(`git status failed in ${root}`);
  const present: string[] = [];
  for (const entry of status.stdout.split('\0')) {
    const file = /^[ MADRCUT?]{1,2} (.+)$/u.exec(entry)?.[1];
    if (file === undefined) continue;
    if (fsExists(root, file)) present.push(file); else ids.delete(file);
  }
  if (present.length > 0) {
    const hashed = git(root, ['hash-object', '--stdin-paths'], `${present.join('\n')}\n`);
    const lines = hashed.stdout.split(/\r?\n/u).filter((line) => line.trim() !== '');
    if (!hashed.ok || lines.length !== present.length) throw new Error('git hash-object failed');
    present.forEach((file, index) => ids.set(file, lines[index] as string));
  }
  return ids;
}

/** Whether `file` (relative to `root`) is a regular file now. */
function fsExists(root: string, file: string): boolean {
  try { return fs.statSync(path.join(root, file)).isFile(); } catch { return false; }
}
