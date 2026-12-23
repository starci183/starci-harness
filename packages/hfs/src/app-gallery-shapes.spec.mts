// proves: UI_REVIEW_DUE
// R395, the gallery by shape (rules/gallery-shapes.mts, PROJECT-GALLERY-11): what a shape.yaml must be, and that every block is in a record once the app keeps them.
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { uiAuditFindings } from '../cache/uiaudit-family.mjs';
import { appGalleryFindings, GALLERY_FILES } from '../runtime/scripts/hfs/rules/gallery.mjs';
import { changedSince, regionLostFindings } from '../runtime/scripts/hfs/rules/gallery-coupling.mjs';
import { galleryParams } from '../runtime/scripts/hfs/gallery.mjs';
import { shapeFindings, shapeRecordProblems } from '../runtime/scripts/hfs/rules/gallery-shapes.mjs';
import { shapeMain } from '../uiaudit/shape-cli.mjs';

const ANY = { exists: () => true, screen: () => true, data: () => true };
const record = (shapes: string, head = 'schema: 1\nkind: block\ntitle: Đơn\nsource: a\nscreen: checkout/order\n'): string => `${head}shapes:\n${shapes}`;
const WAITING = '  - {id: waiting, title: Chờ, parts: [mã QR, nút Huỷ], loading: true}\n';
const problems = (shapes: string, world = ANY): string => shapeRecordProblems(record(shapes), 'block', world).join('; ');

test('a well-formed record has no problem', () => {
  assert.equal(problems(`${WAITING}  - {id: closed, title: Đóng, parts: [câu báo], covers: [hết hạn, đã huỷ], widths: [390]}\n`), '');
});

test('two shapes of the same parts are one shape, in any order', () => {
  assert.match(problems(`${WAITING}  - {id: paying, title: Đang trả, parts: [Nút Huỷ, mã QR]}\n`), /paying has the same parts as waiting: they are one shape/u);
});

test('loading and a failed read are no shapes', () => {
  for (const id of ['loading', 'order-loading', 'error', 'read-failed', 'not-found']) assert.match(problems(`${WAITING}  - {id: ${id}, title: X, parts: [y]}\n`), /are no shapes/u, id);
  assert.equal(problems(`${WAITING}  - {id: failed-runs, title: X, parts: [y]}\n`), '', 'a list of failed runs is a shape of its own');
});

test('a block or a page says whether it loads; a layout and an overlay need not', () => {
  const mute = '  - {id: waiting, title: Chờ, parts: [x]}\n';
  assert.match(problems(mute), /says nowhere whether it loads/u);
  assert.deepEqual(shapeRecordProblems(record(mute, 'schema: 1\nkind: layout\ntitle: Khung\nsource: a\nscreen: home/today\n'), 'layout', ANY), []);
});

test('what a record names must exist, and a typo in a key is named', () => {
  assert.match(problems(WAITING, { exists: () => false, screen: () => false, data: () => false }), /a does not exist.*screen checkout\/order, which the gallery does not have/u);
  assert.match(problems('  - {id: waiting, title: Chờ, part: [x], loading: false}\n'), /unknown keys part; waiting has no parts/u);
  assert.match(shapeRecordProblems('- a', 'block', ANY).join(), /is not a map/u);
  assert.match(shapeRecordProblems(record(WAITING), 'page', ANY).join(), /needs kind: page/u);
});

/** A repository with two blocks and what `files` adds. */
function repo(t: TestContext, files: Record<string, string>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-shapes-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const all: Record<string, string> = { 'fe/apps/web/src/components/blocks/Order/index.tsx': '', 'fe/apps/web/src/components/blocks/OrderQr/index.tsx': '', 'gallery/screens/checkout/order.state.json': '{}', ...files };
  for (const [file, body] of Object.entries(all)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), body);
  }
  return root;
}
const codes = (root: string): string[] => shapeFindings(root, galleryParams()).map((finding) => finding.code);
const ORDER = record(WAITING, 'schema: 1\nkind: block\ntitle: Đơn\nsource: fe/apps/web/src/components/blocks/Order\nscreen: checkout/order\n');

test('an app with no shapes is outside the rule; with one, every block is in a record', (t) => {
  assert.deepEqual(codes(repo(t, {})), []);
  const root = repo(t, { 'gallery/shapes/blocks/Order/shape.yaml': ORDER });
  const [missing, ...rest] = shapeFindings(root, galleryParams());
  assert.equal(missing?.code, 'HFS_APP_GALLERY_SHAPE_MISSING');
  assert.match(missing?.message ?? '', /1 block in no record .*"OrderQr"/u);
  assert.deepEqual(rest, []);
  assert.deepEqual(codes(repo(t, { 'gallery/shapes/blocks/Order/shape.yaml': ORDER.replace('screen:', 'with: [fe/apps/web/src/components/blocks/OrderQr]\nscreen:') })), [], 'a part goes under `with`');
});

test('a folder of no kind and a thing with no record are named', (t) => {
  const root = repo(t, { 'gallery/shapes/sheets/Order/shape.yaml': ORDER, 'gallery/shapes/overlays/Cancel/open.1440.png': '' });
  assert.deepEqual(codes(root), ['HFS_APP_GALLERY_SHAPE_INVALID', 'HFS_APP_GALLERY_SHAPE_INVALID', 'HFS_APP_GALLERY_SHAPE_MISSING']);
});

// Schema 2 (PROJECT-GALLERY-11, -12): the parts are declared once, a shape has them by id, and the review is on the record.
const V2 = `schema: 2
kind: block
title: Đơn
area: checkout
source: fe/apps/web/src/components/blocks/Order
with: [fe/apps/web/src/components/blocks/OrderQr]
at: /orders/[code]
data: checkout/order
parts:
  qr: {title: Mã QR}
  cancel: {title: Nút huỷ, actions: [Huỷ đơn]}
  closed: {title: Câu báo}
shapes:
  waiting: {title: Chờ, has: [qr, cancel], loading: true}
  closed: {title: Đóng, has: [closed], widths: [390]}
considered: []
review: null
`;
const v2 = (text: string): string => shapeRecordProblems(text, 'block', ANY).join('; ');

test('a schema 2 record names its parts once; a shape has them by id', () => {
  assert.equal(v2(V2), '');
  assert.match(v2(V2.replace('has: [closed]', 'has: [cancel, qr]')), /same parts/u);
  assert.match(v2(V2.replace('has: [closed]', 'has: [gone]')), /gone/u);
  assert.match(v2(V2.replace('widths: [390]', 'state: {mock: {}}')), /samples? .*gallery\/data|gallery\/data/u);
  assert.notEqual(v2(V2.replace('kind: block', 'kind: page')), '');
  assert.match(shapeRecordProblems(V2, 'block', { ...ANY, data: () => false }).join(), /checkout\/order/u);
});

const run = (root: string, ...argv: string[]): { code: number; out: string; err: string } => {
  let [out, err] = ['', ''];
  const code = shapeMain(argv, { cwd: root, stdout: (text) => { out += text; }, stderr: (text) => { err += text; } });
  return { code, out, err };
};
const FILE = 'gallery/shapes/blocks/Order/shape.yaml';
const shots = { 'gallery/shapes/blocks/Order/waiting.1440.png': 'a', 'gallery/shapes/blocks/Order/waiting.390.png': 'b', 'gallery/shapes/blocks/Order/closed.390.png': 'c' };
const CODE = 'import { SurfaceCard, type SurfaceCardProps } from "@starci/grammar/core"\nimport { OrderQr } from "../OrderQr"\nexport const Order = () => { useState<string>(); return <div><SurfaceCard /></div> }\n';
const MODELS = ['--builder', 'claude-sonnet-5-6', '--reviewer', 'claude-opus-5-6'];

test('a review goes round by round, and only the reviewer closes it, for the pictures it saw', (t) => {
  const root = repo(t, { [FILE]: V2, 'gallery/data/checkout/order.json': '{}', 'fe/apps/web/src/components/blocks/Order/index.tsx': CODE, ...shots });
  const file = path.join(root, FILE);
  const now = (): string => { const row = (JSON.parse(run(root, 'status', '--json').out) as { shapes: { state: string; detail: string }[] }).shapes[0]; return `${row?.state ?? ''}: ${row?.detail ?? ''}`; };
  const edit = (from: string | RegExp, to: string): void => { const text = fs.readFileSync(file, 'utf8'); assert.notEqual(text.replace(from, to), text, String(from)); fs.writeFileSync(file, text.replace(from, to)); };
  const think = (): void => { for (const line of ['saw', 'job', 'beauty', 'better']) edit(`${line}: null`, `${line}: Một câu`); };
  assert.equal(now(), 'none: not reviewed yet');
  assert.equal(run(root, 'review', 'blocks/Order').code, 1, 'the first round names its models');
  const first = run(root, 'review', 'blocks/Order', ...MODELS);
  assert.equal(first.code, 0, first.err);
  assert.equal(now(), 'waiting: round 1 waits for saw, job, beauty, better, findings, verdict');
  edit('findings: null', 'findings: []');
  assert.equal(now(), 'waiting: round 1 waits for saw, job, beauty, better, verdict', 'an empty list alone is no review');
  think();
  edit('findings: []', 'findings: [{shape: waiting, says: Mất nút huỷ, verdict: open}]');
  assert.match(run(root, 'review', 'blocks/Order').err, /round 1 still waits/u);
  assert.match(fs.readFileSync(file, 'utf8'), /beauty: Một câu/u, 'what is written stays');
  edit('verdict: null', 'verdict: fix');
  assert.equal(now(), 'open: round 1: 1 open', 'a finding needs no law');
  edit('verdict: open', 'verdict: fixed');
  assert.equal(now(), 'waiting: round 1 is answered: look again');
  assert.match(run(root, 'review', 'blocks/Order').out, /round 2[\s\S]*- waiting: Mất nút huỷ \(fixed\)/u);
  think();
  edit('findings: null', 'findings: []');
  edit('verdict: null', 'verdict: pass');
  assert.equal(now(), 'ok: 2 rounds, reviewed by claude-opus-5-6');
  fs.writeFileSync(path.join(root, 'gallery/shapes/blocks/Order/waiting.390.png'), 'new');
  assert.match(now(), /^stale: not the picture round 2 judged: waiting\.390/u);
  fs.writeFileSync(path.join(root, 'gallery/shapes/blocks/Order/waiting.390.png'), 'b');
  edit(/widths:\s+- 390/u, 'widths: [1440, 390]');
  assert.match(now(), /^stale: round 2 never judged closed\.1440/u);
});

test('the brief sends the reviewer to the audit page and the pictures, never to the text of the record or the code', (t) => {
  const beside = 'gallery/shapes/overlays/Cancel';
  const root = repo(t, { [FILE]: V2, [`${beside}/shape.yaml`]: V2.replace('kind: block', 'kind: overlay'), [`${beside}/waiting.390.png`]: 'x', 'gallery/data/checkout/order.json': '{}', 'fe/apps/web/src/components/blocks/Order/index.tsx': CODE, ...shots });
  const { out } = run(root, 'review', 'blocks/Order', ...MODELS);
  assert.match(out, /contexts\/ui\/audit\.md[\s\S]*Order\/waiting\.390\.png[\s\S]*Order\/waiting\.1440\.png[\s\S]*Cancel\/waiting\.390\.png[\s\S]*blocks\/Order\/shape\.yaml: open it at question 7/u);
  assert.doesNotMatch(out, /Mã QR|SurfaceCard|What did the reader come here to do/u);
});

test('--all writes one brief for each record without a settled review, and names the ones that are not ready', (t) => {
  const root = repo(t, { [FILE]: V2, 'gallery/shapes/overlays/Cancel/shape.yaml': V2.replace('kind: block', 'kind: overlay'), 'gallery/data/checkout/order.json': '{}', ...shots });
  assert.equal(run(root, 'review', '--all').code, 2, '--all needs a folder');
  const all = run(root, 'review', '--all', '--out', 'briefs', ...MODELS);
  assert.equal(all.code, 1);
  assert.match(all.out, /not ready +overlays\/Cancel .*has no picture[\s\S]*2 record\(s\): 1 brief\(s\) in briefs, 0 already reviewed, 1 not ready/u);
  assert.deepEqual(fs.readdirSync(path.join(root, 'briefs')), ['blocks.Order.md']);
});

test('migrate moves a screen and its sample into the record, keeps what no record shows, and writes only when told', (t) => {
  const root = repo(t, {
    [FILE]: ORDER.replace('screen:', 'with: [fe/apps/web/src/components/blocks/OrderQr]\nscreen:') + '  - {id: closed, title: Đóng, parts: [câu báo], state: {patch: {Order: [[a, b]]}}}\n',
    'gallery/screens/checkout/order.state.json': '{"path":"/orders/DH1","mock":{"Order":1}}',
    'gallery/pages/checkout/order/screen.yaml': 'schema: 1\nroute: /orders/[code]\n',
    'gallery/pages/checkout/plans/screen.yaml': 'schema: 1\nroute: /plans\n',
    'gallery/screens/checkout/plans.state.json': '{}',
    'gallery/fixtures/plan.json': '{}',
  });
  const has = (file: string): boolean => fs.existsSync(path.join(root, file));
  assert.match(run(root, 'migrate').out, /left +checkout\/plans[\s\S]*nothing written/u);
  assert.ok(has('gallery/pages/checkout/order'));
  assert.equal(run(root, 'migrate', '--execute').code, 0);
  assert.deepEqual(['gallery/pages/checkout/order', 'gallery/screens/checkout/order.state.json', 'gallery/pages/checkout/plans', 'gallery/screens/checkout/plans.state.json', 'gallery/data/checkout/order.json', 'gallery/fixtures/plan.json'].map(has), [false, false, true, true, true, true]);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root, 'gallery/data/checkout/order-closed.json'), 'utf8')), { mock: { Order: 1 }, patch: { Order: [['a', 'b']] } });
  assert.deepEqual(codes(root).filter((code) => code === 'HFS_APP_GALLERY_SHAPE_INVALID'), []);
  assert.match(run(root, 'migrate').out, /0 record\(s\)/u, 'a second run has nothing to do');
});

test('against the base: a lost part is named, a changed block is reminded of its review, and a page record covers its route', (t) => {
  const page = `schema: 2
kind: page
title: Đơn
area: checkout
source: fe/apps/web/src/app/[locale]/orders/[code]/page.tsx
at: /orders/[code]
parts:
  order: {title: Đơn, place: open, why: Người đọc cần nó}
shapes:
  main: {title: Đơn, has: [order], loading: true}
considered: []
review: null
`;
  const root = repo(t, { [FILE]: V2, 'gallery/data/checkout/order.json': '{}', 'gallery/shapes/pages/Order/shape.yaml': page, 'fe/apps/web/src/app/[locale]/orders/[code]/page.tsx': '', 'fe/apps/web/src/app/[locale]/plans/page.tsx': '', ...Object.fromEntries(GALLERY_FILES.map((file) => [`gallery/${file}`, ''])) });
  const git = (...args: string[]): string => {
    const ran = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', '-c', 'commit.gpgsign=false', ...args], { cwd: root, encoding: 'utf8' });
    assert.equal(ran.status, 0, ran.stderr);
    return ran.stdout.trim();
  };
  git('init', '-q'); git('add', '-A'); git('commit', '-q', '-m', 'one');
  const base = git('rev-parse', 'HEAD');
  const due = (): string[] => uiAuditFindings({ repoRoot: root, changed: changedSince(root, base), base }).findings.filter((finding) => finding['code'] === 'UI_REVIEW_DUE').map((finding) => String(finding['message']));
  const lost = (): string[] => regionLostFindings({ repoRoot: root, base, changed: changedSince(root, base) }).map((finding) => String(finding.message));
  assert.deepEqual(due(), [], 'an untouched record');
  fs.writeFileSync(path.join(root, 'fe/apps/web/src/components/blocks/OrderQr/index.tsx'), 'export const OrderQr = 1\n');
  assert.equal(due().length, 1);
  assert.match(due()[0] ?? '', /blocks\/Order changed: not reviewed yet.*starci shape review blocks\/Order/u);
  assert.deepEqual(lost(), []);
  fs.writeFileSync(path.join(root, FILE), V2.replace("  cancel: {title: Nút huỷ, actions: [Huỷ đơn]}\n", '').replace('has: [qr, cancel]', 'has: [qr]'));
  assert.equal(lost().length, 1);
  assert.match(lost()[0] ?? '', /the part "cancel".*"Huỷ đơn"/u);
  fs.writeFileSync(path.join(root, FILE), V2.replace('  cancel: {title: Nút huỷ,', '  stop: {title: Nút dừng, was: [cancel],').replace('has: [qr, cancel]', 'has: [qr, stop]'));
  assert.deepEqual(lost(), []);
  const routes = appGalleryFindings({ repoRoot: root, repo: { kind: 'app' } as never, isRoot: true, all: [] }).filter((finding) => finding.code === 'HFS_APP_GALLERY_ROUTE_MISSING').map((finding) => finding.message);
  assert.equal(routes.length, 1);
  assert.match(routes[0] ?? '', /\/plans/u);
});
