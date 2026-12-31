// app-typescript.mts - the app's own TypeScript, for the cache steps that read its sources as its compiler does.
import { createRequire } from 'node:module';
import path from 'node:path';
import type TypeScript from 'typescript';

type Ts = typeof TypeScript;

/** The TypeScript the code of `folder` resolves, else the one beside this package. */
export function typescriptFrom(folder: string): Ts {
  const own = createRequire(path.join(folder, 'package.json'));
  try { own.resolve('typescript'); } catch { return createRequire(import.meta.url)('typescript') as Ts; }
  return own('typescript') as Ts;
}

/** The app's TypeScript (resolved from the front-end app, then the app root), or null when none is installed. */
export function typescriptOf(repoRoot: string, appDir: string): Ts | null {
  for (const from of [path.join(repoRoot, ...appDir.split('/'), 'package.json'), path.join(repoRoot, 'package.json')]) {
    try { return createRequire(from)('typescript') as Ts; } catch { /* the next place */ }
  }
  return null;
}
