import assert from 'node:assert/strict';
import test from 'node:test';
import { archFixture, findings, runArch } from '../../../../test/helpers/hfs-arch-fixture.mjs';

test('code a generator wrote is not asked to be deleted or merged; the same fault in a written file still is', (t) => {
  const api = 'apps/web/src/modules/api/graphql';
  const source = 'export const LIMITS = { name: 10 }\n';
  const root = archFixture(t, {
    profile: 'fe',
    apps: [{ name: 'web', kind: 'next' }],
    files: { [`${api}/__generated__/input-bounds.ts`]: source, 'apps/web/src/modules/limits/limits.ts': source },
  });
  for (const surface of ['all', 'check'] as const) {
    assert.deepEqual(findings(runArch(root, { surface }), 'HFS_UNUSED_FILE').map((found) => found.path), ['apps/web/src/modules/limits/limits.ts'], surface);
  }
});
