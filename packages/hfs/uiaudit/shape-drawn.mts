// shape-drawn.mts - what the code of a gallery record draws with (contexts/project/gallery.md PROJECT-GALLERY-12): the components it imports from the Grammar and from the app, and the
// elements it builds by hand. A program can list them; whether each is the right one for its situation (contexts/ui/situations.md) is for the reviewer, who gets this list in the brief.
import fs from 'node:fs';
import path from 'node:path';

export interface Drawn {
  /** The names imported from `@starci/grammar`. */
  grammar: string[];
  /** The components of the app and its packages. */
  app: string[];
  /** The plain elements (`<div>`, `<button>`) the code writes itself, each with where. */
  byHand: string[];
}

const IMPORT = /import\s+(?!type\b)([^;'"]*?)\s+from\s+["']([^"']+)["']/gu;
const ELEMENT = /<([a-z][a-z0-9]*)(?=[\s>/])/gu;

function sources(file: string): string[] {
  let stat: fs.Stats;
  try { stat = fs.statSync(file); } catch { return []; }
  if (!stat.isDirectory()) return file.endsWith('.tsx') ? [file] : [];
  return fs.readdirSync(file).sort().flatMap((name) => sources(path.join(file, name)));
}

/** What the files and folders `drawnBy` (relative to the repository) draw with. */
export function drawnWith(repoRoot: string, drawnBy: readonly string[]): Drawn {
  const [grammar, app, byHand] = [new Set<string>(), new Set<string>(), new Map<string, string[]>()];
  for (const file of drawnBy.flatMap((one) => sources(path.join(repoRoot, ...one.split('/'))))) {
    const code = fs.readFileSync(file, 'utf8');
    for (const [, names = '', from = ''] of code.matchAll(IMPORT)) {
      const components = names.replace(/[{}]/gu, ' ').split(',').map((name) => name.trim()).filter((name) => /^[A-Z][A-Za-z0-9]*(?:\s+as\s+\w+)?$/u.test(name) && !/^[A-Z0-9_]+$/u.test(name));
      const into = from.startsWith('@starci/grammar') ? grammar : /^(?:[.@~]|#)/u.test(from) ? app : null;
      for (const name of components) into?.add(name.split(/\s/u)[0] as string);
    }
    for (const [row, line] of code.split(/\r?\n/u).entries()) {
      if (/^\s*(?:\/\/|\*|\/\*)/u.test(line)) continue;
      // a type argument (`useState<string>`) is no element
      for (const match of line.matchAll(ELEMENT)) if (!/[\w)]/u.test(line[match.index - 1] ?? '')) byHand.set(match[1] as string, [...(byHand.get(match[1] as string) ?? []), `${path.relative(repoRoot, file).replaceAll('\\', '/')}:${String(row + 1)}`]);
    }
  }
  return { grammar: [...grammar].sort(), app: [...app].sort(), byHand: [...byHand].map(([tag, at]) => `<${tag}> ${at.slice(0, 5).join(', ')}${at.length > 5 ? `, and ${String(at.length - 5)} more` : ''}`) };
}
