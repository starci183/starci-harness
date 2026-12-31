// proves: FE_I18N_PLACEMENT
// proves: FE_I18N_PLACEMENT
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { appFrontendFindings, frontendFindings } from './frontend-tree.mjs';

const REPO = { repo: { apps: [{ name: 'web', kind: 'next' }], sides: { fe: { apps: [{ name: 'web', kind: 'next' }], reads: [] } } } };

function fixture(t: TestContext) {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-i18n-placement-'));
  t.after(() => fs.rmSync(repoRoot, { recursive: true, force: true }));
  const manifest = path.join(repoRoot, 'fe/apps/web/package.json');
  fs.mkdirSync(path.dirname(manifest), { recursive: true });
  fs.writeFileSync(manifest, JSON.stringify({ dependencies: { 'next-intl': '4.0.0' } }));
  return { repoRoot, ...REPO };
}

const placed = (findings: readonly { code: string; path: string; level?: string }[], level: string): [string, string][] => findings.filter((finding) => finding.level === level).map((finding) => [finding.code, finding.path]);
const BASE = 'apps/web/src/';

test(`a catalog lies flat as messages/<locale>.json`, () => {
  const run = (file: string) => placed(frontendFindings({ ...REPO, files: [`${BASE}modules/i18n/messages/${file}`] }), 'error');
  assert.deepEqual(run('vi.json'), []);
  assert.deepEqual(run('vi/a.json'), [['FE_I18N_PLACEMENT', `${BASE}modules/i18n/messages/vi/a.json`]]);
});

test(`a frontend with no next-intl workspace dependency lacks a core package`, (t) => {
  const result = appFrontendFindings({ ...fixture(t), files: [] });
  assert.deepEqual(result.map((finding) => finding.code), ['FE_STACK_CORE_MISSING']);
  assert.deepEqual(appFrontendFindings({ ...fixture(t), files: ['fe/apps/web/package.json'] }), []);
});

test(`a loading boundary still at [locale] stays accepted and is reported as an info with the move`, () => {
  const result = frontendFindings({ ...REPO, files: [`${BASE}app/[locale]/loading.tsx`] });
  assert.deepEqual(placed(result, 'error'), []);
  assert.deepEqual(placed(result, 'info'), [['FE_I18N_PLACEMENT', `${BASE}app/[locale]/loading.tsx`]]);
});
