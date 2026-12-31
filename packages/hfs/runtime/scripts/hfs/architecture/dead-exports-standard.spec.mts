// `MaxJsonBytes` of platform/graphql ships with every app that has the capability, because `input-bounded` (`be-input-bounded`) sends a free-form object to it: it is no
// dead export before the first such field, while every other export of that entry and the same name elsewhere still are.
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import { checkDeadExports } from './dead-exports.mjs';

function unused(t: TestContext, root: string): string[] {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-standard-export-'));
  t.after(() => fs.rmSync(repoRoot, { recursive: true, force: true }));
  const entry = `${root}/index.ts`;
  const sourceFile = ts.createSourceFile(path.join(repoRoot, entry), 'export const MaxJsonBytes = 1; export const Dead = 2;', ts.ScriptTarget.Latest, true);
  const owner = { root, tier: 'platform', slot: 'be.platform' };
  const graph = {
    files: new Map([[entry, { sourceFile, ...owner, owner }]]),
    ownerRoots: new Map([['owner', owner]]),
    edges: [],
    unit: () => 'owner',
    resolver: { classifyPath: () => ({ slot: null }), ruleParams: () => ({}), slot: () => ({ tier: 'platform' }), ownerOf: () => null },
  };
  // reason: the dead-export check reads only these members of the type context, the graph and the architecture config; the fixture builds that minimum by hand.
  const input = { context: { ts }, graph, config: { root: repoRoot, apps: [] } } as unknown as Parameters<typeof checkDeadExports>[0];
  return checkDeadExports(input).violations.filter((finding) => finding.ruleId === 'HFS_UNUSED_EXPORT').map((finding) => finding.name as string).sort((a, b) => a.localeCompare(b));
}

test('HFS_UNUSED_EXPORT: the byte bound of platform/graphql is no dead export before an app has a free-form field', (t) => {
  assert.deepEqual(unused(t, 'be/src/modules/platform/graphql'), ['Dead']);
  assert.deepEqual(unused(t, 'be/src/modules/platform/cache'), ['Dead', 'MaxJsonBytes']);
});

test('HFS_UNUSED_FILE: the openapi.ts of a rest app is read by app emit, so it is used', (t) => {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-rest-head-'));
  t.after(() => fs.rmSync(repoRoot, { recursive: true, force: true }));
  const rel = 'apps/site/src/openapi.ts';
  const sourceFile = ts.createSourceFile(path.join(repoRoot, rel), 'export const OPENAPI = {};', ts.ScriptTarget.Latest, true);
  const owner = { root: 'apps/site/src', tier: 'app', slot: 'be.app.server' };
  const graph = {
    files: new Map([[rel, { sourceFile, ...owner, owner }]]),
    ownerRoots: new Map(),
    edges: [],
    unit: () => 'owner',
    resolver: { classifyPath: () => ({ slot: null }), ruleParams: () => ({}), slot: () => ({ tier: 'app' }), ownerOf: () => null },
  };
  const dead = (contract?: string): (string | undefined)[] => {
    const apps = [{ name: 'site', kind: 'server', transports: ['http'], ...(contract === undefined ? {} : { contract }) }];
    // reason: the same hand-built minimum as above.
    const input = { context: { ts }, graph, config: { root: repoRoot, apps } } as unknown as Parameters<typeof checkDeadExports>[0];
    return checkDeadExports(input).violations.filter((finding) => finding.ruleId === 'HFS_UNUSED_FILE').map((finding) => finding.path);
  };
  assert.deepEqual(dead('rest'), []);
  assert.deepEqual(dead(), [rel]);
});
