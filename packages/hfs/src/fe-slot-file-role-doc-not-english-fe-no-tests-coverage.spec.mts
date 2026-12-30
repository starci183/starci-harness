// proves: FE_SLOT_FILE_ROLE
// proves: FE_SLOT_FILE_ROLE
// proves: HFS_DOC_NOT_ENGLISH
// proves: HFS_DOC_NOT_ENGLISH
// proves: FE_NO_TESTS
// proves: FE_NO_TESTS
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { TestContext } from 'node:test';
import { appDeclaration, archFixture, DEFAULT_APPS, runArch } from './helpers/hfs-arch-fixture.mjs';
import type { Side } from './helpers/hfs-arch-fixture.mjs';
import { feNoTestsFindings } from '../runtime/scripts/hfs/rules/fe-no-tests.mjs';
import { byCodeUnit } from '../runtime/scripts/lib/list.mjs';
import { loadArchitectureConfig } from '../runtime/scripts/hfs/architecture/config.mjs';
import { checkDocLanguage } from '../runtime/scripts/hfs/architecture/doc-language.mjs';
import type { HfsGraph } from '../runtime/scripts/hfs/architecture/hfs-graph.mjs';

function architectureFixture(t: TestContext, files: Record<string, string>, profile: Side = 'fe') {
  const declaration = { ...appDeclaration(profile, { apps: DEFAULT_APPS[profile] }) };
  return archFixture(t, { profile, files: { '../hfs.json': JSON.stringify(declaration), 'apps/web/src/app/.keep': null, 'apps/web/src/modules/config/index.ts': 'export const config = 1;\n', ...files } });
}

function manifestFixture(t: TestContext, manifest: object) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-fe-no-tests-coverage-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify(manifest));
  return root;
}

const hookFiles = {
  'apps/web/src/hooks/orders/index.ts': "export { useOrders } from './useOrders';\n",
  'apps/web/src/hooks/orders/useOrders.ts': 'export const useOrders = () => 1;\n',
  'apps/web/src/hooks/orders/orders.shared.ts': 'export const orderKey = 1;\n',
};
const otherLanguage = 'h\u1ea1n cu\u1ed1i \u0111\u00e3 qua';

test(`\`fe-slot-file-role\` accepts named files inside their owning hook folder`, t => {
  const root = architectureFixture(t, hookFiles);
  assert.deepEqual(runArch(root).violations.filter(item => item.ruleId === 'FE_SLOT_FILE_ROLE'), []);
});

test(`\`fe-slot-file-role\` accepts the Next metadata files of a route segment (a per-page share image)`, t => {
  const root = architectureFixture(t, {
    'apps/web/src/app/[locale]/(auth)/cv/[slug]/opengraph-image.tsx': 'export default function Image() { return null; }\n',
    'apps/web/src/app/[locale]/(auth)/cv/[slug]/twitter-image.tsx': 'export default function Image() { return null; }\n',
  });
  assert.deepEqual(runArch(root).violations.filter(item => item.ruleId === 'FE_SLOT_FILE_ROLE' && item.path?.includes('/cv/') === true), []);
});

test('`fe-slot-file-role` admits the app-wide Fragment stylesheet and kebab-case sheets beside a block only', t => {
  const block = 'apps/web/src/components/blocks/Chart/';
  const refused = [
    'apps/web/src/app/site.css',
    'apps/web/src/app/other.fragment.css',
    'apps/web/src/app/[locale]/site.fragment.css',
    'apps/web/src/components/frames/Chart/chart.fragment.css',
    'apps/web/src/features/pages/Chart/chart.fragment.css',
    block + 'chart.css',
    block + 'parts.tsx',
    block + 'Chart.fragment.css',
    block + 'chart--plot.fragment.css',
    block + 'nested/chart.fragment.css',
  ];
  const root = architectureFixture(t, {
    'apps/web/src/app/site.fragment.css': '.site { display: grid }',
    [block + 'index.tsx']: 'export const Chart = () => null',
    [block + 'chart-v2.fragment.css']: '.chart-v2 { display: grid }',
    ...Object.fromEntries(refused.map(file => [file, ''])),
  });
  const found = runArch(root)
    .violations.filter(item => item.ruleId === 'FE_SLOT_FILE_ROLE')
    .map(item => item.path);
  assert.deepEqual(found.sort(byCodeUnit), refused.sort(byCodeUnit));
});

test(`\`fe-slot-file-role\` rejects a route role in hooks and a file where a folder belongs`, t => {
  const root = architectureFixture(t, {
    ...hookFiles,
    'apps/web/src/hooks/orders/page.tsx': 'export default () => null;\n',
    'apps/web/src/hooks/useLoose.ts': 'export const useLoose = () => 1;\n',
  });
  assert.deepEqual(runArch(root).violations.filter(item => item.ruleId === 'FE_SLOT_FILE_ROLE').map(item => item.path).sort(byCodeUnit), [
    'apps/web/src/hooks/orders/page.tsx',
    'apps/web/src/hooks/useLoose.ts',
  ]);
});

for (const profile of ['be', 'fe'] as const) {
  test(`${profile} \`doc-not-english\` accepts English prose and applicable localized YAML data`, t => {
    const root = architectureFixture(t, {
      'docs/guide.md': '# Guide\n\nEnglish prose and examples.\n',
      'knowledge/guide.yaml': 'summary: English description.\n',
      'apps/web/src/modules/i18n/messages/vi.yaml': profile === 'fe' ? `greeting: ${otherLanguage}\n` : 'greeting: Hello\n',
    }, profile);
    const config = loadArchitectureConfig(root);
    const report = checkDocLanguage({ config, graph: { resolver: config.hfs } as unknown as HfsGraph }); // reason: the doc-language check reads only the graph's resolver
    assert.deepEqual(report.violations, []);
  });

  test(`${profile} \`doc-not-english\` rejects prose, fenced code and decomposed text`, t => {
    const root = architectureFixture(t, {
      'docs/guide.md': `# Guide\n\n${otherLanguage}\n`,
      'docs/example.md': ['# Example', '', '```ts', `const label = '${otherLanguage}';`, '```', ''].join('\n'),
      'knowledge/guide.yaml': `summary: ${otherLanguage.normalize('NFD')}\n`,
      'apps/web/src/modules/i18n/README.md': `${otherLanguage}\n`,
    }, profile);
    const config = loadArchitectureConfig(root);
    const report = checkDocLanguage({ config, graph: { resolver: config.hfs } as unknown as HfsGraph }); // reason: the doc-language check reads only the graph's resolver
    assert.ok(report.violations.every(item => item.ruleId === 'HFS_DOC_NOT_ENGLISH'));
    assert.deepEqual(report.violations.map(item => item.path).sort(byCodeUnit), [
      'apps/web/src/modules/i18n/README.md',
      'docs/example.md',
      'docs/guide.md',
      'knowledge/guide.yaml',
    ]);
  });
}

test(`\`fe-no-tests\` accepts production paths and a manifest without test tooling`, t => {
  const root = manifestFixture(t, {
    scripts: { build: 'next build', lint: 'eslint .' },
    dependencies: { next: '16.1.6', react: '19.2.3' },
  });
  assert.deepEqual(feNoTestsFindings({ repoRoot: root, files: [
    'package.json', 'apps/web/src/hooks/orders/useOrders.ts', 'scripts/check-quality.mjs',
  ] }), []);
});

test('`fe-no-tests` distinguishes test commands from runner names in messages and arguments', t => {
  const scripts = {
    text: 'echo jest', quoted: 'echo "ready && jest"', data: 'node scripts/print.mts --test jest', inspect: 'npm ls jest',
    run: 'node ./node_modules/jest/bin/jest.js --runInBand', chained: 'echo ok && npx --yes vitest run',
    grouped: '(jest --ci)', parallel: 'echo ready & mocha', wrapped: 'cross-env CI=1 playwright test', direct: '"./node_modules/.bin/mocha" --exit', native: 'node --import tsx --test',
  };
  const repoRoot = manifestFixture(t, { scripts });
  const violations = feNoTestsFindings({ repoRoot, files: ['package.json'] });
  assert.deepEqual(violations.map(({ message }) => /script (\w+) is/u.exec(String(message))?.[1]), ['run', 'chained', 'grouped', 'parallel', 'wrapped', 'direct', 'native']);
});

test(`\`fe-no-tests\` rejects test paths, tooling, scripts and dependencies`, t => {
  const root = manifestFixture(t, {
    scripts: { 'test:unit': 'vitest run', quality: 'node --test scripts/' },
    devDependencies: { vitest: '3.2.7', '@testing-library/react': '16.0.0' },
  });
  const violations = feNoTestsFindings({ repoRoot: root, files: [
    'apps/web/src/hooks/orders/useOrders.spec.ts', 'e2e/sign-in.ts',
    'scripts/check-quality.test.mjs', 'playwright.config.ts', 'package.json',
  ] });
  assert.deepEqual(violations.map(item => item.code), Array(8).fill('FE_NO_TESTS'));
  assert.equal(violations.filter(item => item.path === 'package.json').length, 4);
});
