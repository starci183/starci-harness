// The clean app and the one-fact changes the specs of the image rules share (hfs-docker-*rules.heavy.spec.mts): each case is judged by the whole check.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { checkRepo } from '../../runtime/scripts/hfs/check/check.mjs';
import { imageFiles, validateHfs } from '../../managed/index.mjs';
import { APP, appOf } from './hfs-cli-fixture.mjs';
import { dockerRuleFixtureFiles, dockerRulesRepoOf, DOCKER_RULES_MANIFEST } from './hfs-hfs-docker-rules-fixture.mjs';
import { specPins } from './spec-pins.mjs';

export const MIXED = appOf({
  be: { apps: [{ name: 'core', kind: 'api' }, { name: 'jobs', kind: 'worker' }, { name: 'cli', kind: 'cli' }] },
  fe: { apps: [{ name: 'landing', kind: 'next' }, { name: 'app', kind: 'next', signIn: true }] },
});
export type Declaration = Parameters<typeof dockerRulesRepoOf>[0];
type Mutate = (dir: string) => void;
type Result = ReturnType<typeof checked>;
// A front-end Dockerfile is authored (the app builds an fe image only for an app that has one), so the clean app writes the template of each fe app first.
export const withFrontImages = (declaration: Declaration, mutate?: Mutate): Mutate => (dir) => {
  const files = imageFiles(validateHfs(declaration), { hasImage: () => true }).filter((file) => file.path.startsWith('fe/'));
  for (const file of files) { fs.mkdirSync(path.dirname(path.join(dir, file.path)), { recursive: true }); fs.writeFileSync(path.join(dir, file.path), file.content); }
  mutate?.(dir);
};
export const repoOf = (declaration: Declaration, mutate?: Mutate) => {
  return dockerRulesRepoOf(declaration, withFrontImages(declaration, mutate));
};
export const at = (dir: string, relative: string) => path.join(dir, ...relative.split('/'));
export const put = (dir: string, relative: string, text: string) => { fs.mkdirSync(path.dirname(at(dir, relative)), { recursive: true }); fs.writeFileSync(at(dir, relative), text); };
export const edit = (relative: string, change: (text: string) => string) => (dir: string) => put(dir, relative, change(fs.readFileSync(at(dir, relative), 'utf8')));
export const replace = (from: string, to: string) => (text: string) => { assert.ok(text.includes(from), `the template no longer contains ${from}`); return text.replace(from, to); };
export const withoutLines = (prefix: string) => (text: string) => text.split('\n').filter((line) => !line.startsWith(prefix)).join('\n');
export const only = (result: Result, code: string) => result.findings.filter((f) => f.code === code);
export const checked = (dir: string) => checkRepo({ repoRoot: dir, pins: specPins(), files: dockerRuleFixtureFiles(dir), manifest: DOCKER_RULES_MANIFEST });
export const BE = 'be/apps/core/Dockerfile';
export const FE = 'fe/apps/web/Dockerfile';
/** The findings of `code` after `change` is applied to the Dockerfile `relative` of the clean app (or of the app `declaration`). */
export const judged = (code: string, relative: string, change: (text: string) => string, declaration: Declaration = APP) => only(checked(repoOf(declaration, edit(relative, change))), code);
