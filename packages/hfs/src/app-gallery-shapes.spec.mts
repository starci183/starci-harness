// proves: UI_REVIEW_DUE
// `app-gallery-missing`, the gallery by shape (rules/gallery-shapes.mts, contexts/media/shape/gate.yaml): what the shape.yaml beside a component and its shape.json must be, that every block is
// in a record, and what a changed record is judged for against its base.
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { uiAuditFindings } from '../cache/uiaudit-family.mjs';
import { appGalleryFindings, SITE_FILES } from '../runtime/scripts/hfs/rules/gallery.mjs';
import { changedSince, regionLostFindings } from '../runtime/scripts/hfs/rules/gallery-coupling.mjs';
import { galleryParams } from '../runtime/scripts/hfs/gallery.mjs';
import { kindOfFolder, shapeFindings, shapeRecords } from '../runtime/scripts/hfs/rules/gallery-shapes.mjs';
import { dataProblems, recordTextProblems, type ShapeKind } from '../runtime/scripts/hfs/shape-yaml.mjs';

const ANY = { exists: () => true, shared: () => ({ value: {} }) };
const PART = 'component: Section, pick: "list-table.choose.role:list"';
/** A record with the parts qr, cancel and closed, holding `shapes`. */
const record = (shapes: string, more = ''): string => `title: Đơn
area: checkout
at: /orders/[code]
purpose: Trả đơn.
${more}parts:
  qr: {title: Mã QR, ${PART}}
  cancel: {title: Nút huỷ, actions: [Huỷ đơn], ${PART}}
  closed: {title: Câu báo, ${PART}}
shapes:
${shapes}considered: []
review: null
`;
const WAITING = '  waiting: {title: Chờ, has: [qr, cancel], loading: true}\n';
const CLOSED = '  closed: {title: Đóng, has: [closed], covers: [hết hạn, đã huỷ], widths: [390]}\n';
const WHOLE = `${WAITING}${CLOSED}`;
const said = (text: string, kind: ShapeKind = 'block', world = ANY): string => recordTextProblems(text, kind, world).join('; ');
const problems = (shapes: string): string => said(record(shapes));
const VIEW = `views:
  cancel:
    kind: overlay
    title: Huỷ đơn
    purpose: Hỏi lại.
    parts: {sure: {title: Chắc chưa, ${PART}}}
    shapes: {ask: {title: Hỏi, has: [sure]}}
`;

test('a well-formed record has no problem, with or without views', () => {
  assert.equal(problems(WHOLE), '');
  assert.equal(said(record(WHOLE, VIEW)), '');
});

test('a key the place says, or one the form does not have, is named with its line', () => {
  for (const key of ['schema: 2', 'source: a', 'app: web', 'data: x', 'owner: x']) assert.match(said(record(WHOLE, `${key}\n`)), new RegExp(`has an unknown key \`${key.split(':')[0] ?? ''}\``, 'u'), key);
  assert.match(problems(WHOLE.replace('has: [closed]', 'part: [closed]')), /line \d+: shapes\.closed has an unknown key `part`/u);
  assert.match(problems(WHOLE.replace('has: [closed]', 'part: [closed]')), /shapes\.closed needs has/u);
  assert.match(said(record(WHOLE).replace('area: checkout', 'area: Check Out')), /line 2: area is not kebab case/u);
  assert.match(said(record(WHOLE).replace('at: /orders/[code]', 'at: orders')), /line 3: at is not an address/u);
  assert.match(said(record(WHOLE).replace('title: Đơn', 'title: ""')), /line 1: title is empty/u);
  assert.match(said(record(WHOLE, VIEW).replace('    purpose: Hỏi lại.\n', '')), /views\.cancel needs purpose/u);
  assert.match(said(record(WHOLE).replace('review: null\n', '')), /needs review/u);
  assert.match(said('- a'), /is not a map/u);
});

test('two shapes of the same parts are one shape, in any order', () => {
  assert.match(problems(`${WHOLE}  paying: {title: Đang trả, has: [cancel, qr]}\n`), /shapes\.paying has the same parts as waiting: they are one shape/u);
});

test('loading and a failed read are no shapes', () => {
  for (const id of ['loading', 'order-loading', 'error', 'read-failed', 'not-found']) assert.match(problems(`${WHOLE}  ${id}: {title: X, has: [qr]}\n`), /are no shapes/u, id);
  assert.equal(problems(`${WHOLE}  failed-runs: {title: X, has: [qr]}\n`), '', 'a list of failed runs is a shape of its own');
});

test('a block or a page says whether it loads; a layout and an overlay need not', () => {
  const mute = WHOLE.replace(', loading: true', '');
  assert.match(problems(mute), /says nowhere whether it loads/u);
  assert.equal(said(record(mute), 'layout'), '');
});

test('the kind comes from the folder and is written only for another', () => {
  assert.match(said(record(WHOLE, 'kind: block\n')), /kind is block, which its folder says/u);
  assert.match(said(record(WHOLE, VIEW.replace('kind: overlay', 'kind: block'))), /views\.cancel\.kind is block, which its folder says/u);
  assert.match(said(record(WHOLE, 'kind: page\n')), /parts\.qr has no place/u, 'a written kind is judged as that kind');
  const names = (...files: string[]): Set<string> => new Set(files);
  for (const [folder, files, kind] of [
    ['fe/apps/web/src/components/blocks/A', names(), 'block'], ['fe/packages/app-ui/src/composites/A', names(), 'block'],
    ['fe/apps/web/src/features/pages/A', names(), 'page'], ['fe/apps/web/src/features/layouts/A', names(), 'layout'], ['fe/apps/web/src/features/overlays/A', names(), 'overlay'],
    ['fe/apps/web/src/app/[locale]/a', names('page.tsx', 'layout.tsx'), 'page'], ['fe/apps/web/src/app/[locale]/a', names('layout.tsx'), 'layout'], ['fe/apps/web/src/app/[locale]/a', names(), 'page'],
  ] as const) assert.equal(kindOfFolder(folder, folder.includes('/app/') ? files : names()), kind, folder);
});

const DOC = { shapes: { waiting: {}, closed: {} }, views: { cancel: { shapes: { ask: {} } } } };
const SHARED: Record<string, unknown> = { orders: { data: {} }, renamed: [['data.agent.name', 'Lan']], steps: [{ click: 'button' }], bad: [{ hover: 'x' }] };
const WORLD = { exists: (rel: string) => rel === 'fe/gallery/shared/film.webm', shared: (name: string) => (name in SHARED ? { value: SHARED[name] } : null) };
const data = (value: unknown): string => dataProblems(JSON.stringify(value), DOC, WORLD).join('; ');
const entry = (more: Record<string, unknown>): string => data({ waiting: more, closed: {}, 'cancel/ask': {} });

test('the data has an entry for every shape and no other, and its shared files exist', () => {
  const whole = { shared: { now: '2026-12-30T03:00:00Z' }, waiting: {}, closed: { mock: { Orders: { $shared: 'orders' } } }, 'cancel/ask': {} };
  assert.equal(data(whole), '');
  assert.equal(data({ waiting: {}, closed: {}, 'cancel/ask': {} }), '', '`shared` is optional');
  assert.match(data({ waiting: {}, closed: {} }), /has no entry for the shapes cancel\/ask/u);
  assert.match(data({ ...whole, gone: {} }), /has gone, which is no shape of the record/u);
  assert.match(data({ ...whole, waiting: 3 }), /waiting is not a map/u);
  assert.match(entry({ mock: { Orders: { $shared: 'nope' } } }), /takes \$shared "nope", which the gallery does not have/u);
  assert.match(dataProblems('{', DOC, ANY).join(), /is not JSON/u);
});

test('an entry takes every key of the form, with a shared file where a value may stand', () => {
  assert.equal(entry({
    path: '/a', params: { id: '1' }, mock: { A: 'empty', B: 'hang', C: { $shared: 'orders' } }, guest: true, member: 'owner-2', now: '2026-12-30T03:00:00+07:00', waitFor: null, keep: ['MyWorkspaces'],
    rest: [{ match: '/v\\.mp4$', file: 'fe/gallery/shared/film.webm', contentType: 'video/webm' }, { match: '/x', status: 404, json: {} }],
    patch: { Agent: [['data.agent.name', 'Lan']], Other: { $shared: 'renamed' } },
    actions: [{ click: 'a', optional: true, settle: 500 }, { eval: '1' }, { press: 'Escape', timeout: 10 }, { type: '', into: 'input' }],
  }), '');
  assert.equal(entry({ actions: { $shared: 'steps' } }), '');
  assert.equal(entry({ mock: { '/auth/me': { $status: 401 }, 'POST /launch/domains': {}, '/admin/licenses/[^/]+/instances': [] }, patch: { '/launch/vps': [['0.name', 'a']] } }), '');
});

test('a mistyped key, a wrong type and an unknown action are told with the shape and the key', () => {
  assert.match(entry({ mocks: {} }), /waiting has an unknown key `mocks`/u);
  assert.match(entry({ param: { id: '1' } }), /waiting has an unknown key `param`/u);
  assert.match(data({ shared: { mocks: {} }, waiting: {}, closed: {}, 'cancel/ask': {} }), /shared has an unknown key `mocks`/u);
  assert.match(entry({ guest: 'yes' }), /waiting\.guest is not true or false/u);
  assert.match(entry({ params: { id: 1 } }), /waiting\.params\.id is not a text/u);
  assert.match(entry({ mock: [] }), /waiting\.mock is not a map/u);
  assert.match(entry({ waitFor: 3 }), /waiting\.waitFor is/u);
  assert.match(entry({ now: 'today' }), /waiting\.now is not an ISO timestamp/u);
  assert.match(entry({ patch: { Agent: [[1, 2]] } }), /waiting\.patch\.Agent\[0\]\[0\] is not a text/u);
  assert.match(entry({ patch: { Agent: [['a']] } }), /waiting\.patch\.Agent\[0\] is empty/u);
  assert.match(entry({ rest: [{ status: 200 }] }), /waiting\.rest\[0\] needs match/u);
  assert.match(entry({ rest: [{ match: '/a', file: 'fe/gallery/shared/gone.webm' }] }), /rest\[0\]\.file names .*gone\.webm, which does not exist/u);
  assert.match(entry({ actions: [{ hover: 'a' }] }), /waiting\.actions\[0\] has an unknown key `hover`/u);
  assert.match(entry({ actions: [{ hover: 'a' }] }), /waiting\.actions\[0\] does nothing/u);
  assert.match(entry({ actions: [{ type: 'x' }] }), /actions\[0\] does nothing/u);
  assert.match(entry({ actions: { $shared: 'bad' } }), /actions\[0\] has an unknown key `hover`/u);
  assert.match(entry({ mock: { 'my orders': {} } }), /waiting\.mock\.my orders is neither the name of an operation nor/u);
  assert.match(entry({ patch: { 'TRACE /a': [] } }), /waiting\.patch\.TRACE \/a is neither/u);
  assert.match(entry({ mock: { '/a/(': {} } }), /waiting\.mock\.\/a\/\( has a path that is no regular expression/u);
});

const ORDER = 'fe/apps/web/src/components/blocks/Order';
const QR = 'fe/apps/web/src/components/blocks/OrderQr';
/** A repository with two blocks and what `files` adds. */
function repo(t: TestContext, files: Record<string, string>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-shapes-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const all: Record<string, string> = { [`${ORDER}/index.tsx`]: '', [`${QR}/index.tsx`]: '', ...files };
  for (const [file, body] of Object.entries(all)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), body);
  }
  return root;
}
const findings = (root: string): string[] => shapeFindings(root, galleryParams()).map((finding) => `${finding.code} ${String(finding.path)}`);
const WITH = record(WHOLE, `with: [${QR}]\n`);

test('every block is in a record, by standing beside it or under `with`; the root gallery/ is not read', (t) => {
  assert.deepEqual(findings(repo(t, {})), ['HFS_APP_GALLERY_SHAPE_MISSING fe/apps/web/src/components/blocks']);
  const root = repo(t, { [`${ORDER}/shape.yaml`]: record(WHOLE), 'gallery/shapes/blocks/OrderQr/shape.yaml': record(WHOLE) });
  const [missing, ...rest] = shapeFindings(root, galleryParams());
  assert.match(missing?.message ?? '', /has 1 in no record: "OrderQr"/u);
  assert.deepEqual(rest, []);
  assert.deepEqual(findings(repo(t, { [`${ORDER}/shape.yaml`]: WITH })), [], 'a part goes under `with`');
});

test('a bad record, bad data and data with no record are each a finding on their file', (t) => {
  assert.deepEqual(findings(repo(t, { [`${ORDER}/shape.yaml`]: WITH.replace('area: checkout\n', ''), [`${ORDER}/shape.json`]: '{"waiting": {}}' })), [
    `HFS_APP_GALLERY_SHAPE_INVALID ${ORDER}/shape.yaml`, `HFS_APP_GALLERY_SHAPE_INVALID ${ORDER}/shape.json`,
  ]);
  assert.deepEqual(findings(repo(t, { [`${ORDER}/shape.yaml`]: WITH, [`${QR}/shape.json`]: '{}' })), [`HFS_APP_GALLERY_SHAPE_INVALID ${QR}/shape.yaml`]);
});

test('a shared file nothing names is a finding', (t) => {
  const site = galleryParams().site;
  const root = repo(t, {
    [`${ORDER}/shape.yaml`]: WITH, [`${ORDER}/shape.json`]: JSON.stringify({ waiting: { mock: { A: { $shared: 'orders' } }, rest: [{ match: '/v', file: `${site}/shared/film.webm` }] }, closed: {} }),
    [`${site}/shared/orders.json`]: '{"data": {"$shared": "deep/one"}}', [`${site}/shared/deep/one.json`]: '{}', [`${site}/shared/film.webm`]: 'x',
    [`${site}/shared/unused.json`]: '{"$shared": "unused"}', [`${site}/shared/old.mp4`]: 'x',
  });
  assert.deepEqual(findings(root), [`HFS_APP_GALLERY_SHAPE_INVALID ${site}/shared/old.mp4`, `HFS_APP_GALLERY_SHAPE_INVALID ${site}/shared/unused.json`]);
});

test('the default answers are judged by the names of `mock`, may take shared files, and need no sample to name them', (t) => {
  const site = galleryParams().site;
  const files = (answers: string) => ({ [`${ORDER}/shape.yaml`]: WITH, [`${ORDER}/shape.json`]: JSON.stringify({ waiting: {}, closed: {} }), [`${site}/shared/answers.json`]: answers, [`${site}/shared/me.json`]: '{}' });
  assert.deepEqual(findings(repo(t, files('{"Me": {"$shared": "me"}, "/auth/me": 1, "POST /a/[^/]+": null}'))), []);
  const broken = repo(t, files('{"my orders": {}, "/a/(": {}, "Me": {"$shared": "me"}, "Other": {"$shared": "gone"}}'));
  assert.deepEqual(findings(broken), [`HFS_APP_GALLERY_SHAPE_INVALID ${site}/shared/answers.json`]);
  const told = shapeFindings(broken, galleryParams()).map((finding) => finding.message).join();
  assert.match(told, /my orders is neither the name of an operation nor/u);
  assert.match(told, /mock\.\/a\/\( has a path that is no regular expression/u);
  assert.match(told, /takes \$shared "gone"/u);
});

test('a record stands in a page folder, a route folder or a package, and names what it is', (t) => {
  const route = 'fe/apps/web/src/app/[locale]/about';
  const root = repo(t, {
    [`${ORDER}/shape.yaml`]: WITH, [`${route}/shape.yaml`]: record(WHOLE).replaceAll(PART, `place: open, why: Người đọc cần nó, ${PART}`), [`${route}/page.tsx`]: 'const Page = () => <Heading title="About" />\nexport default Page\n',
    'fe/packages/app-ui/src/composites/Row/shape.yaml': record(WHOLE),
  });
  assert.deepEqual(shapeFindings(root, galleryParams()).map((finding) => finding.message), []);
  assert.deepEqual(shapeRecords(root, galleryParams()).map(({ id, kind, app }) => [id, kind, app]), [
    ['apps/web/src/app/[locale]/about', 'page', 'web'], ['apps/web/src/components/blocks/Order', 'block', 'web'], ['packages/app-ui/src/composites/Row', 'block', null],
  ]);
});

test('against the base: a lost part is named, a changed block is reminded of its one look, and a page record covers its route', (t) => {
  const route = 'fe/apps/web/src/app/[locale]/orders/[code]';
  const page = `title: Đơn
area: checkout
at: /orders/[code]
purpose: Xem đơn.
parts:
  order: {title: Đơn, place: open, why: Người đọc cần nó, ${PART}}
shapes:
  main: {title: Đơn, has: [order], loading: true}
review: null
`;
  const looked = (seen: string): string => WITH.replace('review: null', `review: {by: claude-sonnet-5-6, at: "2026-12-30T03:00:00.000Z", seen: ${seen}, findings: []}`);
  const root = repo(t, {
    [`${ORDER}/shape.yaml`]: WITH, [`${route}/shape.yaml`]: page, [`${route}/page.tsx`]: '', 'fe/apps/web/src/app/[locale]/plans/page.tsx': '',
    ...Object.fromEntries(SITE_FILES.map((file) => [`${galleryParams().site}/${file}`, ''])),
  });
  const git = (...args: string[]): string => {
    const ran = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', '-c', 'commit.gpgsign=false', ...args], { cwd: root, encoding: 'utf8' });
    assert.equal(ran.status, 0, ran.stderr);
    return ran.stdout.trim();
  };
  git('init', '-q'); git('add', '-A'); git('commit', '-q', '-m', 'one');
  const base = git('rev-parse', 'HEAD');
  const due = (): string[] => uiAuditFindings({ repoRoot: root, changed: changedSince(root, base), base }).findings.filter((finding) => finding['code'] === 'UI_REVIEW_DUE').map((finding) => String(finding['message']));
  const lost = (): string[] => regionLostFindings({ repoRoot: root, base, changed: changedSince(root, base) }).map((finding) => String(finding.message));
  const file = path.join(root, ORDER, 'shape.yaml');
  assert.deepEqual(due(), [], 'an untouched record');
  fs.writeFileSync(path.join(root, QR, 'index.tsx'), 'export const OrderQr = 1\n');
  assert.equal(due().length, 1);
  assert.match(due()[0] ?? '', /apps\/web\/src\/components\/blocks\/Order changed: nobody has looked yet.*starci test ui-review apps/u);
  fs.writeFileSync(file, looked('[waiting, closed]'));
  assert.deepEqual(due(), [], 'looked at once: a later change opens nothing');
  fs.writeFileSync(file, looked('[waiting]'));
  assert.match(due()[0] ?? '', /never looked at closed/u);
  assert.deepEqual(lost(), []);
  const gone = WITH.replace(/ {2}cancel: .*\n/u, '').replace('has: [qr, cancel]', 'has: [qr]');
  fs.writeFileSync(file, gone);
  assert.equal(lost().length, 1);
  assert.match(lost()[0] ?? '', /the part "cancel".*"Huỷ đơn"/u);
  fs.writeFileSync(file, gone.replace('  qr: {title: Mã QR,', '  qr: {title: Mã QR, was: [cancel],'));
  assert.deepEqual(lost(), []);
  fs.writeFileSync(file, gone.replace('parts:\n', `${VIEW.replaceAll('sure', 'cancel')}parts:\n`));
  assert.deepEqual(lost(), [], 'a part that moved into a view is still there');
  const routes = appGalleryFindings({ repoRoot: root, repo: { kind: 'app' } as never, isRoot: true, all: [] }).filter((finding) => finding.code === 'HFS_APP_GALLERY_ROUTE_MISSING').map((finding) => finding.message);
  assert.equal(routes.length, 1);
  assert.match(routes[0] ?? '', /\/plans/u);
});

test('one page record covers every route it is seen at: its own, one of a view, one of a single shape; a view that is no page covers none', (t) => {
  const page = 'fe/apps/web/src/features/pages/Vendor';
  const route = (name: string): string => `fe/apps/web/src/app/[locale]/${name}/page.tsx`;
  const record = `title: Vendor
area: shop
at: /zalo
parts: {}
shapes:
  main: {title: Zalo, has: [], loading: true}
  trip: {title: Trip, has: [], at: /trip}
views:
  meta: {title: Meta, at: /meta, parts: {}, shapes: {main: {title: Meta, has: []}, sapo: {title: Sapo, has: [], at: /sapo}}}
  note: {kind: overlay, title: Note, at: /plans, parts: {}, shapes: {main: {title: Note, has: []}}}
review: null
`;
  const root = repo(t, { [`${page}/shape.yaml`]: record, [`${page}/index.tsx`]: '', ...Object.fromEntries(['zalo', 'trip', 'meta', 'sapo', 'plans'].map((name) => [route(name), ''])), ...Object.fromEntries(SITE_FILES.map((file) => [`${galleryParams().site}/${file}`, ''])) });
  const missing = appGalleryFindings({ repoRoot: root, repo: { kind: 'app' } as never, isRoot: true, all: [] }).filter((finding) => finding.code === 'HFS_APP_GALLERY_ROUTE_MISSING').map((finding) => finding.path);
  assert.deepEqual(missing, [route('plans')]);
});
