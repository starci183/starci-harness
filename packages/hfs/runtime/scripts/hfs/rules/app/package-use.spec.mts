// package-use.spec.mts - proves: HFS_PACKAGE_BYPASS. A workspace process runs commands through the package for it; a driver is found by whatever name its file and its manifest give it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { mkdtemp } from '../../../../../test/helpers/tmpdir.mjs';
import { loadSlotManifest } from '../../slot/slots.mjs';
import { workspaceCommandFindings } from './package-use.mjs';

test('a driver of the command package is refused by its own name, by the name a manifest gives it and by an escaped one', (t) => {
  const root = mkdtemp(t, 'starci-package-use-');
  const files: Record<string, string> = {
    'package.json': JSON.stringify({ name: 'demo', private: true, devDependencies: { shell: 'npm:execa@9.0.0' } }),
    'packages/run/package.json': JSON.stringify({ name: '@demo/run', dependencies: { spawner: 'npm:execa@9.0.0' } }),
    'packages/run/src/own.ts': "import { spawn } from 'node:child_process';\nvoid spawn;\n",
    'packages/run/src/bare.ts': "import { spawn } from 'child_process';\nvoid spawn;\n",
    'packages/run/src/manifest.ts': "import * as run from 'spawner';\nvoid run;\n",
    'packages/run/src/root.ts': "\nimport * as run from 'shell';\nvoid run;\n",
    'packages/run/src/escaped.ts': "import { spawn } from 'node:child\\u005fprocess';\nvoid spawn;\n",
    'packages/run/src/right.ts': "import path from 'node:path';\nvoid path;\n",
  };
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  const found = workspaceCommandFindings(root, Object.keys(files), loadSlotManifest().ruleParams.be);
  assert.deepEqual(found.map(({ code, path: file, line }) => `${code} ${String(file)}:${String(line)}`), ['own.ts:1', 'bare.ts:1', 'manifest.ts:1', 'root.ts:2', 'escaped.ts:1'].map(place => `HFS_PACKAGE_BYPASS packages/run/src/${place}`));
});
