// brand-draw.mts - `starci app brand draw <shot> [--execute] [--redraw] [--json]` (contexts/project/brand.md PROJECT-BRAND-6): joins a base of `.starcistacks/brand/` and `shots/<shot>.yaml` in one fixed
// order (runtime/scripts/hfs/brand-prompt.mts) and prints the prompt. With --execute the Codex CLI of this machine draws it (codex.mts); the picture and its `<name>.prompt.yaml` are written under statics/.
// Exit 0 done, 1 the sheets or Codex gave no picture (nothing is written), 2 bad usage.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { parseYaml, stringifyYaml } from '../runtime/engine/yaml.mjs';
import { isPlainObject as plain } from '../runtime/engine/plain-object.mjs';
import { lostColours, promptOf, readShot, unreadOfBase, type BrandBase, type Shot } from '../runtime/scripts/hfs/brand-prompt.mjs';
import { BRAND_DIR, BRAND_ILLUSTRATION_FILE, BRAND_MEDIA_FILE, DEFAULT_BASE, parseBasePrompt, parseMediaBases, PROMPT_SUFFIX, STATICS_DIR } from '../runtime/scripts/hfs/rules/brand.mjs';
import { STATICS_MEDIA, STATICS_WARN_BYTES } from '../runtime/scripts/hfs/rules/statics-shape.mjs';
import { sharpOf, webpUnder, withMargin, type Frame } from './picture-frame.mjs';
import { CodexRefusal, drawPicture, type CodexHost } from './codex.mjs';

export const USAGE = 'usage: starci app brand draw <shot> [--execute] [--redraw] [--json]';
const FLAGS: readonly string[] = ['--execute', '--redraw', '--json'];
const SHOT_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;
const MODEL = 'codex image_gen';

interface Io { cwd: string; stdout: (text: string) => unknown; stderr: (text: string) => unknown }
type Fields = Record<string, unknown>;

/** What the sheets say about one picture, before anything is drawn. */
interface Plan { shot: Shot; base: BrandBase; prompt: string; ratio: string | null; key: string; margin: number | null; references: { file: string; sha256: string; bytes: Buffer }[]; checklist: string[] }

/** A sheet that cannot be drawn from, in words for its author. */
class SheetRefusal extends Error {}

/** One YAML sheet of the app: its document, refused when it is absent, is not YAML, or loses a colour to a comment. */
function sheet(cwd: string, file: string): { source: string; doc: unknown } {
  let source: string;
  try { source = fs.readFileSync(path.join(cwd, ...file.split('/')), 'utf8'); } catch { throw new SheetRefusal(`there is no ${file} in ${cwd}: run this in the app's root folder`); }
  let doc: unknown;
  try { doc = parseYaml(source); } catch (error) { throw new SheetRefusal(`${file} is not YAML: ${(error as Error).message}`); }
  const lost = lostColours(source, doc);
  if (lost.length > 0) throw new SheetRefusal(`${file}: ${lost.join(', ')} and the rest of its line is a YAML comment, because it stands after a space: put the whole value in quotes`);
  return { source, doc };
}

/** The base a shot names, and the ratio its sheet gives every picture. */
function baseOf(cwd: string, name: string): { base: BrandBase; ratio: string | null } {
  const file = name === DEFAULT_BASE ? BRAND_ILLUSTRATION_FILE : BRAND_MEDIA_FILE;
  const { source, doc } = sheet(cwd, file);
  const read = name === DEFAULT_BASE ? parseBasePrompt(source) : parseMediaBases(source);
  if (read.problem !== null) throw new SheetRefusal(`${file} ${read.problem}`);
  const base = 'base' in read ? read.base : read.bases?.get(name);
  if (!base) throw new SheetRefusal(`${file} defines no base \`${name}\``);
  const fields = (name === DEFAULT_BASE ? (doc as Fields)['basePrompt'] : ((doc as Fields)['bases'] as Fields)[name]) as Fields;
  const unread = unreadOfBase(fields);
  if (unread.length > 0) throw new SheetRefusal(`${file}: ${unread.map((field) => `\`${field}\``).join(', ')} of the base \`${name}\` would not reach the picture: a base is either \`text\` or the art direction, with no other field`);
  const ratio = (doc as Fields)['ratio'];
  return { base, ratio: typeof ratio === 'string' ? ratio : null };
}

function planOf(cwd: string, name: string): Plan {
  const file = `${BRAND_DIR}/shots/${name}.yaml`;
  const read = readShot(sheet(cwd, file).doc);
  if (read.problem !== null) throw new SheetRefusal(`${file} ${read.problem}`);
  const { shot } = read;
  const { base, ratio } = baseOf(cwd, shot.base);
  const references = base.references.map((reference) => {
    let bytes: Buffer;
    try { bytes = fs.readFileSync(path.join(cwd, ...BRAND_DIR.split('/'), ...reference.file.split('/'))); } catch { throw new SheetRefusal(`the base \`${shot.base}\` refers to ${BRAND_DIR}/${reference.file}, which is not there`); }
    return { file: reference.file, sha256: createHash('sha256').update(bytes).digest('hex'), bytes };
  });
  return { shot, base, prompt: promptOf(base, shot, ratio), ratio: shot.ratio ?? ratio, key: shot.key ?? `illustrations/${name}`, margin: shot.margin ?? base.margin, references, checklist: [...base.negative, ...shot.negative] };
}

/** The files that already stand at a key: a picture of any kind and its prompt file. */
function standing(cwd: string, key: string): { pictures: string[]; approved: boolean } {
  const at = path.join(cwd, STATICS_DIR, ...key.split('/'));
  const pictures = STATICS_MEDIA.map((extension) => `${at}.${extension}`).filter((file) => fs.existsSync(file));
  let record: unknown = null;
  try { record = parseYaml(fs.readFileSync(`${at}${PROMPT_SUFFIX}`, 'utf8')); } catch { /* no record: nobody can say it is only a draft */ }
  const draft = plain(record) && (record as Fields)['aiGenerated'] === true && (record as Fields)['approvedBy'] === null;
  return { pictures, approved: pictures.length > 0 && !draft };
}

/** Refuses to draw over a picture: an approved one always, a draft unless `--redraw` says so. */
function assertFree(cwd: string, { key }: Plan, redraw: boolean): string[] {
  const { pictures, approved } = standing(cwd, key);
  if (approved) throw new SheetRefusal(`${STATICS_DIR}/${key} holds a picture that is approved, or that nobody recorded as a draft: a redrawn picture takes a new key (\`place.key: ${key}-v2\`), and the old one stays until the person has seen both`);
  if (pictures.length > 0 && !redraw) throw new SheetRefusal(`${STATICS_DIR}/${key} holds a draft: --redraw draws over it, a new \`place.key\` keeps both`);
  return pictures;
}

/** What happened to the margin, in words for the person who looks at the picture. */
const MARGIN_SAID: Readonly<Record<Exclude<Frame['kept'], null>, string>> = {
  'wide-enough': 'was there already', 'no-plain-ground': 'was NOT set: the corners differ, so the picture has no plain ground to take it from; draw again, or give this shot `margin: 0`', empty: 'was NOT set: the picture is one flat colour',
};

/** The prompt file of a drawn picture (PROJECT-BRAND-2). */
function record(name: string, { shot, base, prompt, ratio, references }: Plan): string {
  return stringifyYaml({
    basePrompt: { name: shot.base, version: base.version }, shot: `shots/${name}.yaml`, references: references.map(({ file, sha256 }) => ({ file, sha256 })),
    subject: shot.subject, prompt, model: MODEL, ...(ratio === null ? {} : { ratio }), aiGenerated: true, approvedBy: null,
  });
}

/** `starci app brand draw`; `host` is the machine Codex runs on. */
async function draw(argv: readonly string[], { cwd, stdout, stderr }: Io, host: CodexHost): Promise<number> {
  const names = argv.filter((arg) => !arg.startsWith('--'));
  const strange = argv.find((arg) => arg.startsWith('--') && !FLAGS.includes(arg));
  const [name] = names;
  if (strange !== undefined || names.length !== 1 || name === undefined || !SHOT_NAME.test(name)) { stderr(`starci app brand: ${strange === undefined ? 'name one shot, the file name in .starcistacks/brand/shots/ without .yaml' : `unknown flag ${strange}`}; ${USAGE}\n`); return 2; }
  const [execute, redraw, json] = FLAGS.map((flag) => argv.includes(flag));
  const plan = planOf(cwd, name);
  const { shot, base, prompt, key, margin, references, checklist } = plan;
  const said = { shot: name, base: { name: shot.base, version: base.version }, prompt, references: references.map(({ file, sha256 }) => ({ file, sha256 })), checklist };
  if (!execute) {
    if (json) stdout(`${JSON.stringify({ executed: false, ...said, key })}\n`);
    else stdout(`${prompt}\n`);
    stderr(`starci app brand: nothing drawn; --execute hands this prompt and ${String(references.length)} reference(s) to Codex and writes ${STATICS_DIR}/${key}\n`);
    return 0;
  }
  if (prompt.includes('TODO(')) throw new SheetRefusal('the prompt still holds a TODO( of the starter: write the brand first, or the model draws the placeholder');
  const replaced = assertFree(cwd, plan, redraw === true);
  const sharp = sharpOf(cwd);
  if (sharp === null) throw new SheetRefusal('the app installs no `sharp`, which sets the margin and writes the .webp: npm install --save-dev sharp in its root folder, then draw');
  stderr(`starci app brand: Codex draws ${name}; this takes a minute or more\n`);
  const picture = await drawPicture(prompt, references.map(({ file, bytes }) => ({ bytes, extension: path.extname(file) })), host);
  const framed = margin === null || margin === 0 ? null : await withMargin(sharp, picture.bytes, picture.extension, margin);
  const bytes = framed?.bytes ?? picture.bytes;
  const small = await webpUnder(sharp, bytes, shot.width === null ? null : shot.width * 2, STATICS_WARN_BYTES);
  const image = `${STATICS_DIR}/${key}.webp`;
  const original = picture.extension === 'webp' ? null : `${STATICS_DIR}/${key}.${picture.extension}`;
  const target = path.join(cwd, ...image.split('/'));
  fs.mkdirSync(path.dirname(target), { recursive: true });
  for (const old of replaced) fs.rmSync(old);
  fs.writeFileSync(target, small);
  if (original !== null) fs.writeFileSync(path.join(cwd, ...original.split('/')), bytes);
  fs.writeFileSync(path.join(cwd, STATICS_DIR, ...`${key}${PROMPT_SUFFIX}`.split('/')), record(name, plan));
  if (json) stdout(`${JSON.stringify({ executed: true, ...said, image, original, margin: framed === null ? null : { percent: margin, ...framed.frame }, promptFile: `${STATICS_DIR}/${key}${PROMPT_SUFFIX}` })}\n`);
  else {
    stdout(`${image}\n${original === null ? '' : `${original}\n`}`);
    if (checklist.length > 0) stdout(`Open it and look for each of these; Codex has no field that forbids them:\n${checklist.map((item) => `  [ ] ${item}`).join('\n')}\n`);
  }
  if (framed !== null) stderr(`starci app brand: the margin of ${String(margin)} % ${framed.frame.kept === null ? 'was set: the subject stood closer to an edge, so it was made to fit and moved to the middle' : MARGIN_SAID[framed.frame.kept]}\n`);
  if (original !== null) stderr(`starci app brand: commit the .webp and its prompt file; ${original} is the large original, for your eyes\n`);
  if (small.length > STATICS_WARN_BYTES) stderr(`starci app brand: ${image} is still over 2 MiB: give the shot its \`place.sizes\`\n`);
  stderr('starci app brand: a draft until a person writes their name in approvedBy\n');
  return 0;
}

/** `starci app brand <action>`. */
export async function brandMain(argv: readonly string[], io: Io, host: CodexHost = { env: process.env, platform: process.platform }): Promise<number> {
  const [action, ...rest] = argv;
  if (action !== 'draw') { io.stderr(`${USAGE}\n`); return 2; }
  try { return await draw(rest, io, host); } catch (error) {
    if (!(error instanceof SheetRefusal || error instanceof CodexRefusal)) throw error;
    io.stderr(`starci app brand: ${error.message}\n`);
    return 1;
  }
}
