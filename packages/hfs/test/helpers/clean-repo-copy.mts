// clean-repo-copy.mts - the clean app of writeCleanRepo, written and git-added once per spec process for each declaration (with the app's TypeScript install
// when asked); every caller gets a copy of its own, and `mutate` changes the copy before git reads it again. A spec calls removeCleanRepos when its file ends.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cleanup, gitAdd, installTypeScript, writeCleanRepo } from './hfs-cli-fixture.mjs';
import type { AppDeclaration } from './hfs-cli-fixture.mjs';

type Template = { root: string } | { error: unknown };

const templates = new Map<string, Template>();
const made: string[] = [];

const folder = (): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-clean-'));
  made.push(dir);
  return dir;
};

const build = (declaration: AppDeclaration, typescript: boolean): Template => {
  try {
    const root = gitAdd(writeCleanRepo({ ...declaration }, { into: folder() }));
    return { root: typescript ? installTypeScript(root) : root };
  } catch (error) {
    // Kept: every caller of this app fails with it.
    return { error };
  }
};

/** The root of this caller's own clean app for `declaration`, changed by `mutate` and git-added as it then stands. */
export function cleanRepoCopy(declaration: AppDeclaration, { typescript = false, mutate }: { typescript?: boolean; mutate?: ((dir: string) => unknown) | undefined } = {}): string {
  const key = JSON.stringify([declaration, typescript]);
  let template = templates.get(key);
  if (!template) templates.set(key, (template = build(declaration, typescript)));
  if ('error' in template) throw template.error;
  const root = path.join(folder(), path.basename(template.root));
  fs.cpSync(template.root, root, { recursive: true });
  if (!mutate) return root;
  mutate(root);
  return gitAdd(root);
}

/** Removes every clean app and every copy this process made. */
export function removeCleanRepos(): void {
  cleanup(made);
}
