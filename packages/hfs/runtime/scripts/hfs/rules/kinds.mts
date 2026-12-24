// kinds.mts - the trigger kinds a back end uses are declared, whole and generated only when used (hfs.json sides.be.kinds).
//   BE_KIND_DECLARATION   `sides.be.kinds` lists exactly the kinds the features hold: a kind in use that is not declared, a declared kind with no
//                         feature, a declared kind whose patterns (ruleParams.be.kindPatterns) are not all in `sides.be.patterns`, and a declared
//                         kind whose platform capabilities (the tier-platform slots that name those patterns) are not tracked are each a finding;
//   BE_KIND_UNKNOWN       a folder of `be/src/features/` that is not a trigger kind of the slot manifest (`triggerKinds`) is a finding naming the folder and
//                         the kinds; whether a known kind is enabled (declared, its patterns present) is BE_KIND_DECLARATION's;
//   BE_KIND_TRANSPORT     a `transport/<protocol>/` folder of a feature holds only a protocol its kind accepts, read from the transport slots of the manifest
//                         (`src/features/<kind>/<feature>/transport/<protocol>/`, `{kind/,kind/}` braces included);
//   BE_SSE_DOOR_PLACEMENT an SSE door (`@Sse(` or a `Content-Type: text/event-stream` header) of a back-end source file sits only under
//                         `be/src/features/realtime/<channel>/transport/sse/`;
//   BE_KIND_EMPTY         a kind folder `be/src/features/<kind>/` holds only instance folders `<kind>/<x>/`, and each instance holds source: a file
//                         directly in the kind folder (a `.gitkeep`) or an instance with no TypeScript file is a finding.
// A kind is a folder name of `be/src/features/` read from `triggerKinds` of the slot manifest (api features live in `features/api/<feature>/`);
// `features/cli/` is the one cli feature root (its module and group folders), so it is in use as soon as it holds a file.
import { loadSlotManifest, ruleParams } from '../slots.mjs';
import { found, readText } from './read.mjs';
import { byCodeUnit } from '../../lib/list.mjs';
import type { Parsed, Repo } from './rule-types.mjs';

const KIND_DECLARATION = 'BE_KIND_DECLARATION';
const KIND_EMPTY = 'BE_KIND_EMPTY';
const KIND_UNKNOWN = 'BE_KIND_UNKNOWN';
const KIND_TRANSPORT = 'BE_KIND_TRANSPORT';
const SSE_PLACEMENT = 'BE_SSE_DOOR_PLACEMENT';

const FEATURES = 'be/src/features/';
const CLI = 'cli';

let memo: Parsed;
/** The manifest facts the rules read: the trigger kinds, the patterns each kind needs, and the platform capability folders of each pattern. */
const facts = () => {
  if (memo) return memo;
  const manifest = loadSlotManifest();
  const platform = new Map();
  for (const slot of manifest.slots) {
    if (slot.pattern === undefined || slot.tier !== 'platform' || !slot.profiles.includes('be')) continue;
    const folder = /^src\/modules\/platform\/([a-z][a-z0-9-]*)\/$/.exec(slot.path);
    if (!folder) continue;
    if (!platform.has(slot.pattern)) platform.set(slot.pattern, []);
    platform.get(slot.pattern).push(folder[1]);
  }
  memo = { triggerKinds: manifest.triggerKinds ?? [], kindPatterns: ruleParams(manifest, 'be').kindPatterns, platform, transports: kindTransports(manifest) };
  return memo;
};

// `src/features/<kind>/<feature>/transport/<protocol>/` or `src/features/{<kind>/,<kind>/}<feature>/transport/<protocol>/`.
const TRANSPORT_SLOT = /^src\/features\/(?:\{([^}]+)\}|([a-z][a-z0-9-]*)\/)<[a-z]+>\/transport\/([a-z][a-z0-9-]*)\/$/;

/** The protocols each kind accepts, read from the transport slots of the manifest: kind -> set of `transport/<protocol>/` folder names. */
function kindTransports(manifest: Parsed): Map<string, Set<string>> {
  const accepted = new Map<string, Set<string>>();
  for (const slot of manifest.slots) {
    if (!slot.profiles.includes('be')) continue;
    const m = TRANSPORT_SLOT.exec(slot.path ?? '');
    if (!m) continue;
    for (const kind of m[1] ? m[1].split(',').map((k: string) => k.replace(/\/$/, '')) : [m[2] as string]) {
      if (!accepted.has(kind)) accepted.set(kind, new Set());
      accepted.get(kind)!.add(m[3] as string);
    }
  }
  return accepted;
}

/** The path parts below the features root of a file inside a known kind folder, else null. */
function kindPathParts(file: string, kindFolders: Parsed) {
  if (!file.startsWith(FEATURES)) return null;
  const rest = file.slice(FEATURES.length).split('/');
  return rest.length < 2 || !kindFolders.has(rest[0]) ? null : rest;
}

/** BE_KIND_UNKNOWN: a folder of the features root that no trigger kind names, once per folder. */
function unknownKindFindings(files: string[], kinds: string[]) {
  const findings = [];
  const seen = new Set<string>();
  for (const file of files) {
    if (!file.startsWith(FEATURES)) continue;
    const rest = file.slice(FEATURES.length).split('/');
    if (rest.length < 2 || kinds.includes(rest[0]!) || seen.has(rest[0]!)) continue;
    seen.add(rest[0]!);
    findings.push(found(KIND_UNKNOWN, `${FEATURES}${rest[0]}/`, `${FEATURES}${rest[0]}/ is not a trigger kind: every folder of ${FEATURES} is one of the kinds ${kinds.join(', ')}. Move \`${rest[0]}\` into the kind that triggers it (\`${FEATURES}<kind>/${rest[0]}/\`), or into \`be/src/modules/\` when it is a capability.`, { folder: rest[0], kinds }));
  }
  return findings;
}

/** BE_KIND_TRANSPORT: the `transport/<protocol>/` folders of a feature, once per folder, against the protocols its kind accepts. */
function transportFindings(files: string[], accepted: Map<string, Set<string>>) {
  const findings = [];
  const seen = new Set<string>();
  for (const file of files) {
    if (!file.startsWith(FEATURES)) continue;
    const [kind, feature, transport, protocol, ...below] = file.slice(FEATURES.length).split('/');
    const allowed = kind ? accepted.get(kind) : undefined;
    if (!allowed || !feature || transport !== 'transport' || !protocol || below.length === 0) continue;
    const folder = `${FEATURES}${kind}/${feature}/transport/${protocol}/`;
    if (allowed.has(protocol) || seen.has(folder)) continue;
    seen.add(folder);
    findings.push(found(KIND_TRANSPORT, folder, `${folder} is not a transport of the kind \`${kind}\`: a ${kind} feature has only the transports ${[...allowed].sort(byCodeUnit).join(', ')} (transport/<protocol>/), from the transport slots of the manifest.`, { kind, protocol, accepted: [...allowed].sort(byCodeUnit) }));
  }
  return findings;
}

const SSE_DIR = /^be\/src\/features\/realtime\/[a-z][a-z0-9-]*\/transport\/sse\//;
const SSE_DOOR = /@Sse\s*\(|content-type['"`]?\s*[,:]\s*['"`]text\/event-stream|\.(?:type|contentType)\(\s*['"`]text\/event-stream/i;
/** The source text with its `//` and block comments blanked; string, template and regex-free quoted text is kept, so a header string still matches. */
function withoutComments(text: string): string {
  let out = '';
  let i = 0;
  while (i < text.length) {
    const c = text[i]!;
    const next = text[i + 1];
    if (c === '"' || c === "'" || c === '`') {
      let j = i + 1;
      while (j < text.length && text[j] !== c) j += text[j] === '\\' ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j + 1;
    } else if (c === '/' && next === '/') {
      while (i < text.length && text[i] !== '\n') i += 1;
    } else if (c === '/' && next === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end < 0 ? text.length : end + 2;
      out += ' ';
    } else {
      out += c;
      i += 1;
    }
  }
  return out;
}

const BE_SOURCE = /^be\/src\/.*\.[cm]?ts$/;

/** BE_SSE_DOOR_PLACEMENT: an SSE door of a back-end source file (a spec or the non-unit test tree aside) outside a realtime channel's sse transport. */
function sseDoorFindings(files: string[], repoRoot: string | undefined) {
  if (!repoRoot) return [];
  const findings = [];
  for (const file of files) {
    if (!BE_SOURCE.test(file) || /\.spec\.[cm]?ts$/.test(file) || file.startsWith('be/src/tests/') || SSE_DIR.test(file)) continue;
    const text = readText(repoRoot, file);
    if (text !== null && SSE_DOOR.test(withoutComments(text))) findings.push(found(SSE_PLACEMENT, file, `${file} opens a server-sent event stream (\`@Sse(\` or a text/event-stream content type) outside ${FEATURES}realtime/<channel>/transport/sse/: an SSE door is the one \`@Sse\` method of \`<channel>.controller.ts\` there; move the stream into a realtime channel, whose files are written by hand as contexts/code/be/realtime/channel.yaml says.`));
  }
  return findings;
}

function kindUsageOf(files: string[], kindFolders: Parsed) {
  const findings = [];
  const instances = new Map();
  const sources = new Map();
  const roots = new Set();
  for (const file of files) {
    const rest = kindPathParts(file, kindFolders);
    if (!rest) continue;
    const [first, second] = rest;
    if (first === CLI) { roots.add(CLI); continue; }
    if (rest.length === 2) {
      findings.push(found(KIND_EMPTY, file, `${file} sits directly in the kind folder ${FEATURES}${first}/, which holds only instance folders (${first}/<name>/); an empty kind folder is never kept: remove the file, or write the first member of the kind.`, { kind: first }));
      continue;
    }
    if (!instances.has(first)) instances.set(first, new Set());
    instances.get(first).add(second);
    const key = `${first}/${second}`;
    sources.set(key, (sources.get(key) ?? 0) + (/\.[cm]?tsx?$/.test(file) ? 1 : 0));
  }
  return { findings, instances, sources, roots };
}

function emptyInstanceFindings(sources: Parsed) {
  const findings = [];
  for (const [key, count] of sources) {
    if (count === 0) findings.push(found(KIND_EMPTY, `${FEATURES}${key}/`, `${FEATURES}${key}/ holds no TypeScript source: a kind member without code is an empty folder; add its files or remove the folder.`, { kind: key.split('/')[0] }));
  }
  return findings;
}

function undeclaredKindFindings(present: Parsed, declared: Parsed) {
  const findings = [];
  for (const kind of [...present].sort(byCodeUnit)) {
    if (!declared.has(kind)) findings.push(found(KIND_DECLARATION, 'hfs.json', `hfs.json sides.be.kinds does not declare the kind \`${kind}\`, which ${FEATURES}${kind}/ uses; the change that adds the first feature of a kind declares it (contexts/code/be/folder/feature.yaml).`, { kind }));
  }
  return findings;
}

function kindPatternFindings(kind: string, { kindPatterns, patterns, platform, tracked }: { kindPatterns: Parsed; patterns: Parsed; platform: Parsed; tracked: Parsed }) {
  const findings = [];
  for (const pattern of kindPatterns[kind] ?? []) {
    if (!patterns.has(pattern)) findings.push(found(KIND_DECLARATION, 'hfs.json', `the kind \`${kind}\` needs the pattern \`${pattern}\`, which hfs.json sides.be.patterns does not declare.`, { kind, pattern }));
    for (const capability of platform.get(pattern) ?? []) {
      if (!tracked.has(`be/src/modules/platform/${capability}/index.ts`)) findings.push(found(KIND_DECLARATION, `be/src/modules/platform/${capability}/`, `the kind \`${kind}\` needs the platform capability \`${capability}\` (pattern ${pattern}), which is not tracked at be/src/modules/platform/${capability}/; it is laid down with the first member of the kind.`, { kind, pattern, capability }));
    }
  }
  return findings;
}

function declaredKindFindings({ declared, present, kindPatterns, patterns, platform, tracked }: { declared: Parsed; present: Parsed; kindPatterns: Parsed; patterns: Parsed; platform: Parsed; tracked: Parsed }) {
  const findings = [];
  for (const kind of [...declared].sort(byCodeUnit)) {
    if (present.has(kind)) findings.push(...kindPatternFindings(kind, { kindPatterns, patterns, platform, tracked }));
    else findings.push(found(KIND_DECLARATION, 'hfs.json', `hfs.json sides.be.kinds declares \`${kind}\` but no feature of that kind exists; a kind is declared only when it is used, so remove it or add its first member.`, { kind }));
  }
  return findings;
}

/** Findings of BE_KIND_DECLARATION, BE_KIND_EMPTY, BE_KIND_UNKNOWN, BE_KIND_TRANSPORT and BE_SSE_DOOR_PLACEMENT. */
export function kindFindings({ files, repo, repoRoot }: { files: string[]; repo: Repo; repoRoot?: string }) {
  const be = repo.sides?.be;
  if (!be) return [];
  const { triggerKinds, kindPatterns, platform, transports } = facts();
  const kindFolders = new Set(triggerKinds);
  const tracked = new Set(files);
  const usage = kindUsageOf(files, kindFolders);
  const findings = usage.findings;
  const instances = usage.instances;
  const roots = usage.roots;
  findings.push(...emptyInstanceFindings(usage.sources), ...unknownKindFindings(files, triggerKinds), ...transportFindings(files, transports), ...sseDoorFindings(files, repoRoot));
  const present = new Set([...instances.keys(), ...roots]);
  const declared = new Set(be.kinds ?? []);
  const patterns = new Set(be.patterns ?? []);
  findings.push(...undeclaredKindFindings(present, declared), ...declaredKindFindings({ declared, present, kindPatterns, patterns, platform, tracked }));
  return findings;
}
