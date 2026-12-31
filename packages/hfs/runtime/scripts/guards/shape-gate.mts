#!/usr/bin/env node
// shape-gate.mts - no push leaves a page, layout, overlay or block of the web without its `shape.yaml` (contexts/app/brand.md): the one check a push of `dev` runs too, for it reads
// file names alone. Which folder needs the record stands in the slots (`requires`); whether the record is good yet, or has a `shape.json`, is not asked here.
import { lsTree } from '../api/git/ls-tree.mjs';
import { openHfs } from '../hfs/slot/slots.mjs';
import { gitOutputOf } from '../lib/git.mjs';
import { isMain } from '../lib/is-main.mjs';
import { invocationDir } from '../lib/roots.mjs';
import { hookErrorMessage, readInput, writeHookOutput, type HookInput, type HookOutput } from './hook-io.mjs';

export const SHAPE_FILE = 'shape.yaml';
/** The code `app check` gives the same missing file. */
const REFUSED = 'HFS_SLOT_REQUIRED_MISSING';
const DELETED = /^0+$/u;

/** The records the slots ask for and `files` lacks, in order of their path. */
export function missingShapes(files: readonly string[], requiredFiles: (file: string) => readonly string[]): string[] {
  const held = new Set(files);
  const wanted = files.filter((file) => file.startsWith('fe/') && file.endsWith('.tsx')).flatMap((file) => requiredFiles(file)).filter((file) => file.endsWith(`/${SHAPE_FILE}`));
  return [...new Set(wanted)].filter((file) => !held.has(file)).sort();
}

/** What the commit `sha` of the app at `cwd` lacks. */
export function shapesLackedBy(cwd: string, sha: string): string[] {
  const names = gitOutputOf(lsTree(['-r', '-z', '--name-only', sha, '--', 'fe'], { cwd, maxBuffer: 256 * 1024 * 1024 }), 'git ls-tree').split('\0').filter(Boolean);
  // A commit with no web asks nothing, whatever the checkout declares.
  return names.length === 0 ? [] : missingShapes(names, openHfs({ repoRoot: cwd }).requiredFiles);
}

/** The refusal of one push, naming every folder that lacks its record; null when it may go. */
export function shapeRefusal(cwd: string, shas: readonly string[]): string | null {
  const lacks = [...new Set([...new Set(shas)].filter((sha) => !DELETED.test(sha)).flatMap((sha) => shapesLackedBy(cwd, sha)))].sort();
  return lacks.length === 0 ? null : `${REFUSED}: the push is refused: ${lacks.length} of the web's pages, layouts, overlays and blocks have no ${SHAPE_FILE}. Write each (contexts/app/brand.md):\n${lacks.map((file) => `  ${file}`).join('\n')}`;
}

/** The body of the hook: git's pre-push lines on stdin. */
export async function main({ stdin = process.stdin, stderr = process.stderr, cwd = invocationDir() }: { stdin?: HookInput; stderr?: HookOutput; cwd?: string } = {}): Promise<number> {
  try {
    const shas = String(await readInput(stdin)).split(/\r?\n/u).map((line) => line.trim().split(/\s+/u)).filter((parts) => parts.length === 4).map((parts) => parts[1] ?? '');
    const refusal = shapeRefusal(cwd, shas);
    if (refusal !== null) await writeHookOutput(stderr, `${refusal}\n`);
    return refusal === null ? 0 : 1;
  } catch (error) {
    await writeHookOutput(stderr, `starci guard: the shapes could not be read (${hookErrorMessage(error)}); refusing the push\n`);
    return 1;
  }
}

if (isMain(import.meta.url)) process.exit(await main());
