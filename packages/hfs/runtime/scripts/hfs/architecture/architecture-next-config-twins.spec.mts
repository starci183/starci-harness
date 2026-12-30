import test from 'node:test';
import assert from 'node:assert/strict';
import { archFixture, runArch, findings } from '../../../../test/helpers/hfs-arch-fixture.mjs';

// Every Next app writes its own next.config.ts: Next reads it from the app's root, and the Docker rule reads `output: "standalone"` in it. Two apps
// that keep the starter's config therefore hold twins, which `duplicate-code` asked to move to a package while the Docker rule refused the re-export.

const APPS = [{ name: 'admin', kind: 'next' }, { name: 'launch', kind: 'next' }];

const config = [
  'import type { NextConfig } from "next"',
  'const patterns = () => {',
  '  const base = process.env.NEXT_PUBLIC_STATICS_URL',
  '  if (base === undefined || base === "") return []',
  '  const url = new URL(base)',
  '  return [',
  '    {',
  '      protocol: url.protocol === "https:" ? "https" : "http",',
  '      hostname: url.hostname,',
  '      port: url.port,',
  '      pathname: `${url.pathname.endsWith("/") ? url.pathname.slice(0, -1) : url.pathname}/**`,',
  '    },',
  '  ]',
  '}',
  'const nextConfig: NextConfig = { output: "standalone", images: { remotePatterns: patterns() } }',
  'export default nextConfig',
  '',
].join('\n');

const twinsAt = (t: Parameters<typeof archFixture>[0], place: string) => {
  const report = runArch(archFixture(t, { profile: 'fe', apps: APPS, files: { [`apps/admin/${place}`]: config, [`apps/launch/${place}`]: config } }));
  return ['FE_CROSS_APP_DUPLICATE', 'HFS_DUPLICATE_CODE'].flatMap(rule => findings(report, rule)).map(item => `${item.ruleId} ${item.path}`);
};

test('`duplicate-code`: the next.config.ts of two Next apps is not compared', t => {
  assert.deepEqual(twinsAt(t, 'next.config.ts'), []);
});

test('`duplicate-code`: the same text in any other file of the two apps is still a copy, a next.config.ts below the app root included', t => {
  const elsewhere = twinsAt(t, 'src/modules/statics/patterns.ts');
  assert.ok(elsewhere.some(item => item.startsWith('FE_CROSS_APP_DUPLICATE')), elsewhere.join('\n'));
  assert.ok(elsewhere.some(item => item.startsWith('HFS_DUPLICATE_CODE')), elsewhere.join('\n'));
  assert.ok(twinsAt(t, 'src/modules/statics/next.config.ts').length > 0);
});
