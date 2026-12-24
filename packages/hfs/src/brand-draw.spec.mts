// `starci app brand draw` (emit/brand-draw.mts, emit/codex.mts; contexts/project/brand.md PROJECT-BRAND-6): the prompt joined from the brand and a shot, and a drawing through a stand-in Codex that is a real
// child process laid out as npm installs it on Windows. No spec reaches the real Codex, a key or the network.
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { brandMain } from '../emit/brand-draw.mjs';
import { frameOf, webpUnder, withMargin } from '../emit/picture-frame.mjs';
import { codexCommand } from '../emit/codex.mjs';
import { parseYaml } from '../runtime/engine/yaml.mjs';
import { lostColours, readShot } from '../runtime/scripts/hfs/brand-prompt.mjs';
import { brandFindings } from '../runtime/scripts/hfs/rules/brand.mjs';

const BRAND = `basePrompt:
  version: 3
  medium: comic cartoon
  colour: "cream #FFF6E9, ink"
  characters: { fox: small and quick, bear: big and slow }
  references:
    - { file: references/two.png, use: the faces, keep: strict }
    - { file: references/pose.png, use: the movement, keep: loose }
  negative: [text, logo]
ratio: "1:1"
`;
const SHOT = `subject: A fox asleep on a book
pose: { fox: curled up }
light: a lamp
negative: [a clock]
place: { key: illustrations/study/fox-asleep, at: the empty library }
`;
const PROMPT = `MEDIUM: comic cartoon
COLOUR: cream #FFF6E9, ink
CHARACTERS, each drawn only when the subject names it:
  fox: small and quick
  bear: big and slow
REFERENCES:
  image 1 (strict): the faces
  image 2 (loose): the movement
NEVER DRAW: text, logo

SUBJECT: A fox asleep on a book
POSE:
  fox: curled up
LIGHT OF THIS PICTURE: a lamp
NEVER DRAW IN THIS PICTURE: a clock
RATIO: 1:1`;
const RED = { r: 200, g: 20, b: 20, alpha: 1 };
/** A 200 by 200 picture on `ground` with one red box. */
const pictureOf = (box: { left: number; top: number; width: number; height: number }, ground = { r: 0, g: 0, b: 0, alpha: 0 }): Promise<Buffer> =>
  sharp({ create: { width: 200, height: 200, channels: 4, background: ground } }).composite([{ input: { create: { width: box.width, height: box.height, channels: 4, background: RED } }, left: box.left, top: box.top }]).png().toBuffer();
const PNG = await pictureOf({ left: 50, top: 60, width: 100, height: 80 });
const KEY = 'statics/illustrations/study/fox-asleep';

function folder(t: TestContext, files: Record<string, string | Buffer> = {}): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-draw-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [file, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), body);
  }
  return root;
}
const app = (t: TestContext, files: Record<string, string | Buffer> = {}): string => folder(t, {
  '.starcistacks/brand/illustration.yaml': BRAND, '.starcistacks/brand/shots/fox.yaml': SHOT, '.starcistacks/brand/references/two.png': 'two', '.starcistacks/brand/references/pose.png': 'pose', ...files,
});

/** What the stand-in Codex does once it has read its prompt; `seen.json` in its home holds what it was given. */
const DRAWS = `const at = path.join(home, 'generated_images', id); fs.mkdirSync(at, { recursive: true }); fs.writeFileSync(path.join(at, 'ig_1.png'), Buffer.from('${PNG.toString('hex')}', 'hex')); console.log('drawn');`;
function codex(t: TestContext, act: string = DRAWS): { host: { env: NodeJS.ProcessEnv; platform: NodeJS.Platform; timeoutMs: number }; seen: () => { args: string[]; input: string; images: string[]; around: string[]; keys: string[] } } {
  const home = folder(t);
  const bin = folder(t, {
    'codex.cmd': '',
    'node_modules/@openai/codex/package.json': '{"type":"commonjs"}',
    'node_modules/@openai/codex/bin/codex.js': `const fs = require('node:fs'), path = require('node:path'); const home = process.env.CODEX_HOME, id = '01a2a38d-f2e4-76c2-8dff-97ec8d4e1ff4';
      const args = process.argv.slice(2), images = args.flatMap((arg, at) => args[at - 1] === '-i' ? [fs.readFileSync(arg, 'utf8')] : []);
      fs.writeFileSync(path.join(home, 'seen.json'), JSON.stringify({ args, input: fs.readFileSync(0, 'utf8'), images, around: fs.readdirSync('.'), keys: Object.keys(process.env).filter((key) => /API_KEY/.test(key)) }));
      console.error('session id: ' + id); ${act}`,
  });
  return { host: { env: { SystemRoot: process.env['SystemRoot'], Path: bin, CODEX_HOME: home, OPENAI_API_KEY: 'x', CODEX_API_KEY: 'x' }, platform: 'win32', timeoutMs: 60_000 }, seen: () => JSON.parse(fs.readFileSync(path.join(home, 'seen.json'), 'utf8')) };
}
async function draw(cwd: string, args: string[], host: Parameters<typeof brandMain>[2]): Promise<{ code: number; out: string; err: string }> {
  let [out, err] = ['', ''];
  const code = await brandMain(['draw', ...args], { cwd, stdout: (text) => { out += text; }, stderr: (text) => { err += text; } }, host);
  return { code, out, err };
}
const NOWHERE = { env: { PATH: '' }, platform: 'win32' as const };

test('without --execute the prompt is printed, the brand first and the shot after it, and nothing is written or started', async (t) => {
  const root = app(t);
  assert.deepEqual(await draw(root, ['fox'], NOWHERE).then(({ code, out }) => ({ code, out })), { code: 0, out: `${PROMPT}\n` });
  assert.ok(!fs.existsSync(path.join(root, 'statics')));
  const json = JSON.parse((await draw(root, ['fox', '--json'], NOWHERE)).out) as Record<string, unknown>;
  assert.equal(json['executed'], false);
  assert.deepEqual(json['checklist'], ['text', 'logo', 'a clock']);
});

test('a plain text base and a shot of one subject give the text, a blank line and the subject', async (t) => {
  const root = app(t, { '.starcistacks/brand/illustration.yaml': 'basePrompt:\n  version: 1\n  text: A calm drawing.\nratio: "1:1"\n', '.starcistacks/brand/shots/fox.yaml': 'subject: a card\n' });
  assert.equal((await draw(root, ['fox'], NOWHERE)).out, 'A calm drawing.\n\na card\n');
});

test('a shot draws from the media base it names', async (t) => {
  const root = app(t, { '.starcistacks/brand/media.yaml': 'bases:\n  social-image:\n    version: 2\n    medium: a photo\n', '.starcistacks/brand/shots/fox.yaml': 'subject: a counter\nbase: social-image\nratio: "4:5"\n' });
  assert.equal((await draw(root, ['fox'], NOWHERE)).out, 'MEDIUM: a photo\n\nSUBJECT: a counter\nRATIO: 4:5\n');
});

test('--execute hands Codex the prompt and the references, and writes the picture beside a prompt file the check finds green', async (t) => {
  const root = app(t);
  const { host, seen } = codex(t);
  const { code, out } = await draw(root, ['fox', '--execute'], host);
  assert.equal(code, 0);
  assert.match(out, new RegExp(`^${KEY}\\.webp\n${KEY}\\.png\n[^]*\\[ \\] text\n  \\[ \\] logo\n  \\[ \\] a clock\n$`, 'u'));
  assert.deepEqual(fs.readFileSync(path.join(root, `${KEY}.png`)), PNG);
  const given = seen();
  assert.deepEqual(given.args.filter((_arg, at) => given.args[at - 1] !== '-i'), ['exec', '--skip-git-repo-check', '-s', 'read-only', '-c', 'model_reasoning_effort=low', '-i', '-i', '-']);
  assert.ok(given.input.endsWith(`\n\n${PROMPT}`));
  assert.deepEqual(given.images, ['two', 'pose']);
  assert.deepEqual(given.around, []);
  assert.deepEqual(given.keys, []);
  const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');
  assert.deepEqual(parseYaml(fs.readFileSync(path.join(root, `${KEY}.prompt.yaml`), 'utf8')), {
    basePrompt: { name: 'illustration', version: 3 }, shot: 'shots/fox.yaml', references: [{ file: 'references/two.png', sha256: sha256('two') }, { file: 'references/pose.png', sha256: sha256('pose') }],
    subject: 'A fox asleep on a book', prompt: PROMPT, model: 'codex image_gen', ratio: '1:1', aiGenerated: true, approvedBy: null,
  });
  assert.deepEqual(brandFindings({ repoRoot: root, repo: { kind: 'app' }, isRoot: true }), []);
});

test('an approved or unrecorded picture is never drawn over; a draft is, with --redraw', async (t) => {
  const { host } = codex(t);
  const record = (by: string): string => `aiGenerated: true\napprovedBy: ${by}\n`;
  for (const files of [{ [`${KEY}.webp`]: 'old', [`${KEY}.prompt.yaml`]: record('owner') }, { [`${KEY}.webp`]: 'old' }]) {
    const root = app(t, files);
    const { code, err } = await draw(root, ['fox', '--execute', '--redraw'], host);
    assert.equal(code, 1);
    assert.match(err, /takes a new key/u);
    assert.equal(fs.readFileSync(path.join(root, `${KEY}.webp`), 'utf8'), 'old');
  }
  const root = app(t, { [`${KEY}.webp`]: 'old', [`${KEY}.prompt.yaml`]: record('null') });
  assert.equal((await draw(root, ['fox', '--execute'], host)).code, 1);
  assert.equal((await draw(root, ['fox', '--execute', '--redraw'], host)).code, 0);
  assert.deepEqual(fs.readdirSync(path.dirname(path.join(root, KEY))).sort(), ['fox-asleep.png', 'fox-asleep.prompt.yaml', 'fox-asleep.webp']);
});

test('no Codex, no picture, a red exit or an endless run: exit 1 in plain words, and nothing is written', async (t) => {
  const root = app(t);
  const cases: [Parameters<typeof brandMain>[2], RegExp][] = [
    [NOWHERE, /not on PATH.*npm install -g @openai\/codex.*codex login/u],
    [codex(t, "console.log('no image tool here');").host, /without a picture.*no image tool here/u],
    [codex(t, "console.error('not signed in'); process.exitCode = 1;").host, /exit 1.*not signed in/u],
    // The deadline ends the tree the way the host does it, so this case runs under the platform it is on.
    ...(process.platform === 'win32' ? [[{ ...codex(t, 'setInterval(() => {}, 1000);').host, timeoutMs: 3000 }, /drew nothing in 3 seconds/u] as [Parameters<typeof brandMain>[2], RegExp]] : []),
  ];
  for (const [host, words] of cases) {
    const { code, err } = await draw(root, ['fox', '--execute'], host);
    assert.equal(code, 1);
    assert.match(err, words);
    assert.ok(!fs.existsSync(path.join(root, 'statics')));
  }
});

test('a sheet that would lose something on the way is refused before anything is drawn', async (t) => {
  const { host } = codex(t);
  const cases: [Record<string, string>, RegExp][] = [
    [{ '.starcistacks/brand/illustration.yaml': 'basePrompt:\n  version: 1\n  medium: x\n  colour: cream #FFF6E9, ink\n' }, /#FFF6E9.*in quotes/u],
    [{ '.starcistacks/brand/illustration.yaml': 'basePrompt:\n  version: 1\n  text: x\n  negative: [text]\n' }, /`negative`.*would not reach the picture/u],
    [{ '.starcistacks/brand/illustration.yaml': 'basePrompt:\n  version: 1\n  medium: x\n  color: red\n' }, /`color`/u],
    [{ '.starcistacks/brand/illustration.yaml': 'basePrompt:\n  version: 1\n  medium: TODO(brand)\n' }, /TODO\(/u],
    [{ '.starcistacks/brand/illustration.yaml': 'basePrompt:\n  version: 1\n  medium: x\n  references: [{ file: references/gone.png, use: x }]\n' }, /gone\.png, which is not there/u],
    [{ '.starcistacks/brand/shots/fox.yaml': 'story: x\n' }, /no `subject`/u],
    [{ '.starcistacks/brand/shots/fox.yaml': 'subject: x\nbase: poster\n' }, /media\.yaml/u],
  ];
  for (const [files, words] of cases) {
    const { code, err } = await draw(app(t, files), ['fox', '--execute'], host);
    assert.equal(code, 1, err);
    assert.match(err, words);
  }
  assert.equal((await draw(app(t), ['fox', '--force'], host)).code, 2);
  assert.equal((await draw(app(t), ['../illustration'], host)).code, 2);
});

/** The empty pixels on each side of a picture's subject. */
async function gaps(file: string): Promise<{ left: number; top: number; right: number; bottom: number; width: number; height: number }> {
  const bytes = fs.readFileSync(file); // by its bytes: given a path, sharp keeps the file open on Windows
  const { width = 0, height = 0 } = await sharp(bytes).metadata();
  const { info } = await sharp(bytes).trim().toBuffer({ resolveWithObject: true });
  const [left, top] = [-(info.trimOffsetLeft ?? 0), -(info.trimOffsetTop ?? 0)];
  return { left, top, right: width - left - info.width, bottom: height - top - info.height, width, height };
}

test('the margin of the brand is measured in the picture: a subject at the edge is set again, one with room stays byte for byte, and no prompt says it', async (t) => {
  const brand = { '.starcistacks/brand/illustration.yaml': BRAND.replace('  version: 3\n', '  version: 3\n  margin: 10\n') };
  const at = async (picture: Buffer, files: Record<string, string> = {}): Promise<{ root: string; err: string }> => {
    const root = app(t, { ...brand, ...files });
    const { host, seen } = codex(t, DRAWS.replace(PNG.toString('hex'), picture.toString('hex')));
    const { code, err } = await draw(root, ['fox', '--execute'], host);
    assert.equal(code, 0, err);
    assert.ok(!seen().input.toLowerCase().includes('margin'));
    return { root, err };
  };
  for (const ground of [{ r: 0, g: 0, b: 0, alpha: 0 }, { r: 250, g: 248, b: 240, alpha: 1 }]) {
    const { root, err } = await at(await pictureOf({ left: 2, top: 0, width: 190, height: 120 }, ground));
    const found = await gaps(path.join(root, `${KEY}.png`));
    assert.deepEqual([found.width, found.height], [200, 200]);
    for (const side of [found.left, found.top, found.right, found.bottom]) assert.ok(side >= 19, JSON.stringify(found));
    assert.ok(Math.abs(found.left - found.right) <= 2 && Math.abs(found.top - found.bottom) <= 2, JSON.stringify(found));
    assert.match(err, /margin of 10 % was set/u);
  }
  const roomy = await pictureOf({ left: 20, top: 100, width: 60, height: 60 });
  assert.deepEqual(fs.readFileSync(path.join((await at(roomy)).root, `${KEY}.png`)), roomy, 'an empty side kept for words survives');
  const scene = await sharp({ create: { width: 200, height: 200, channels: 3, background: RED } }).composite([{ input: { create: { width: 100, height: 200, channels: 3, background: { r: 0, g: 0, b: 200 } } }, left: 0, top: 0 }]).png().toBuffer();
  const full = await at(scene);
  assert.deepEqual(fs.readFileSync(path.join(full.root, `${KEY}.png`)), scene);
  assert.match(full.err, /was NOT set/u);
  const edge = await pictureOf({ left: 0, top: 0, width: 199, height: 40 }, { r: 250, g: 248, b: 240, alpha: 1 });
  assert.deepEqual(fs.readFileSync(path.join((await at(edge, { '.starcistacks/brand/shots/fox.yaml': `${SHOT}margin: 0\n` })).root, `${KEY}.png`)), edge, 'a shot gives up the margin of its brand');
});

test('the .webp is at most twice the largest size it is shown at, never enlarged, and goes down in quality to stay under the limit', async (t) => {
  const root = app(t, { '.starcistacks/brand/shots/fox.yaml': 'subject: x\nplace: { key: illustrations/study/fox-asleep, sizes: { "1440": 40, "390": 30 } }\n' });
  assert.equal((await draw(root, ['fox', '--execute'], codex(t).host)).code, 0);
  assert.equal((await sharp(fs.readFileSync(path.join(root, `${KEY}.webp`))).metadata()).width, 80);
  const noise = await sharp(Buffer.from(Array.from({ length: 200 * 200 * 3 }, (_, at) => (at * 7919) % 251)), { raw: { width: 200, height: 200, channels: 3 } }).png().toBuffer();
  const [best, least] = [await webpUnder(sharp, noise, 4000, Infinity), await webpUnder(sharp, noise, null, 1)];
  assert.equal((await sharp(best).metadata()).width, 200);
  assert.ok(least.length < best.length);
});

test('on a grainy ground whose corners are darker, the added margin meets the picture without a seam', async () => {
  const side = 300, data = Buffer.alloc(side * side * 3);
  for (let y = 0; y < side; y += 1) for (let x = 0; x < side; x += 1) {
    const far = Math.max(Math.abs(x - side / 2), Math.abs(y - side / 2)) / (side / 2), grain = ((x * 7919 + y * 104729) % 9) - 4;
    const inside = x >= 6 && x < 290 && y >= 100 && y < 200;
    [[250, 200], [244, 20], [232, 20]].forEach(([ground, red], channel) => { data[(y * side + x) * 3 + channel] = inside ? red as number : (ground as number) - Math.round(far * 5) + grain; });
  }
  const { bytes, frame } = await withMargin(sharp, await sharp(data, { raw: { width: side, height: side, channels: 3 } }).png().toBuffer(), 'png', 10);
  assert.equal(frame.kept, null);
  const out = await sharp(bytes).removeAlpha().raw().toBuffer();
  // The mean of each row above the subject, in a column free of it: no step between two rows, and no far end from the other.
  const rows = Array.from({ length: 80 }, (_, y) => { let sum = 0; for (let x = 60; x < 240; x += 1) sum += out[(y * side + x) * 3 + 2] as number; return sum / 180; });
  for (let y = 1; y < rows.length; y += 1) assert.ok(Math.abs((rows[y] as number) - (rows[y - 1] as number)) < 2, `row ${String(y)}: ${String(rows[y - 1])} to ${String(rows[y])}`);
});

test('frameOf: a flat picture has no subject, and a margin is a number from 0 to 40', () => {
  assert.deepEqual(frameOf({ data: new Uint8Array(4 * 4 * 3).fill(9), width: 4, height: 4, channels: 3 }, 10), { kept: 'empty' });
  for (const margin of ['10%', -1, 41]) assert.match(readShot({ subject: 'x', margin }).problem ?? '', /`margin`/u);
});

test('readShot: a field nobody draws from, a key out of statics/ and a ratio read as a time are refused', () => {
  assert.match(readShot({ subject: 'x', mood: 'y' }).problem ?? '', /`mood`/u);
  for (const key of ['not-found', '../x/y', 'illustrations/Big']) assert.match(readShot({ subject: 'x', place: { key } }).problem ?? '', /`place`/u, key);
  assert.match(readShot({ subject: 'x', ratio: 61 }).problem ?? '', /`ratio`/u);
  assert.equal(readShot({ subject: 'x', place: 'the 404 page' }).shot?.at, 'the 404 page');
});

test('lostColours: a colour cut off by a comment is found; one in quotes, in a block or in a comment of its own is not', () => {
  const lost = (source: string): string[] => lostColours(source, parseYaml(source));
  assert.deepEqual(lost('a: cream #FFF6E9, ink #1C1524\n'), ['#FFF6E9']);
  assert.deepEqual(lost('a: "cream #FFF6E9"\nb: >-\n  ink #1C1524 only\n# v2: was #E11D48\nc: 1 # then #123456\n'), []);
});

test('codexCommand: a codex.exe is started as it is, npm\'s .cmd through its script, elsewhere the program on PATH', (t) => {
  const exe = folder(t, { 'codex.exe': '' });
  const cmd = folder(t, { 'codex.cmd': '', 'node_modules/@openai/codex/bin/codex.js': '' });
  const posix = folder(t, { codex: '' });
  assert.deepEqual(codexCommand({ env: { Path: `${folder(t)};"${exe}"` }, platform: 'win32' }), [path.join(exe, 'codex.exe')]);
  assert.deepEqual(codexCommand({ env: { PATH: cmd }, platform: 'win32' }), [process.execPath, path.join(cmd, 'node_modules', '@openai', 'codex', 'bin', 'codex.js')]);
  if (process.platform !== 'win32') assert.deepEqual(codexCommand({ env: { PATH: posix }, platform: 'linux' }), [path.join(posix, 'codex')]);
});

test('the starter shot is drawn from the starter brand', async (t) => {
  const starter = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'templates', 'app', 'skeleton', '.starcistacks', 'brand');
  const root = folder(t);
  fs.cpSync(starter, path.join(root, '.starcistacks', 'brand'), { recursive: true });
  const { code, out, err } = await draw(root, ['not-found'], NOWHERE);
  assert.equal(code, 0, err);
  assert.match(out, /^MEDIUM: [^]*\n\nSUBJECT: [^]*\nRATIO: 1:1\n$/u);
});
