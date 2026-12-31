// build-tree.mts - `starci app check --build-tree`: builds the tree of an app and says how large it is, how long it took and what memory it used. It judges nothing.
import path from 'node:path';
import { loadArchitectureConfig, withCanonicalPaths } from '../architecture/config.mjs';
import { loadTargetTypeScript } from '../architecture/typescript.mjs';
import { declaredAppSides, loadSlotManifest, readRepoDeclaration } from '../slots.mjs';
import { treeReader } from './side-tree.mjs';

export interface TreeReport {
  /** Every file read, once each, and the characters of their text. */
  readonly files: number;
  readonly characters: number;
  readonly sides: readonly { readonly side: string; readonly files: number; readonly beside: number; readonly links: number; readonly seconds: number }[];
  readonly seconds: number;
  /** The most memory this process held. */
  readonly peakMb: number;
}

const tenths = (from: number): number => Math.round((performance.now() - from) / 100) / 10;

export function buildTree(repoRoot: string): TreeReport {
  const started = performance.now();
  const { ts } = loadTargetTypeScript(repoRoot);
  const reader = treeReader(ts);
  const sides = withCanonicalPaths(() => declaredAppSides(readRepoDeclaration(loadSlotManifest(), repoRoot)).map(side => {
    const begun = performance.now();
    const tree = reader.side(loadArchitectureConfig(path.join(repoRoot, side)));
    return { side, files: tree.files.size, beside: tree.beside.size, links: tree.links.length, seconds: tenths(begun) };
  }));
  return { ...reader.read, sides, seconds: tenths(started), peakMb: Math.round(process.resourceUsage().maxRSS / 1024) };
}

export const treeLines = ({ files, characters, sides, seconds, peakMb }: TreeReport): string[] => [
  ...sides.map(item => `${item.side}: ${item.files} source files, ${item.beside} specs and declarations beside them, ${item.links} imports between files, ${item.seconds} s`),
  `${files} files read (${Math.round(characters / 1e6)} million characters) in ${seconds} s, ${peakMb} MB at most; nothing was judged`,
];
