import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

export const require = createRequire(import.meta.url);
// The specs load the BUILT dist, the way jest loads the preset.
export const preset: typeof import('../src/index.ts') = require('../dist/index.js');
type Project = ReturnType<typeof preset.starciJestConfig>['projects'][number];
export const TS_KEY = String.raw`^.+\.ts$`;
/** Removes a scratch folder; a jest child that is still shutting down can hold it for a moment on Windows. */
export const removeTree = (dir: string): void => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
export const distPath = (file: string): string => require.resolve(`../dist/${file}`);

/** The `[transformer, options]` pair of a project's TypeScript transform. */
export function transformOf(project: Project): [string, Record<string, unknown>] {
  const entry = project.transform?.[TS_KEY];
  if (!Array.isArray(entry)) throw new Error(`${String(project.displayName)} has no TypeScript transform pair`);
  return entry;
}

// The coverage scope the managed jest.config.js passes (the managed templates render it from the slot manifest): roots, the logic roles measured in them, the none directories inside a root.
/** The per-file floor a render passes (the canon's number, knowledge/sonar-gate.yaml of @starci/hfs): the preset holds whatever it is given. */
export const FLOOR = { lines: 50, branches: 50, functions: 50, statements: 50 };
export const SCOPE = { roots: ['src/modules/domain/*/', 'src/modules/platform/*/'], roles: ['service', 'guard'], excludes: ['src/modules/domain/*/persistence/**'], perFile: FLOOR };
export const OPTIONS = { coverage: SCOPE };

/** An app-shaped fixture: the jest config runs in be/, below the app root. */
export function proofRepo(): { root: string; be: string; put: (file: string, source: string) => void } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'preset-proof-'));
  const be = path.join(root, 'be');
  const put = (file: string, source: string): void => {
    const target = path.join(be, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, source);
  };
  put('apps/.keep', '');
  put('src/tests/tsconfig.json', JSON.stringify({ compilerOptions: { module: 'commonjs', target: 'es2022', isolatedModules: true } }));
  return { root, be, put };
}
