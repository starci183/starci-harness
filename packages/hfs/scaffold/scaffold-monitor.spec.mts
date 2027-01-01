// scaffold-monitor.spec.mts - a new app is monitored from its first day: what the starter lays down draws no `app-unmonitored` warning.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { skeletonOf, starterDeclaration } from './app.mjs';
import { monitoredFindings } from '../runtime/scripts/hfs/rules/app/monitored.mjs';

test('the starter registers the monitor in every program of the back end and starts it in the Next app', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-monitor-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const declaration = starterDeclaration('demo', undefined);
  const files = [...skeletonOf('be', declaration, {}), ...skeletonOf('fe', declaration, {})];
  for (const file of files) {
    const target = path.join(root, ...file.path.split('/'));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, file.content);
  }
  const all = files.map((file) => file.path);
  assert.ok(all.includes('be/apps/api/src/main.ts') && all.some((file) => file.startsWith('fe/apps/web/src/app/')), 'both are there to be judged');
  assert.deepEqual(monitoredFindings({ repoRoot: root, all }), []);
  const env = files.find((file) => file.path === 'be/apps/api/src/api.env.ts');
  assert.match(env!.content, /parseMonitorConfig\(env, \{ app: "demo" \}\)/);
});
