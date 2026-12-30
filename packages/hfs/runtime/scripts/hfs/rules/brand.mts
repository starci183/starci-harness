// brand.mts - `brand-invalid`: an AI-generated image is prompted from the app's brand folder (contexts/media/brand/sheet.yaml, contexts/media/brand/base-or-shot.yaml). The folder `.starcistacks/brand/` holds
// `illustration.yaml`, whose `basePrompt` every prompt of an image starts with: `{ version, text }`, or `{ version, medium, line, colour, ... }`, whose block ../brand-prompt.mts renders; each image under `statics/` has a sibling `<name>.prompt.yaml` that records the
// `basePrompt.version` it was prompted with and its `subject`. The findings:
//   HFS_BRAND_INVALID            `.starcistacks/brand/illustration.yaml` is not YAML or its `basePrompt` is neither `{ version: <positive integer>, text: <non-empty> }` nor an art direction (an error);
//   HFS_BRAND_PROMPT_INVALID     the prompt-file code; its message names which of these it is:
//     - a `statics/**/*.prompt.yaml` exists and the app has no readable `.starcistacks/brand/illustration.yaml` to prompt from;
//     - a prompt file records no `basePrompt.version`, or one other than the current: the image was made from an older brand prompt and is made again;
//     - a prompt file is not YAML, has no `subject`, or its `prompt` does not start with the current basePrompt text;
//     - a prompt file names (`basePrompt.name`, default `illustration`) a base that neither illustration.yaml nor `.starcistacks/brand/media.yaml` (`bases: { <name>: { version, text } }`) defines.
// A prompt file is judged against the base it names, by that base's version and text; a media.yaml that is not that shape is HFS_BRAND_INVALID too (a base inside it is never judged then).
// The prompt-file code is localOnly: a warning in `--env local` (a brand prompt moves while images are redrawn), an error in `--env prod`. The prompt files are read from the work tree, since the
// images they sit beside may be seeded and never tracked.
import fs from 'node:fs';
import path from 'node:path';
import { isPlainObject as plain } from '../../../engine/plain-object.mjs';
import { parseYaml } from '../../../engine/yaml.mjs';
import { folded, readBase, type BrandBase } from '../brand-prompt.mjs';
import { found, readText } from './read.mjs';
import type { Parsed } from './rule-types.mjs';

/** The brand folder, app-root relative (slot app.starcistacks.brand). */
export const BRAND_DIR = '.starcistacks/brand';
/** The machine-readable half of the brand: the one place the base prompt and its version are written. */
export const BRAND_ILLUSTRATION_FILE = `${BRAND_DIR}/illustration.yaml`;
/** The named media bases beside the illustration (contexts/media/brand/base-or-shot.yaml): `bases: { <name>: { version, text } }`. Optional. */
export const BRAND_MEDIA_FILE = `${BRAND_DIR}/media.yaml`;
/** The folder of the app's statics (contexts/media/statics/home.yaml) whose prompt files this rule judges. */
export const STATICS_DIR = 'statics';
export const PROMPT_SUFFIX = '.prompt.yaml';
const RULE = '(contexts/media/brand/base-or-shot.yaml)';
/** A walk of the statics folder reads at most this many prompt files: more is a generated dump, not provenance. */
const MAX_PROMPT_FILES = 2000;

/** The basePrompt of an illustration.yaml text, or the problem that makes it invalid. */
export function parseBasePrompt(text: string): { base: BrandBase | null; problem: string | null } {
  let doc: Parsed;
  try { doc = parseYaml(text); } catch { return { base: null, problem: 'is not YAML' }; }
  const base: unknown = plain(doc) ? (doc as Record<string, unknown>)['basePrompt'] : undefined;
  if (!plain(base)) return { base: null, problem: 'has no `basePrompt` object' };
  const read = readBase(base as Record<string, unknown>);
  return read.base === null ? { base: null, problem: `has a basePrompt that ${read.problem}` } : read;
}

/** The prompt files under statics/ (app-relative, sorted), walked on disk; none when the folder is absent. */
export function promptFiles(repoRoot: string): string[] {
  const out: string[] = [];
  const walk = (rel: string): void => {
    if (out.length >= MAX_PROMPT_FILES) return;
    let entries: fs.Dirent[];
    try { entries = fs.readdirSync(path.join(repoRoot, ...rel.split('/')), { withFileTypes: true }); } catch { return; }
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.isDirectory()) { if (entry.name !== 'node_modules') walk(`${rel}/${entry.name}`); }
      else if (entry.isFile() && entry.name.endsWith(PROMPT_SUFFIX)) out.push(`${rel}/${entry.name}`);
    }
  };
  walk(STATICS_DIR);
  return out;
}

/** The base a prompt file that names none is made from. */
export const DEFAULT_BASE = 'illustration';
/** A media base name: lowercase kebab-case; `illustration` is reserved for illustration.yaml. */
const BASE_NAME = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u;

/** The named bases of a media.yaml text (`bases: { <name>: { version, text } }`), or the problem that makes it invalid. */
export function parseMediaBases(text: string): { bases: Map<string, BrandBase> | null; problem: string | null } {
  let doc: Parsed;
  try { doc = parseYaml(text); } catch { return { bases: null, problem: 'is not YAML' }; }
  const raw: unknown = plain(doc) ? (doc as Record<string, unknown>)['bases'] : undefined;
  if (!plain(raw)) return { bases: null, problem: 'has no `bases` object' };
  const bases = new Map<string, BrandBase>();
  for (const [name, entry] of Object.entries(raw as Record<string, unknown>)) {
    if (!BASE_NAME.test(name) || name === DEFAULT_BASE) return { bases: null, problem: `names a base ${JSON.stringify(name)}, which is not a lowercase kebab-case name other than \`${DEFAULT_BASE}\` (that one is illustration.yaml)` };
    if (!plain(entry)) return { bases: null, problem: `has a base \`${name}\` that is not \`{ version, text }\` or an art direction` };
    const read = readBase(entry as Record<string, unknown>);
    if (read.base === null) return { bases: null, problem: `has a base \`${name}\` that ${read.problem}` };
    bases.set(name, read.base);
  }
  if (bases.size === 0) return { bases: null, problem: 'has an empty `bases` object' };
  return { bases, problem: null };
}

/** A prompt file read: its record and the base it names (`basePrompt.name`, else the illustration), or why it is not a record. */
function readPrompt(text: string): { record: Record<string, unknown>; name: unknown } | { error: string } {
  let doc: Parsed;
  try { doc = parseYaml(text); } catch { return { error: 'is not YAML' }; }
  if (!plain(doc)) return { error: 'is not a YAML object of prompt, basePrompt and subject' };
  const record = doc as Record<string, unknown>;
  const named = plain(record['basePrompt']) ? (record['basePrompt'] as Record<string, unknown>)['name'] : undefined;
  return { record, name: named === undefined ? DEFAULT_BASE : named };
}

/** The problems of one prompt file against the base it names: the stale and the incomplete message, each null when it holds. */
function promptProblems(record: Record<string, unknown>, base: BrandBase): { stale: string | null; incomplete: string | null } {
  const recorded = plain(record['basePrompt']) ? (record['basePrompt'] as Record<string, unknown>)['version'] : undefined;
  const stale = recorded === base.version ? null : recorded === undefined ? `records no basePrompt.version (the current one is ${base.version})` : `records basePrompt.version ${JSON.stringify(recorded)}, the current one is ${base.version}`;
  const subject = record['subject'];
  const prompt = record['prompt'];
  const incomplete = typeof subject !== 'string' || subject.trim() === '' ? 'has no `subject`'
    : typeof prompt === 'string' && !folded(prompt).startsWith(folded(base.text)) ? 'has a `prompt` that does not start with the basePrompt text'
      : null;
  return { stale, incomplete };
}

/** Findings of `brand-invalid` at the app root. */
export function brandFindings({ repoRoot, repo, isRoot }: { repoRoot: string; repo: Parsed; isRoot: boolean }) {
  if (repo?.kind !== 'app' || isRoot === false) return [];
  const local = { local: true };
  const findings = [];
  const sheet = readText(repoRoot, BRAND_ILLUSTRATION_FILE);
  const parsed = sheet === null ? null : parseBasePrompt(sheet);
  if (parsed !== null && parsed.base === null) findings.push(found('HFS_BRAND_INVALID', BRAND_ILLUSTRATION_FILE, `${BRAND_ILLUSTRATION_FILE} ${parsed.problem as string}: it holds \`basePrompt: { version: <integer from 1>, text: <the block every image prompt starts with> }\`, or its art direction (\`version\`, \`medium\` and the fields beside it) in place of the text ${RULE}`));
  const media = readText(repoRoot, BRAND_MEDIA_FILE);
  const mediaParsed = media === null ? null : parseMediaBases(media);
  if (mediaParsed !== null && mediaParsed.bases === null) findings.push(found('HFS_BRAND_INVALID', BRAND_MEDIA_FILE, `${BRAND_MEDIA_FILE} ${mediaParsed.problem as string}: it holds \`bases: { <name>: { version: <integer from 1>, text: <the block every prompt of that name starts with> } }\`, or an art direction (\`version\`, \`medium\` and the fields beside it) in place of a text ${RULE}`));
  const files = promptFiles(repoRoot);
  if (files.length === 0) return findings;
  if (sheet === null && media === null) return [...findings, found('HFS_BRAND_PROMPT_INVALID', BRAND_ILLUSTRATION_FILE, `${files.length} prompt file${files.length === 1 ? '' : 's'} under ${STATICS_DIR}/ (first: ${files[0] as string}) and no ${BRAND_ILLUSTRATION_FILE}: write the brand folder (\`starci app scaffold\` writes the starter, contexts/media/brand/sheet.yaml), then prompt the images again from its basePrompt ${RULE}`, local)];
  const known = new Map<string, BrandBase>(mediaParsed?.bases ?? []);
  if (parsed?.base) known.set(DEFAULT_BASE, parsed.base);
  for (const file of files) {
    const text = readText(repoRoot, file);
    if (text === null) continue;
    const read = readPrompt(text);
    if ('error' in read) { findings.push(found('HFS_BRAND_PROMPT_INVALID', file, `${file} ${read.error}: a prompt file records \`basePrompt: { name, version }\`, a \`subject\` and the \`prompt\` that starts with the base text ${RULE}`, local)); continue; }
    const { name } = read;
    const base = typeof name === 'string' ? known.get(name) : undefined;
    if (base === undefined) {
      // A base that lives in a sheet that is itself invalid is that sheet's finding, not this file's.
      const invalidOwner = name === DEFAULT_BASE ? parsed !== null && parsed.base === null : mediaParsed !== null && mediaParsed.bases === null;
      if (!invalidOwner) findings.push(found('HFS_BRAND_PROMPT_INVALID', file, `${file} names the base ${JSON.stringify(name)}, which neither ${BRAND_ILLUSTRATION_FILE} (the base \`${DEFAULT_BASE}\`) nor ${BRAND_MEDIA_FILE} defines (known: ${[...known.keys()].join(', ') || 'none'}): name a defined base in \`basePrompt.name\` or add it to ${BRAND_MEDIA_FILE} ${RULE}`, local));
      continue;
    }
    const { stale, incomplete } = promptProblems(read.record, base);
    if (stale !== null) findings.push(found('HFS_BRAND_PROMPT_INVALID', file, `${file} ${stale}: the image was prompted from another version of the base \`${name as string}\`; draw it again with \`starci app draw\`, which records the version ${RULE}`, local));
    if (incomplete !== null) findings.push(found('HFS_BRAND_PROMPT_INVALID', file, `${file} ${incomplete}: a prompt file records \`basePrompt: { name, version }\`, a \`subject\` and the \`prompt\` that starts with the base text ${RULE}`, local));
  }
  return findings;
}
