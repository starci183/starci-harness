import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judged, said } from '../../../../../test/helpers/tree-fixture.mjs';
import { STANDING_RULES } from './standing.mjs';

test('the folders of a side hold what their slot asks, in English', (t) => {
  const findings = said(judged(t, STANDING_RULES, { files: {
    'apps/core/src/app.module.ts': null,
    'src/modules/platform/clock/README.md': 'Đồng hồ của hệ thống.\n',
  } }));
  // a file a back end must have is check-structure's line (HFS_SLOT_REQUIRED_MISSING), not a second one here
  assert.deepEqual(findings.filter(item => item.startsWith('HFS_REQUIRED_FILE_MISSING')), []);
  assert.ok(findings.some(item => item.startsWith('HFS_DOC_NOT_ENGLISH src/modules/platform/clock/README.md')), findings.join('\n'));
});

test('a side with no source that was read is a finding, for nothing of it was judged', (t) => {
  const files = { 'tsconfig.json': JSON.stringify({ compilerOptions: { module: 'ESNext', moduleResolution: 'Bundler' }, include: ['nowhere/**/*'] }) };
  assert.ok(said(judged(t, STANDING_RULES, { files })).includes('HFS_ARCH_CONFIG_UNREAD hfs.json:1'));
  assert.ok(!said(judged(t, STANDING_RULES, { files: {} })).includes('HFS_ARCH_CONFIG_UNREAD hfs.json:1'));
});
