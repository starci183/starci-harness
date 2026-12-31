// proves: HFS_APP_GALLERY_DESIGN_MANIFEST
// `app-gallery-invalid`, the drawings of the design canvas (rules/gallery-design.mts; contexts/app/brand.md): .starcistacks/canvas/design.json records each screen's design status
// (drafted, approved, built, matches). Only the manifest's own shape is judged: no page, record, shot or critique is owed to it.
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { appGalleryFindings } from './gallery.mjs';
import { DESIGN_STATUSES, parseDesign } from './gallery-design.mjs';
import { localOnlyCodes } from '../../check/check-env.mjs';
import { CONTENT_CODES } from '../content-findings.mjs';
import { loadSlotManifest } from '../../slot/slots.mjs';

const BOARD = 'https://claude.ai/artifact/0123abcd';
const APPROVED = '2026-11-17T09:30:00+07:00';
const EXPLAIN = (area: string): string => `---\ntitle: Khách hàng\nroute: /customers\narea: ${area}\n---\nChủ shop tìm lại một khách trong 5 giây.\n\n## Danh sách\nVì sao: tìm theo tên hoặc số điện thoại.\nLuật: contexts/app/brand.md\nGrammar: \`List\`\n`;
const SHOTS = { '1440': 'a'.repeat(64), '390': 'b'.repeat(64) };

const write = (root: string, file: string, body: string | Buffer): void => {
  const target = path.join(root, ...file.split('/'));
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, body);
};
/** An app root with a screen per id and its explain.md, plus the manifest; no gallery is written beside them. */
function app(t: TestContext, screens: string[], design: unknown): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-gallery-design-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const id of screens) write(root, `gallery/pages/${id}/explain.md`, EXPLAIN(id.split('/')[0] as string));
  if (design !== undefined) write(root, '.starcistacks/canvas/design.json', typeof design === 'string' ? design : JSON.stringify(design));
  return root;
}
const design = (findingsOf: ReturnType<typeof run>) => findingsOf.filter((finding) => finding.code.startsWith('HFS_APP_GALLERY_DESIGN_'));
const run = (root: string) => appGalleryFindings({ repoRoot: root, repo: { kind: 'app' } as never, isRoot: true, all: [] }) as { code: string; path: string; message: string; local?: boolean; level?: string }[];
const codes = (list: { code: string }[]): string[] => list.map((finding) => finding.code);

test('the manifest code ships with the check and is never local, and the canvas folder .starcistacks/canvas/ has its tracked slot', () => {
  assert.ok(CONTENT_CODES.includes('HFS_APP_GALLERY_DESIGN_MANIFEST'));
  assert.equal(localOnlyCodes().has('HFS_APP_GALLERY_DESIGN_MANIFEST'), false);
  const slot = loadSlotManifest().slots.find((entry) => entry.id === 'app.starcistacks.canvas');
  assert.equal(slot?.path, '.starcistacks/canvas/');
  assert.ok(slot?.allows?.includes('design.json'));
  assert.equal(slot?.tracked, 'tracked');
  assert.deepEqual([...DESIGN_STATUSES], ['drafted', 'approved', 'built', 'matches']);
});

test('an app without .starcistacks/canvas/design.json has no design finding: the design pass is opt-in per area', (t) => {
  assert.deepEqual(design(run(app(t, ['customers/list'], undefined))), []);
});

test('parseDesign: the shape, the page ids, the statuses, approvedAt from approved on only, an https board and sha256 shots of 1440 and 390', () => {
  assert.deepEqual(parseDesign('{"areas":[],"pages":{}}'), { manifest: { areas: [], pages: {} }, problems: [] });
  assert.deepEqual(parseDesign('nope').problems, ['is not JSON']);
  assert.match(parseDesign('[]').problems[0] ?? '', /not an object/u);
  assert.match(parseDesign('{"areas":"x","pages":{}}').problems.join(';'), /no "areas" list/u);
  assert.match(parseDesign('{"areas":[],"pages":{},"grammar":[]}').problems.join(';'), /unknown key "grammar"/u);
  const one = (page: unknown, id = 'customers/list') => parseDesign(JSON.stringify({ areas: ['customers'], pages: { [id]: page } })).problems.join(';');
  assert.equal(one({ status: 'drafted', board: BOARD }), '');
  assert.equal(one({ status: 'matches', board: BOARD, approvedAt: APPROVED, shots: SHOTS }), '');
  assert.match(one({ status: 'drafted', board: BOARD }, 'Customers/list'), /not "<area>\/<screen>"/u);
  assert.match(one({ status: 'drafted', board: BOARD }, 'orders/list'), /area "orders", which "areas" does not list/u);
  assert.match(one({ status: 'done', board: BOARD }), /status "done"/u);
  assert.match(one({ status: 'approved', board: BOARD }), /without an ISO "approvedAt"/u);
  assert.match(one({ status: 'approved', board: BOARD, approvedAt: 'yesterday' }), /without an ISO "approvedAt"/u);
  assert.match(one({ status: 'approved', board: BOARD, approvedAt: '2026-11-17' }), /a bare date such as 2026-11-17 is refused/u);
  assert.match(one({ status: 'drafted', board: BOARD, approvedAt: APPROVED }), /only an approved page has it/u);
  assert.match(one({ status: 'drafted', board: 'http://x' }), /no "board"/u);
  assert.match(one({ status: 'built', board: BOARD, approvedAt: APPROVED, shots: { '1920': SHOTS['1440'] } }), /width "1920"/u);
  assert.match(one({ status: 'built', board: BOARD, approvedAt: APPROVED, shots: { '1440': 'ABC' } }), /not a lowercase sha256/u);
  assert.match(one({ status: 'built', board: BOARD, approvedAt: APPROVED, note: 1 }), /unknown key "note"/u);
});

test(`an unreadable or misshapen manifest is HFS_APP_GALLERY_DESIGN_MANIFEST, an error even in --env local`, (t) => {
  const broken = design(run(app(t, [], '{ "areas": ')));
  assert.deepEqual(codes(broken), ['HFS_APP_GALLERY_DESIGN_MANIFEST']);
  assert.equal(broken[0]?.path, '.starcistacks/canvas/design.json');
  assert.equal(broken[0]?.local, undefined);
  assert.equal(broken[0]?.level, 'error');
  assert.deepEqual(codes(design(run(app(t, [], { areas: ['customers'], pages: { 'customers/list': { status: 'approved', board: BOARD } } })))), ['HFS_APP_GALLERY_DESIGN_MANIFEST']);
});

test('a well-formed manifest owes nothing: no screen record, shot or critique for a built or matches page', (t) => {
  const root = app(t, [], { areas: ['customers'], pages: {
    'customers/list': { status: 'built', board: BOARD, approvedAt: APPROVED },
    'customers/list-empty': { status: 'matches', board: BOARD, approvedAt: APPROVED, shots: SHOTS, matchedAt: '2026-11-18T16:00:00+07:00' },
    'customers/detail': { status: 'approved', board: BOARD, approvedAt: APPROVED, shots: SHOTS },
  } });
  assert.deepEqual(run(root), []);
});

test('the design canvas folder is a slot of its own: its files are owned, no stacks shape finding, never an environment', async (t) => {
  const { openHfs } = await import('../../slot/slots.mjs');
  const { stacksFindings, RESERVED_STACK_FOLDERS } = await import('../stack/stacks.mjs');
  assert.ok(RESERVED_STACK_FOLDERS.has('canvas'));
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-canvas-slot-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, 'hfs.json'), JSON.stringify({ hfs: 3, kind: 'app', project: 'canvas-slot', sides: { be: { apps: [{ name: 'api', kind: 'api' }] }, fe: { apps: [{ name: 'web', kind: 'next' }] } } }));
  const opened = openHfs({ repoRoot: root });
  const canvas = ['.starcistacks/canvas/design.json', '.starcistacks/canvas/tokens.css', '.starcistacks/canvas/canvas.css', '.starcistacks/canvas/briefs/01-customers-list.md', '.starcistacks/canvas/pages/01-customers-list.html', '.starcistacks/canvas/web-design.html'];
  for (const file of canvas) assert.equal(opened.classifyPath(file).status, 'owned', `${file}`);
  assert.deepEqual(stacksFindings({ repoRoot: root, files: canvas, resolver: opened }), []);
});

test(`only a matches page may carry matchedAt, as an ISO timestamp`, () => {
  const one = (page: unknown) => parseDesign(JSON.stringify({ areas: ['customers'], pages: { 'customers/list': page } })).problems.join(';');
  assert.equal(one({ status: 'matches', board: BOARD, approvedAt: APPROVED, shots: SHOTS, matchedAt: '2026-11-18T16:00:00+07:00' }), '');
  assert.match(one({ status: 'built', board: BOARD, approvedAt: APPROVED, shots: SHOTS, matchedAt: '2026-11-18T16:00:00+07:00' }), /only a matches page has it/u);
  assert.match(one({ status: 'matches', board: BOARD, approvedAt: APPROVED, shots: SHOTS, matchedAt: '2026-11-18' }), /only a matches page has it/u);
});
