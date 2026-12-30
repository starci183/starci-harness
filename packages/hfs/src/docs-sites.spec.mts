/** The developer documentation sites an app declares (contexts/project/docs/declare.yaml, `docs-site-undeclared`): hfs.json `docs.sites`, the slots app.docs-site and app.docs-site-build, the tree findings and the managed ignore lines. */
// proves: HFS_DOCS_SITE_UNDECLARED
// proves: HFS_DOCS_SITE_MISSING
// proves: HFS_DOCS_SITE_STACK
// proves: HFS_DOCS_SITE_FILE_MISSING
// proves: HFS_DOCS_SITE_LOCALE_PARITY
// proves: HFS_DOCS_SITE_FORBIDDEN
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { declarationShapeProblems } from '../runtime/scripts/hfs/declaration-shape.mjs';
import { docsBlockProblems, docsSitesOf } from '../runtime/scripts/hfs/docs-sites.mjs';
import { docsSitesFindings } from '../runtime/scripts/hfs/rules/docs-sites.mjs';
import { depFindings } from '../runtime/scripts/hfs/rules/deps.mjs';
import { pinFindings } from '../runtime/scripts/hfs/pin-findings.mjs';
import { APP_SCOPE, createSlotResolver, loadSlotManifest, resolveRepoDeclaration } from '../runtime/scripts/hfs/slots.mjs';
import { docsVariables } from '../managed/docs-sites.mjs';
import { mkdtemp } from './helpers/tmpdir.mjs';

// reason: hfs.json declarations are JSON trees the assertions build and judge.
type Json = any;
const manifest = loadSlotManifest();
const BE = { apps: [{ name: 'api', kind: 'api', contract: 'rest' }], kinds: ['api'] };
const NEXTRA = { name: 'dev', stack: 'nextra', locales: ['vi', 'en'], defaultLocale: 'vi' };
const DOCUSAURUS = { name: 'api-guide', stack: 'docusaurus', locales: ['en', 'vi'], defaultLocale: 'vi' };
const declarationOf = (docs: Json) => ({ hfs: manifest.major, kind: 'app', project: 'demo', sides: { be: BE }, ...(docs === undefined ? {} : { docs }) });
const declare = (docs: Json) => resolveRepoDeclaration(manifest, declarationOf(docs));

/** A fixture app root holding `files` (path to text), returning the root and the tracked list. */
function tree(t: TestContext, files: Record<string, string>): { repoRoot: string; all: string[] } {
  const repoRoot = mkdtemp(t, 'starci-docs-sites-');
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(repoRoot, file)), { recursive: true });
    fs.writeFileSync(path.join(repoRoot, file), text);
  }
  return { repoRoot, all: Object.keys(files).sort() };
}

const NEXTRA_PACKAGE = JSON.stringify({ name: 'dev-docs', private: true, scripts: { dev: 'next dev', build: 'next build' }, dependencies: { next: '15.5.0', nextra: '4.6.0', 'nextra-theme-docs': '4.6.0', react: '19.1.0' } });
const DOCUSAURUS_PACKAGE = JSON.stringify({ name: 'api-guide', private: true, scripts: { dev: 'docusaurus start', build: 'docusaurus build' }, dependencies: { '@docusaurus/core': '3.9.2', react: '19.1.0' } });
const NEXTRA_SITE: Record<string, string> = {
  'docs/dev/package.json': NEXTRA_PACKAGE,
  'docs/dev/package-lock.json': '{}',
  'docs/dev/next.config.mjs': 'export default {};\n',
  'docs/dev/app/[lang]/layout.tsx': 'export default function Layout() { return null; }\n',
  'docs/dev/content/vi/index.mdx': '# Trang chủ\n',
  'docs/dev/content/vi/guide/setup.mdx': '# Cài đặt\n',
  'docs/dev/content/en/index.mdx': '# Home\n',
  'docs/dev/content/en/guide/setup.mdx': '# Setup\n',
};
const DOCUSAURUS_SITE: Record<string, string> = {
  'docs/api-guide/package.json': DOCUSAURUS_PACKAGE,
  'docs/api-guide/package-lock.json': '{}',
  'docs/api-guide/docusaurus.config.ts': 'export default {};\n',
  'docs/api-guide/docs/intro.md': '# Giới thiệu\n',
  'docs/api-guide/i18n/en/docusaurus-plugin-content-docs/current/intro.md': '# Intro\n',
};
const codes = (found: readonly { code: string; path: string }[]) => found.map((finding) => [finding.code, finding.path]);

test('the declaration: docs.sites is a non-empty list of named sites, each one stack and the two locales with vi the default', () => {
  assert.deepEqual(declarationShapeProblems(declarationOf({ sites: [NEXTRA, DOCUSAURUS] }), ['be', 'fe']), []);
  assert.deepEqual(docsSitesOf(declarationOf({ sites: [NEXTRA, DOCUSAURUS] })).map((site) => site.name), ['api-guide', 'dev'], 'sorted by name');
  assert.deepEqual(docsSitesOf(declarationOf(undefined)), [], 'no block, no site');
  for (const [value, words] of [
    [{}, /docs\.sites must be a non-empty list/],
    [{ sites: [] }, /docs\.sites must be a non-empty list/],
    [{ sites: [NEXTRA], extra: 1 }, /docs has unknown key extra/],
    [{ sites: [{ ...NEXTRA, name: 'Dev' }] }, /kebab-case folder name/],
    [{ sites: [NEXTRA, NEXTRA] }, /declared twice/],
    [{ sites: [{ ...NEXTRA, stack: 'vitepress' }] }, /stack must be nextra or docusaurus/],
    [{ sites: [{ ...NEXTRA, locales: ['vi'] }] }, /locales must be \["vi","en"\]/],
    [{ sites: [{ ...NEXTRA, locales: ['vi', 'en', 'fr'] }] }, /locales must be/],
    [{ sites: [{ ...NEXTRA, defaultLocale: 'en' }] }, /defaultLocale must be vi/],
    [{ sites: [{ ...NEXTRA, theme: 'x' }] }, /has unknown key theme/],
    ['dev', /docs must be an object/],
  ] as Array<[Json, RegExp]>) assert.match(docsBlockProblems(value).join('\n'), words);
  assert.match(declarationShapeProblems(declarationOf({ sites: [{ ...NEXTRA, stack: 'x' }] }), ['be', 'fe']).join('\n'), /docs\.sites\[0\]\.stack/, 'judged with the rest of hfs.json');
  assert.deepEqual(declarationShapeProblems(declarationOf(undefined), ['be', 'fe']), [], 'an app without sites is unchanged');
});

test('the slots: a declared site folder is app.docs-site and its build output app.docs-site-build; an undeclared one is neither', () => {
  const resolver = createSlotResolver(manifest, declare({ sites: [NEXTRA, DOCUSAURUS] }));
  assert.equal(resolver.classifyPath('docs/dev/content/vi/index.mdx').slot, 'app.docs-site');
  assert.equal(resolver.classifyPath('docs/api-guide/i18n/en/docusaurus-plugin-content-docs/current/intro.md').slot, 'app.docs-site');
  assert.equal(resolver.classifyPath('docs/dev/.next/cache/x.json').slot, 'app.docs-site-build');
  assert.equal(resolver.trackingOf('docs/api-guide/build/index.html'), 'ignored');
  assert.equal(resolver.trackingOf('docs/dev/node_modules/next/package.json'), 'ignored', "the site's own node_modules/ is ignored with its build output");
  assert.notEqual(resolver.classifyPath('docs/other/package.json').slot, 'app.docs-site', 'a folder no entry declares is no site');
  const none = createSlotResolver(manifest, declare(undefined));
  assert.notEqual(none.classifyPath('docs/dev/content/vi/index.mdx').slot, 'app.docs-site');
});

test('`docs-site-undeclared` a whole nextra site and a whole docusaurus site have no finding', (t) => {
  const { repoRoot, all } = tree(t, { ...NEXTRA_SITE, ...DOCUSAURUS_SITE });
  assert.deepEqual(docsSitesFindings({ repoRoot, files: all, repo: declare({ sites: [NEXTRA, DOCUSAURUS] }) }), []);
});

test('`docs-site-undeclared` the declaration and the tree agree each way: an undeclared site folder and a declared site with no folder', (t) => {
  const { repoRoot, all } = tree(t, { ...NEXTRA_SITE, 'docs/stray/package.json': '{}' });
  const found = docsSitesFindings({ repoRoot, files: all, repo: declare({ sites: [NEXTRA, DOCUSAURUS] }) });
  assert.deepEqual(codes(found), [
    ['HFS_DOCS_SITE_UNDECLARED', 'docs/stray/package.json'],
    ['HFS_DOCS_SITE_MISSING', 'docs/api-guide/'],
  ]);
  assert.match(found[0]!.message, /add \{ "name": "stray"/);
});

test('`docs-site-undeclared` the stack: the package.json names its stack, never the other one, and the dev and build scripts', (t) => {
  const wrong = { ...NEXTRA_SITE, 'docs/dev/package.json': JSON.stringify({ scripts: { dev: 'next dev' }, dependencies: { next: '15.5.0', nextra: '4.6.0', '@docusaurus/core': '3.9.2' } }) };
  const { repoRoot, all } = tree(t, wrong);
  const found = docsSitesFindings({ repoRoot, files: all, repo: declare({ sites: [NEXTRA] }) });
  assert.deepEqual(found.map((finding) => finding.code), ['HFS_DOCS_SITE_STACK', 'HFS_DOCS_SITE_STACK', 'HFS_DOCS_SITE_STACK']);
  assert.match(found[0]!.message, /does not declare nextra-theme-docs/);
  assert.match(found[1]!.message, /declares @docusaurus\/core of the other stack/);
  assert.match(found[2]!.message, /no build script/);
  const docusaurus = { ...DOCUSAURUS_SITE, 'docs/api-guide/package.json': JSON.stringify({ scripts: { dev: 'x', build: 'y' }, devDependencies: { nextra: '4.6.0' } }) };
  const other = tree(t, docusaurus);
  assert.deepEqual(docsSitesFindings({ repoRoot: other.repoRoot, files: other.all, repo: declare({ sites: [DOCUSAURUS] }) }).map((finding) => finding.message.includes('@docusaurus/core') || finding.message.includes('nextra')), [true, true], 'a docusaurus site lacks @docusaurus/core and holds nextra');
});

for (const suffix of ['ts', 'mjs'] as const) {
  test(`\`docs-site-undeclared\` a nextra site with only next.config.${suffix} meets the config requirement`, (t) => {
    const files = { ...NEXTRA_SITE };
    delete files['docs/dev/next.config.mjs'];
    files[`docs/dev/next.config.${suffix}`] = 'export default {};\n';
    const { repoRoot, all } = tree(t, files);
    assert.deepEqual(docsSitesFindings({ repoRoot, files: all, repo: declare({ sites: [NEXTRA] }) }), []);
  });
}

test('`docs-site-undeclared` a nextra site missing both tracked configs reports one finding with both choices', (t) => {
  const files = { ...NEXTRA_SITE };
  delete files['docs/dev/next.config.mjs'];
  const { repoRoot, all } = tree(t, files);
  const found = docsSitesFindings({ repoRoot, files: all, repo: declare({ sites: [NEXTRA] }) });
  assert.deepEqual(codes(found), [['HFS_DOCS_SITE_FILE_MISSING', 'docs/dev/next.config.ts']]);
  assert.ok(found[0]!.message.includes('docs/dev/next.config.ts or docs/dev/next.config.mjs'));
});

test('`docs-site-undeclared` the files each stack needs, and a page folder for every declared locale', (t) => {
  const nextra = Object.fromEntries(Object.entries(NEXTRA_SITE).filter(([file]) => !file.includes('layout') && !file.endsWith('package-lock.json') && !file.includes('content/en/')));
  const { repoRoot, all } = tree(t, nextra);
  assert.deepEqual(codes(docsSitesFindings({ repoRoot, files: all, repo: declare({ sites: [NEXTRA] }) })), [
    ['HFS_DOCS_SITE_FILE_MISSING', 'docs/dev/package-lock.json'],
    ['HFS_DOCS_SITE_FILE_MISSING', 'docs/dev/app/layout.jsx'],
    ['HFS_DOCS_SITE_FILE_MISSING', 'docs/dev/content/en/'],
    ['HFS_DOCS_SITE_LOCALE_PARITY', 'docs/dev/content/en/guide/setup.mdx'],
    ['HFS_DOCS_SITE_LOCALE_PARITY', 'docs/dev/content/en/index.mdx'],
  ]);
  const docusaurus = Object.fromEntries(Object.entries(DOCUSAURUS_SITE).filter(([file]) => !file.includes('docusaurus.config') && !file.includes('/i18n/')));
  const other = tree(t, docusaurus);
  assert.deepEqual(codes(docsSitesFindings({ repoRoot: other.repoRoot, files: other.all, repo: declare({ sites: [DOCUSAURUS] }) })).slice(0, 2), [
    ['HFS_DOCS_SITE_FILE_MISSING', 'docs/api-guide/docusaurus.config.js'],
    ['HFS_DOCS_SITE_FILE_MISSING', 'docs/api-guide/i18n/en/docusaurus-plugin-content-docs/current/'],
  ], 'docusaurus keeps the default locale in docs/ and every other one under i18n/<locale>/docusaurus-plugin-content-docs/current/');
});

test('`docs-site-undeclared` locale parity: every page of the default locale has its counterpart at the same path, and no other locale holds more', (t) => {
  const site = { ...DOCUSAURUS_SITE, 'docs/api-guide/docs/guide/deploy.mdx': '# Triển khai\n', 'docs/api-guide/i18n/en/docusaurus-plugin-content-docs/current/extra.md': '# Extra\n', 'docs/api-guide/docs/_category_.json': '{}' };
  const { repoRoot, all } = tree(t, site);
  const found = docsSitesFindings({ repoRoot, files: all, repo: declare({ sites: [DOCUSAURUS] }) });
  assert.deepEqual(codes(found), [
    ['HFS_DOCS_SITE_LOCALE_PARITY', 'docs/api-guide/i18n/en/docusaurus-plugin-content-docs/current/guide/deploy.mdx'],
    ['HFS_DOCS_SITE_LOCALE_PARITY', 'docs/api-guide/i18n/en/docusaurus-plugin-content-docs/current/extra.md'],
  ], 'only .md and .mdx are pages');
  assert.match(found[0]!.message, /has no en counterpart/);
  assert.match(found[1]!.message, /has no page in the default locale vi/);
});

test('`docs-site-undeclared` a site holds no harness context and tracks no build output', (t) => {
  const { repoRoot, all } = tree(t, {
    ...NEXTRA_SITE,
    'docs/dev/.claude/settings.json': '{}',
    'docs/dev/content/vi/AGENTS.md': '# agents\n',
    'docs/dev/out/index.html': '<html></html>\n',
    'docs/dev/node_modules/x/index.js': '\n',
  });
  fs.writeFileSync(path.join(repoRoot, 'docs/dev/CLAUDE.md'), '# untracked, still forbidden\n');
  const found = docsSitesFindings({ repoRoot, files: all, repo: declare({ sites: [NEXTRA] }) });
  assert.deepEqual(codes(found.filter((finding) => finding.code === 'HFS_DOCS_SITE_FORBIDDEN')).sort(), [
    ['HFS_DOCS_SITE_FORBIDDEN', 'docs/dev/.claude'],
    ['HFS_DOCS_SITE_FORBIDDEN', 'docs/dev/CLAUDE.md'],
    ['HFS_DOCS_SITE_FORBIDDEN', 'docs/dev/content/vi/AGENTS.md'],
    ['HFS_DOCS_SITE_FORBIDDEN', 'docs/dev/node_modules/'],
    ['HFS_DOCS_SITE_FORBIDDEN', 'docs/dev/out/'],
  ]);
});

test('a site is its own npm project: `dep-version-skew` and the canon pins never read its package.json', (t) => {
  const { repoRoot, all } = tree(t, {
    'package.json': JSON.stringify({ name: 'demo', dependencies: { react: '19.2.0' } }),
    'docs/dev/package.json': JSON.stringify({ name: 'dev-docs', dependencies: { react: '18.3.1' } }),
  });
  assert.deepEqual(depFindings({ repoRoot, files: all }), [], 'the site keeps its own versions');
  const pins = { react: { version: '19.2.0', side: 'both' } } as Json;
  assert.deepEqual(pinFindings({ repoRoot, files: all, profile: APP_SCOPE, pins }), []);
});

test('sync: the managed ignore lines name what each declared site builds, and nothing without a site', () => {
  assert.deepEqual(docsVariables({ docsSites: [] }), { docsGitignore: '', docsIgnore: '' });
  const repo = declare({ sites: [NEXTRA, DOCUSAURUS] });
  const lines = docsVariables(repo);
  assert.equal(lines.docsGitignore, [
    "# docs sites (hfs.json docs.sites): what each site's build writes, never tracked",
    'docs/api-guide/build/',
    'docs/api-guide/.docusaurus/',
    'docs/dev/out/',
    'docs/dev/public/_pagefind/',
  ].join('\n'));
  assert.equal(lines.docsIgnore, 'docs/api-guide/\ndocs/dev/');
});
