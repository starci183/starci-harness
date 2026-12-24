// proves: HFS_APP_GALLERY_SCREEN_INVALID
// proves: HFS_APP_GALLERY_REGION_LOST
// proves: UI_PLACE_MISSING
// Schema 2 of screen.yaml (runtime/scripts/hfs/screen-yaml.mts; contexts/media/screen-record/when-used.yaml, contexts/ui/structure/fold/part-place.yaml): every region of a page has a place
// with its reason, and a region the base version had is never dropped in silence (rules/gallery-coupling.mts). Schema 1 stays valid as it stands.
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { starterDeclaration } from '../scaffold/app.mjs';
import { changedSince, regionLostFindings } from '../runtime/scripts/hfs/rules/gallery-coupling.mjs';
import { appGalleryFindings } from '../runtime/scripts/hfs/rules/gallery.mjs';
import { auditBrief, nextCycle, nextRound, parseScreen, PLACES, SCREEN_SCHEMA, stringifyYaml } from '../runtime/scripts/hfs/screen-yaml.mjs';
import { parseYaml } from '../runtime/engine/yaml.mjs';
import { uiAuditFindings } from '../cache/uiaudit-family.mjs';
import { bundledPresets } from '../managed/index.mjs';
import { nativeOrchestrate } from './fixtures/orchestrate.mts';
import { main } from './main.mjs';

type Region = Record<string, unknown>;
const region = (id: string, place: string | undefined, over: Region = {}): Region => ({ id, title: id, why: 'Người đọc cần nó ở đây', ...(place === undefined ? {} : { place }), ...over });
const document = (sections: Region[], over: Record<string, unknown> = {}): Record<string, unknown> => ({
  schema: 2, screen: 'leads/detail', title: 'Khách tiềm năng', route: '/leads/[id]', area: 'leads', summary: 'Một khách tiềm năng', code: ['features/pages/LeadPage'],
  shots: { 1440: { file: '1440.png', sha256: null }, 390: { file: '390.png', sha256: null } }, sections, considered: [], audit: null, ...over,
});
const problems = (sections: Region[], over: Record<string, unknown> = {}): string[] => parseScreen(stringifyYaml(document(sections, over)), 'leads/detail').doc;
/** Exactly one problem, saying `message` and naming the rule it applies. */
const refused = (sections: Region[], message: RegExp, over: Record<string, unknown> = {}): void => {
  const found = problems(sections, over);
  assert.equal(found.length, 1, found.join('; '));
  assert.match(found[0] as string, message);
};
const accepted = (sections: Region[], over: Record<string, unknown> = {}): void => assert.deepEqual(problems(sections, over), []);

test('place is required and one of the eight', () => {
  assert.equal(SCREEN_SCHEMA, 2);
  refused([region('header', undefined)], /sections\[0\] \(header\) has no place.*contexts\/ui\/structure\/fold\/part-place\.yaml/u);
  refused([region('header', 'sidebar')], /place is "sidebar".*contexts\/ui\/structure\/fold\/part-place\.yaml/u);
  const extra: Record<string, Region> = { setting: { answer: 'Minh' }, accordion: { answer: '5 mốc' }, page: { to: '/leads' } };
  for (const place of PLACES) accepted([region('header', place, extra[place] ?? {})]);
  refused([{ id: 'header', title: 'x', place: 'frame' }], /why is missing/u);
});

test('a setting and an accordion show their answer', () => {
  for (const place of ['setting', 'accordion']) {
    refused([region('owner', place)], /answer is missing.*contexts\/ui\/structure\/fold\/closed-row\.yaml/u);
    refused([region('owner', place, { answer: ' ' })], /answer is missing/u);
    accepted([region('owner', place, { answer: 'Trần Minh' })]);
  }
  refused([region('owner', 'open', { answer: 3 })], /answer is not a text/u);
});

test('a page region names a route or a gallery screen; omitted may; any other place may not', () => {
  refused([region('orders', 'page')], /to is missing.*contexts\/ui\/structure\/fold\/part-place\.yaml/u);
  for (const to of ['orders', 'https://x.y/orders', 'a/b/c', 3]) refused([region('orders', 'page', { to })], /write a route starting with "\/"/u);
  for (const to of ['/leads/[id]/orders', '/', 'leads/orders']) accepted([region('orders', 'page', { to })]);
  accepted([region('orders', 'omitted', { to: 'leads/orders' })]);
  accepted([region('orders', 'omitted')]);
  refused([region('orders', 'open', { to: '/orders' })], /to belongs to place page or omitted/u);
});

test('an urgent region is open', () => {
  refused([region('failure', 'accordion', { answer: 'Lỗi', urgent: true })], /is urgent and its place is accordion.*place: open.*contexts\/ui\/structure\/fold\/part-place\.yaml/u);
  refused([region('failure', 'open', { urgent: 'yes' })], /urgent is not true/u);
  accepted([region('failure', 'open', { urgent: true })]);
});

test('was is a list of older ids', () => {
  refused([region('history', 'open', { was: 'timeline' })], /was is not a list/u);
  refused([region('history', 'open', { was: ['Time line'] })], /was is not a list/u);
  accepted([region('history', 'open', { was: ['timeline', 'notes'] })]);
});

test('an omitted region holds no action', () => {
  refused([region('export', 'omitted', { actions: ['Xuất CSV'] })], /still has actions \("Xuất CSV"\): move each action.*contexts\/ui\/structure\/fold\/part-place\.yaml/u);
  accepted([region('export', 'omitted', { actions: [] }), region('menu', 'frame', { actions: ['Xuất CSV'] })]);
});

test('at most four regions are open, unless the page is a workspace; form is a reason', () => {
  const open = (count: number): Region[] => Array.from({ length: count }, (_, index) => region(`r${String(index)}`, 'open'));
  accepted([region('header', 'frame'), ...open(4)]);
  refused(open(5), /has 5 sections with place: open \(r0, r1, r2, r3, r4\), at most 4.*contexts\/ui\/structure\/fold\/open-regions\.yaml/u);
  accepted(open(5), { workspace: 'Trình soạn quy trình: các khung cùng làm việc' });
  refused(open(1), /workspace is not a text/u, { workspace: ' ' });
  refused(open(5), /at most 4/u, { form: 'Trang tạo khách' });
  accepted(open(1), { form: 'Trang tạo khách' });
  for (const form of ['', true]) refused(open(1), /form is not a text/u, { form });
});

test('an unknown key of a schema 2 section is refused; schema 1 is judged as before', () => {
  refused([region('header', 'open', { fields: 'six' })], /has the unknown key fields/u);
  const old = [{ id: 'header', title: 'x', why: 'y', anything: 1 }, ...Array.from({ length: 6 }, (_, index) => ({ id: `r${String(index)}`, title: 'x', why: 'y' }))];
  assert.deepEqual(problems(old, { schema: 1 }), []);
  refused(old, /unknown key form/u, { schema: 1, form: 'x' });
  refused(old, /schema is 3, expected 2 \(or 1/u, { schema: 3 });
});

test('a lead page with seven open regions fails; the same page with its regions placed passes', () => {
  const names = ['next-step', 'contact', 'owner', 'timeline', 'notes', 'orders', 'source'];
  refused([region('header', 'frame'), ...names.map((id) => region(id, 'open'))], /has 7 sections with place: open/u);
  accepted([
    region('header', 'frame', { actions: ['Sửa', 'Xóa'] }),
    region('next-step', 'open', { urgent: true, actions: ['Gọi ngay'] }),
    region('contact', 'open'),
    region('owner', 'setting', { answer: 'Trần Minh', actions: ['Đổi'] }),
    region('history', 'accordion', { answer: '5 mốc, mới nhất 10:12', was: ['timeline', 'notes'] }),
    region('orders', 'page', { to: '/leads/[id]/orders' }),
    region('source', 'accordion', { answer: 'Biểu mẫu trang chủ' }),
  ]);
});

test('a workflow settings tab whose fields stand open fails; its settings rows pass', () => {
  const fields = ['name', 'trigger', 'schedule', 'retry', 'limit', 'notify'];
  refused(fields.map((id) => region(id, 'open', { actions: ['Lưu'] })), /has 6 sections with place: open/u);
  refused(fields.map((id) => region(id, 'setting', { ...(id === 'retry' ? {} : { answer: 'Đã đặt' }), actions: ['Đổi'] })), /\(retry\)\.answer is missing/u);
  accepted([...fields.map((id) => region(id, 'setting', { answer: 'Đã đặt', actions: ['Đổi'] })), region('editor', 'dialog', { actions: ['Lưu'] })]);
});

test('a broken connection whose consequence is folded fails; open at the top it passes', () => {
  const rest = [region('account', 'setting', { answer: 'shop@example.test', actions: ['Đổi'] })];
  refused([...rest, region('consequence', 'accordion', { answer: '12 tin chưa gửi', urgent: true, actions: ['Kết nối lại'] })], /\(consequence\) is urgent and its place is accordion/u);
  accepted([region('consequence', 'open', { urgent: true, actions: ['Kết nối lại'] }), ...rest]);
});

test('the starter screens are schema 2 and valid; ui-audit, ui-audit-close and the brief keep the places', () => {
  const pages = fileURLToPath(new URL('../templates/app/skeleton/gallery/pages/', import.meta.url));
  const ids = fs.readdirSync(pages).flatMap((area) => fs.readdirSync(path.join(pages, area)).map((screen) => `${area}/${screen}`));
  assert.ok(ids.length >= 6);
  for (const id of ids) {
    const parsed = parseScreen(fs.readFileSync(path.join(pages, ...id.split('/'), 'screen.yaml'), 'utf8'), id);
    assert.equal(parsed.value?.['schema'], 2, id);
    assert.deepEqual([parsed.parseError, ...parsed.doc, ...parsed.audit], [null], id);
  }
  const value = document([region('failure', 'open', { urgent: true }), region('history', 'accordion', { answer: '5 mốc', was: ['timeline'] }), region('orders', 'page', { to: '/orders' })], { workspace: 'Bảng việc', form: 'Trang điền' });
  const round = nextRound(value, { disk: { 1440: 'a'.repeat(64), 390: 'b'.repeat(64) }, builder: 'a', auditor: 'b', now: '2026-12-22T00:00:00.000Z' }).value;
  const cycled = nextCycle(round, { reason: 'again' });
  assert.ok('value' in cycled);
  for (const next of [round, cycled.value]) {
    const written = parseYaml(stringifyYaml(next)) as Record<string, unknown>;
    for (const key of ['schema', 'sections', 'workspace', 'form']) assert.deepEqual(written[key], value[key], key);
    assert.deepEqual(parseScreen(stringifyYaml(next), 'leads/detail').doc, []);
  }
  const brief = auditBrief({ id: 'leads/detail', folder: 'f', value, shotPaths: [], laws: [] });
  assert.match(brief, /the layout lens reads every one/u);
  for (const line of ['- workspace: Bảng việc', '- form: Trang điền', '- failure: open, urgent;', '- history: accordion, the closed row shows "5 mốc";', '- orders: page, at /orders;']) assert.ok(brief.includes(line), line);
  assert.match(auditBrief({ id: 'leads/detail', folder: 'f', value: { ...value, schema: 1 }, shotPaths: [], laws: [] }), /schema 1 and gives no place/u);
});

const FILE = 'gallery/pages/leads/detail/screen.yaml';
const FEATURE = 'fe/apps/web/src/features/pages/LeadPage/index.tsx';
const gitEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));
const git = (cwd: string, ...args: string[]): string => {
  const run = spawnSync('git', args, { cwd, encoding: 'utf8', env: gitEnv, windowsHide: true });
  assert.equal(run.status, 0, `git ${args.join(' ')}: ${run.stderr}`);
  return run.stdout.trim();
};
const write = (root: string, file: string, text: string): void => {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), text);
};
/** An app on a lane whose base (origin/dev) holds the screen as `base`. */
function app(t: TestContext, base: Record<string, unknown> | null): { root: string; base: string } {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-screen-places-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  git(root, 'init', '-q', '-b', 'main');
  for (const [key, value] of [['user.email', 'a@b.c'], ['user.name', 'n'], ['commit.gpgsign', 'false'], ['core.autocrlf', 'false']] as const) git(root, 'config', key, value);
  write(root, 'hfs.json', `${JSON.stringify(starterDeclaration('fixture', undefined), null, 2)}\n`);
  write(root, 'fe/apps/web/src/app/[locale]/leads/[id]/page.tsx', 'import { LeadPage } from "@/features/pages/LeadPage"\nexport default LeadPage\n');
  write(root, FEATURE, 'export const LeadPage = () => null\n');
  if (base !== null) write(root, FILE, stringifyYaml(base));
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'one');
  const head = git(root, 'rev-parse', 'HEAD');
  git(root, 'update-ref', 'refs/remotes/origin/dev', head);
  git(root, 'switch', '-q', '-c', 'lane/x');
  return { root, base: head };
}
const lost = (root: string, base: string | null) => regionLostFindings({ repoRoot: root, changed: changedSince(root, base), base });
const OLD = document([{ id: 'header', title: 'x', why: 'y' }, { id: 'timeline', title: 'x', why: 'y', actions: ['Thêm ghi chú', 'Lọc'] }], { schema: 1 });

test('REGION_LOST: a dropped id is named with its actions; the id, a `was` or an omitted section accounts for it', (t) => {
  const { root, base } = app(t, OLD);
  write(root, FILE, stringifyYaml(document([region('header', 'frame')])));
  const [finding, ...others] = lost(root, base);
  assert.deepEqual(others, []);
  assert.equal(finding?.code, 'HFS_APP_GALLERY_REGION_LOST');
  assert.equal(finding.level, 'error');
  assert.equal(finding.path, FILE);
  assert.match(finding.message, /"timeline" of its base version.*"timeline" had the actions "Thêm ghi chú", "Lọc".*contexts\/ui\/structure\/fold\/part-place\.yaml/u);
  for (const next of [region('timeline', 'accordion', { answer: '5 mốc' }), region('history', 'accordion', { answer: '5 mốc', was: ['timeline'] }), region('timeline', 'omitted')]) {
    write(root, FILE, stringifyYaml(document([region('header', 'frame'), next])));
    assert.deepEqual(lost(root, base), [], JSON.stringify(next));
  }
  write(root, FILE, stringifyYaml(document([region('header', 'frame'), region('history', 'open')])));
  assert.equal(lost(root, base).length, 1, 'renamed with no was');
});

test('REGION_LOST: a region the base omitted may go; no base, a new file, a schema 1 file and an unchanged file judge nothing', (t) => {
  const omitted = app(t, document([region('header', 'frame'), region('source', 'omitted')]));
  write(omitted.root, FILE, stringifyYaml(document([region('header', 'frame')])));
  assert.deepEqual(lost(omitted.root, omitted.base), []);
  const { root, base } = app(t, OLD);
  assert.deepEqual(lost(root, base), []);
  write(root, FILE, stringifyYaml({ ...OLD, sections: [{ id: 'header', title: 'x', why: 'y' }] }));
  assert.deepEqual(lost(root, base), [], 'schema 1');
  write(root, FILE, stringifyYaml(document([region('header', 'frame')])));
  assert.deepEqual(regionLostFindings({ repoRoot: root, changed: [FILE], base: null }), [], 'no base');
  const fresh = app(t, null);
  write(fresh.root, FILE, stringifyYaml(document([region('header', 'frame')])));
  git(fresh.root, 'add', '-A');
  assert.deepEqual(lost(fresh.root, fresh.base), [], 'no version at the base');
});

test('`starci app check` refuses a lost region in both environments, on the lane base', async (t) => {
  const { root } = app(t, OLD);
  // a front end alone: the contract emit of a back end needs an installed one
  const declared = JSON.parse(fs.readFileSync(path.join(root, 'hfs.json'), 'utf8')) as { sides: Record<string, unknown> };
  write(root, 'hfs.json', JSON.stringify({ ...declared, sides: { fe: declared.sides['fe'] } }));
  write(root, FILE, stringifyYaml(document([region('header', 'frame')])));
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'two');
  for (const env of ['prod', 'local']) {
    let stdout = '';
    let stderr = '';
    const code = await main(['check', '--gate', 'hfs', '--json', '--env', env], { cwd: root, presets: bundledPresets(), orchestrate: nativeOrchestrate, env: { PATH: process.env.PATH }, stdout: (text: string) => { stdout += text; }, stderr: (text: string) => { stderr += text; } });
    assert.equal(code, 1, stderr);
    const findings = (JSON.parse(stdout) as { findings: { code: string; level: string; report?: boolean }[] }).findings.filter((finding) => finding.code === 'HFS_APP_GALLERY_REGION_LOST');
    assert.deepEqual(findings.map((finding) => [finding.level, finding.report ?? false]), [['error', false]], env);
  }
});

test('R395 reports a schema 2 problem as SCREEN_INVALID; UI_PLACE_MISSING lists a touched schema 1 screen alone', (t) => {
  const { root, base } = app(t, OLD);
  const invalid = () => appGalleryFindings({ repoRoot: root, repo: { kind: 'app' } as never, isRoot: true, all: [] }).filter((finding) => finding.code === 'HFS_APP_GALLERY_SCREEN_INVALID');
  const places = () => uiAuditFindings({ repoRoot: root, changed: changedSince(root, base), base }).findings.filter((finding) => finding.code === 'UI_PLACE_MISSING');
  assert.deepEqual(invalid(), []);
  assert.deepEqual(places(), [], 'an untouched screen');
  write(root, FEATURE, 'export const LeadPage = () => 1\n');
  assert.equal(places().length, 1);
  assert.match(String(places()[0]?.message), /write the place of each region \(contexts\/ui\/structure\/fold\/part-place\.yaml\)/u);
  write(root, FILE, stringifyYaml(document([region('header', 'frame'), region('timeline', 'accordion')])));
  assert.deepEqual(places(), []);
  assert.match(String(invalid()[0]?.message), /answer is missing/u);
});
