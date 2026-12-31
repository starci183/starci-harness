// proves: FE_FONT_LOAD
// `fe-font-load`: the typeface is loaded by next/font from the app's own origin. The finder over small front ends, then the check a lane runs before it lands on dev
// (`app check --env prod`, here narrowed to `--gate hfs`) through the real hfs family: each fault is an error there and in `--env local`, and the repaired app has none.
import { nativeOrchestrate } from '../../../../../test/fixtures/orchestrate.mts';
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import prettier from 'prettier';
import { main } from '../../../../../src/main.mjs';
import { bundledPresets } from '../../../../../managed/index.mjs';
import { git } from '../../../../../test/helpers/pre-push-fixture.mjs';
import { localOnlyCodes } from '../../check/check-env.mjs';
import { CONTENT_CODES, FINDERS } from '../content-findings.mjs';
import { fontLoadFindings, refusedFonts } from './font-load.mjs';

const FONT = 'apps/web/src/modules/brand/font.ts';
const CONFIG = 'apps/web/next.config.ts';
const face = (subsets: string): string => `import { Inter } from "next/font/google"\n\nconst brandFont = Inter({ subsets: ${subsets}, variable: "--font-sans", display: "swap" })\n\n/** The body class. */\nexport const brandFontClass = \`\${brandFont.variable} \${brandFont.className}\`\n`;
const policy = (text: string): string => `/** The policy. */\nexport const POLICY = ${text}\n`;
const GOOD: Readonly<Record<string, string>> = {
  [FONT]: face('["latin", "vietnamese"]'),
  'apps/web/src/modules/i18n/messages/vi.json': '{}\n',
  [CONFIG]: policy(`"default-src 'none'; script-src 'self'; font-src 'self'"`),
};
/** Each fault as the one file that carries it. */
const FAULTS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  'google-url': { 'apps/web/src/app/globals.css': '@import url("https://fonts.googleapis.com/css2?family=Inter");\n' },
  'no-vietnamese': { [FONT]: face('["latin"]') },
  policy: { [CONFIG]: policy(`"default-src 'none'; script-src 'self'; style-src 'self'"`) },
};

function write(root: string, files: Readonly<Record<string, string>>): void {
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
}
function temp(t: TestContext): string {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-font-load-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}
function judge(t: TestContext, files: Readonly<Record<string, string>>): unknown[] {
  const root = temp(t);
  write(root, files);
  return fontLoadFindings({ repoRoot: root, files: Object.keys(files), repo: { profile: 'fe' } }).map((finding) => [finding.level, finding.path, finding['line'], finding['fault']]);
}

test('FE_FONT_LOAD ships with the check and blocks in every environment', () => {
  assert.ok(CONTENT_CODES.includes('FE_FONT_LOAD'));
  assert.ok((FINDERS as readonly unknown[]).includes(fontLoadFindings));
  assert.ok(!localOnlyCodes().has('FE_FONT_LOAD'));
});

test('FE_FONT_LOAD: the pattern passes; each fault is refused where it stands', (t) => {
  assert.deepEqual(judge(t, GOOD), []);
  assert.deepEqual(judge(t, { ...GOOD, ...FAULTS['google-url'] }), [['error', 'apps/web/src/app/globals.css', 1, 'google-url']]);
  assert.deepEqual(judge(t, { ...GOOD, ...FAULTS['no-vietnamese'] }), [['error', FONT, 3, 'no-vietnamese']]);
  assert.deepEqual(judge(t, { ...GOOD, ...FAULTS['policy'] }), [['error', CONFIG, 2, 'policy']]);
});

test('FE_FONT_LOAD: a Google Fonts link, preconnect or policy host is refused; a comment is not', (t) => {
  const page = 'apps/web/src/app/page.tsx';
  assert.deepEqual(judge(t, { [page]: 'export const Page = () => <link rel="preconnect" href="https://fonts.gstatic.com" />\n' }), [['error', page, 1, 'google-url']]);
  assert.deepEqual(judge(t, { [CONFIG]: policy(`"default-src 'self'; font-src 'self' fonts.gstatic.com"`) }), [['error', CONFIG, 2, 'google-url']]);
  assert.deepEqual(judge(t, { [page]: '// never https://fonts.googleapis.com\nexport const Page = () => null\n', 'apps/web/src/app/globals.css': '/* not https://fonts.googleapis.com */\n' }), []);
});

test('FE_FONT_LOAD: only an app that speaks Vietnamese needs the subset, wherever the face is held', (t) => {
  const latin = face('["latin"]');
  assert.deepEqual(judge(t, { [FONT]: latin, 'apps/web/src/modules/i18n/messages/en.json': '{}' }), []);
  assert.deepEqual(judge(t, { [FONT]: latin, 'apps/admin/src/modules/i18n/messages/vi.json': '{}' }), [], 'another app speaks it');
  assert.deepEqual(judge(t, { 'packages/brand/src/font.mts': latin, 'apps/web/src/modules/i18n/messages/vi.json': '{}' }), [['error', 'packages/brand/src/font.mts', 3, 'no-vietnamese']]);
  assert.deepEqual(judge(t, { 'src/app/layout.jsx': `${latin}export default () => <html lang="vi"><body className={brandFontClass} /></html>\n` }), [['error', 'src/app/layout.jsx', 3, 'no-vietnamese']]);
  assert.deepEqual(judge(t, { ...GOOD, [FONT]: face('SUBSETS') }), [], 'a computed list is not judged');
});

test('FE_FONT_LOAD: a policy is read as the source composes it, and only a page of an app with next/font is judged', (t) => {
  for (const text of [
    `"default-src 'none'; script-src 'self' " + hashes + "; connect-src 'self'"`,
    "`default-src 'none'; script-src 'nonce-${nonce}'; style-src 'self'`",
    `["default-src 'none'", "script-src 'self'"].join("; ")`,
  ]) assert.deepEqual(judge(t, { ...GOOD, [CONFIG]: policy(text) }), [['error', CONFIG, 2, 'policy']], text);
  const bad = FAULTS['policy'] as Record<string, string>;
  assert.deepEqual(judge(t, bad), [], 'no next/font');
  assert.deepEqual(judge(t, { ...bad, 'apps/admin/src/modules/brand/font.ts': face('["latin"]') }), [], 'the face of another app');
  assert.notEqual(refusedFonts("default-src 'none'; script-src 'self'; font-src data:"), null);
  assert.notEqual(refusedFonts("default-src https://cdn.example.com; script-src 'self'"), null);
  for (const lawful of [
    "default-src 'self'; script-src 'self'", "default-src https:; script-src 'self'", "script-src 'self'", "default-src 'none'; script-src 'self'; font-src 'self'",
    "default-src 'none'; frame-ancestors 'none'", "default-src 'none'; img-src https: data:; style-src 'unsafe-inline'", "default-src 'none'; script-src 'unsafe-inline'",
    "default-src 'none'; script-src 'self'; \u0001", "default-src \u0001; script-src 'self'",
  ]) assert.equal(refusedFonts(lawful), null, lawful);
});

/** `app check` over a committed fixture app: the exit code and the FE_FONT_LOAD findings of its JSON report. */
async function check(t: TestContext, files: Readonly<Record<string, string>>, argv: readonly string[]) {
  const root = temp(t);
  write(root, {
    'hfs.json': JSON.stringify({ hfs: 3, kind: 'app', project: 'demo', sides: { fe: { grammar: 'core', apps: [{ name: 'web', kind: 'next' }] } } }),
    '.gitignore': 'node_modules/\ntool-cache/\n',
    ...Object.fromEntries(Object.entries(files).map(([file, text]) => [`fe/${file}`, text])),
  });
  git(root, 'init', '-q', '-b', 'lane/x');
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'app');
  let out = '';
  let err = '';
  const code = await main(['check', ...argv, '--json'], { orchestrate: nativeOrchestrate, cwd: root, presets: bundledPresets(), prettier, env: { ...process.env, STARCI_CACHE_HOME: path.join(root, 'tool-cache') }, stdout: (text) => { out += text; }, stderr: (text) => { err += text; } });
  assert.ok(out.trim().startsWith('{'), `no report: ${err.slice(-2000)}`);
  const report = JSON.parse(out) as { findings: { code: string; level: string; path?: string }[] };
  return { code, errors: report.findings.filter((finding) => finding.level === 'error').map((finding) => `${finding.code} ${finding.path ?? ''}`).sort() };
}

for (const [name, argv] of [['the hfs gate of the landing check', ['--env', 'prod', '--gate', 'hfs']], ['the local hfs gate', ['--env', 'local', '--gate', 'hfs']]] as const) {
  test(`FE_FONT_LOAD: ${name} refuses each fault with an error and exits 1`, { timeout: 600000 }, async (t) => {
    // The fixture lacks the managed files of a whole app, so it is red without a fault too: what a fault adds is exactly its own error.
    const good = await check(t, GOOD, argv);
    assert.ok(!good.errors.some((error) => error.startsWith('FE_FONT_LOAD')), 'the pattern has no finding');
    for (const [fault, files] of Object.entries(FAULTS)) {
      const run = await check(t, { ...GOOD, ...files }, argv);
      assert.equal(run.code, 1, fault);
      assert.deepEqual(run.errors.filter((error) => error.startsWith('FE_FONT_LOAD')), [`FE_FONT_LOAD fe/${Object.keys(files)[0] as string}`], fault);
    }
  });
}
