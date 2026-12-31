// `doc-path-missing`: product documentation cites paths, commands and rules that still exist.
// Paths in links are document-relative; code/prose paths may be repository-relative. Only tracked
// names are inspected. A page of a documentation site the app declares (hfs.json docs.sites, `docs/<site>/`, `docs-site-undeclared`) teaches the reader's
// own package: its fenced code blocks and inline code are samples of that package, not citations of this repository, so they are not read;
// its markdown links and prose still are, and a link to a sibling page resolves to the page file `<target>.md` or `<target>.mdx`.
// The README of a package that npm serves teaches the project of whoever installs it: there only a link, and a path that starts at a
// folder of the repository root, cites this repository. A source sample (a fence of TypeScript or JavaScript) cites nothing anywhere.
import path from 'node:path';
import { CATALOG } from '../../../packages/cli/src/catalog.generated.mjs';
import { checkCommand, extractCommands } from '../doc-commands.mjs';
import { globExpression } from '../../lib/glob.mjs';
import { loadRuleCatalog } from '../rule-catalog.mjs';
import { ignoredMessage } from './ignored.mjs';
import { found, readJson, readText } from './read.mjs';
import type { Parsed, Repo, Resolver } from './rule-types.mjs';
import { siteFolder, type DocsSite } from '../docs-sites.mjs';

const PATH_MISSING = 'HFS_DOC_PATH_MISSING';
const COMMAND_UNKNOWN = 'HFS_DOC_COMMAND_UNKNOWN';
const RULE_UNKNOWN = 'HFS_DOC_RULE_UNKNOWN';
const DOCUMENT = /(?:^|\/)README\.md$|(?:^|\/)docs\/.+\.mdx?$/i;
const EXTERNAL = /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i;
const PLACEHOLDER = /[<>{}*$]/;
/** The tail of an address (`.../reference/orders`), written so because its head stands before it. */
const ADDRESS_TAIL = /^\.{3}\//;
/** The word that names whose file a code span after it is: `the agent keeps the monitor's contract (harness `charts/monitor/README.md`)`. */
const OF_THE_HARNESS = /\bharness(?:'s)?\s+$/i;
/** A folder a build writes: git ignores it, so that it is not tracked says nothing. */
const OUTPUT_FOLDER = /^(.+)\/(?:dist|coverage|\.next)\/?$/;
const SOURCE_FENCE = /^(?:[cm]?[jt]sx?|typescript|javascript)$/i;
/** A file of the harness under `contexts/` (a page `contexts/<domain>/<page>.md`, a data file, or the folder itself): it stands in the harness, never in an app. */
const HARNESS_TRUTH = /^contexts\/(?:[\w.-]+\/)*(?:[\w.-]+\.(?:yaml|md))?$/;
const RULE_PATH = /\b(?:contexts\/)?hfs\/rule\/([\w-]+)\/([a-z0-9-]+(?:\.(?!yaml\b)[a-z0-9-]+)*)(?:\.yaml)?\b/;
const PATH_TOKEN = /^(?:\.\.?\/)?[\w@.-]+(?:\/[\w@.()[\]-]+)*\/?$/;
let runtimeCatalogs;

function catalogs() {
  runtimeCatalogs ??= {
    commands: CATALOG,
    rules: loadRuleCatalog(),
  };
  return runtimeCatalogs;
}

const trackedPath = (target: Parsed, tracked: Parsed) => tracked.has(target) || [...tracked].some((file) => file.startsWith(`${target.replace(/\/$/, '')}/`));

function cleanPath(raw: Parsed) {
  if (EXTERNAL.test(raw) || PLACEHOLDER.test(raw)) return null;
  let target;
  try { target = decodeURIComponent(raw.split(/[?#]/)[0]); } catch { return null; }
  if (!PATH_TOKEN.test(target) || !target || target === '.' || target === '..') return null;
  return target.replace(/\/$/, '');
}

function codePathRoots(file: string, tracked: Parsed) {
  const side = /^(be|fe)\//.exec(file)?.[1] ?? '';
  return [...new Set(['', side, packageDirectory(file, tracked)])];
}

/** The repository paths a citation of `target` in `file` may mean. */
function candidatesOf(target: string, file: string, link: Parsed, roots: Parsed, sitePage: boolean): string[] {
  const relative = path.posix.normalize(path.posix.join(path.posix.dirname(file), target));
  const pages = sitePage && link ? [`${relative}.md`, `${relative}.mdx`] : [];
  const candidates: string[] = link ? [relative, ...pages] : [relative, ...roots.map((root: string) => path.posix.join(root, target))];
  return candidates.filter((candidate) => !candidate.startsWith('../'));
}

function resolvedPath(raw: Parsed, file: string, tracked: Parsed, link: Parsed, generated: Parsed, roots: Parsed, sitePage = false) {
  const target = cleanPath(raw);
  if (target === null) return true;
  return candidatesOf(target, file, link, roots, sitePage).some((candidate) => trackedPath(candidate, tracked) || generated.has(candidate));
}

const INLINE_LINK = /\]\(\s*(?:<([^>]+)>|([^\s)]+))(?:\s+['"][^)]*)?\)/.source;
const REFERENCE_LINK = /^\s*\[[^\]]+\]:\s*(?:<([^>]+)>|(\S+))/.source;
const MARKDOWN_LINK = new RegExp(`${INLINE_LINK}|${REFERENCE_LINK}`, 'g');

/** A path of running text without the sentence around it: closing punctuation goes, and so does a bracket the path itself never opened (`app/(shop)` keeps its own). */
function withoutSentence(raw: string): string {
  let target = raw;
  for (;;) {
    const last = target.at(-1) ?? '';
    const open = last === ')' ? '(' : last === ']' ? '[' : null;
    const unopened = open !== null && target.split(open).length < target.split(last).length;
    if (last === '' || (!unopened && !'.,;:'.includes(last))) return target;
    target = target.slice(0, -1);
  }
}

function pathReferences(line: string) {
  const refs = [];
  // Markdown inline and reference links, including image links. URLs and anchors are excluded later.
  for (const match of line.matchAll(MARKDOWN_LINK)) {
    refs.push({ target: match[1] ?? match[2] ?? match[3] ?? match[4], link: true });
  }
  const masked = line.replace(/\]\([^)]*\)/g, ']');
  for (const match of masked.matchAll(/`([^`]+)`/g)) {
    const target = match[1];
    if (OF_THE_HARNESS.test(masked.slice(0, match.index))) continue;
    if (target!.includes('/') || /\.(?:md|mdx|json|ya?ml|[cm]?[jt]sx?|sh|env|toml|sql|graphql|enc)$/.test(target!)) refs.push({ target, link: false });
  }
  // Unquoted prose paths need a slash; dotted words and API routes are not file citations.
  const prose = masked.replace(/`[^`]*`|\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, '');
  for (const match of prose.matchAll(/(?<![\w@./:-])((?:\.\.?\/)?[\w@.-]+\/(?:[\w@.()[\]-]+\/)*[\w@.()[\]-]*)(?![\w/])/g)) {
    refs.push({ target: withoutSentence(match[1]!), link: false });
  }
  return refs;
}

/** A file name without a folder that files of the tree bear: it names their kind (`shape.yaml beside the component`), not one path. */
const namesKind = (target: string, tracked: Parsed): boolean => !target.includes('/') && [...tracked].some((file) => file.endsWith(`/${target}`));

/** A cited host location (the untracked custody file `.claude/secret.env`, `~/...`) or a prose pair (`expand/contract`: no extension and no tracked top-level folder of that name) is no repository path. So is a file of the harness, in a repository that has no `contexts/` of its own. */
function hostOrProse(target: Parsed, tracked: Parsed, link: Parsed, roots: Parsed) {
  if (!link && (target === 'process.env' || target === 'import.meta.env')) return true;
  if (!link && HARNESS_TRUTH.test(target) && !trackedPath('contexts', tracked)) return true;
  if (!link && (ADDRESS_TAIL.test(target) || namesKind(target, tracked))) return true;
  const output = link ? null : OUTPUT_FOLDER.exec(target)?.[1];
  if (output && roots.some((root: string) => trackedPath(path.posix.join(root, output), tracked))) return true;
  if (target === '.claude/secret.env' || /^(?:~\/|\/)/.test(target)) return true;
  if (link || /\.[A-Za-z0-9]+$/.test(target) || target.endsWith('/') || target.startsWith('.')) return false;
  const top = target.split('/')[0];
  return !roots.some((root: string) => trackedPath(path.posix.join(root, top), tracked));
}

function pathFindings(repoRoot: string, file: string, lines: string[], tracked: Parsed, generated: Parsed, sitePage = false) {
  const published = inPublishedPackage(repoRoot, file, tracked);
  const findings = [];
  const roots = codePathRoots(file, tracked);
  for (const [index, line] of lines.entries()) {
    for (const { target, link } of pathReferences(line)) {
      if (published && !link && !trackedPath(target!.split('/')[0]!, tracked)) continue;
      if (RULE_PATH.exec(target ?? '')?.[0] === target || hostOrProse(target, tracked, link, roots)) continue;
      if (!resolvedPath(target, file, tracked, link, generated, roots, sitePage)) {
        const ignored = candidatesOf(cleanPath(target)!, file, link, roots, sitePage).map((candidate) => ignoredMessage(repoRoot, candidate)).find((message) => message !== null);
        findings.push(found(PATH_MISSING, file, ignored ?? `${file} cites a missing repository path ${target}; update the documentation or restore the path`, { line: index + 1, reference: target }));
      }
    }
  }
  return findings;
}

/** A docs-site page without its code: every line of a fenced block (``` or ~~~) and every inline code span blanked, the line count kept. */
const withoutCode = (text: string): string => withoutFences(text, () => true).split('\n').map((line) => line.replace(/(`+)[^`]*?\1/g, '')).join('\n');

/** A text without the fences (``` or ~~~) whose language `skipped` names: their lines blanked, the line count kept. */
function withoutFences(text: string, skipped: (language: string) => boolean): string {
  let fence: string | null = null;
  let blank = false;
  return text.split(/\r?\n/).map((line) => {
    const [, marker, language = ''] = /^\s*(`{3,}|~{3,})\s*([\w-]*)/.exec(line) ?? [];
    if (fence !== null) {
      if (marker !== undefined && marker[0] === fence[0] && marker.length >= fence.length) fence = null;
      return blank ? '' : line;
    }
    if (marker === undefined) return line;
    fence = marker;
    blank = skipped(language);
    return blank ? '' : line;
  }).join('\n');
}

/** Tool reports are generated, never tracked; both their consumer and the slot policy must declare them. */
function generatedReports(repoRoot: string, tracked: Parsed, resolver?: Resolver) {
  const reports = new Set();
  if (!tracked.has('sonar-project.properties') || !resolver) return reports;
  const text = readText(repoRoot, 'sonar-project.properties') ?? '';
  for (const match of text.matchAll(/^sonar\.javascript\.lcov\.reportPaths\s*=\s*([^\r\n]*)/gm)) {
    for (const report of match[1]!.split(',').map((entry) => entry.trim())) {
      const target = cleanPath(report);
      if (target && resolver.trackingOf(target) === 'ignored') reports.add(target);
    }
  }
  return reports;
}

function packageDirectory(file: string, tracked: Parsed) {
  let dir = path.posix.dirname(file);
  while (true) {
    if (tracked.has(path.posix.join(dir, 'package.json'))) return dir === '.' ? '' : dir;
    if (dir === '.') return '';
    dir = path.posix.dirname(dir);
  }
}

/** Whether a document lies in a package of `packages/` that npm serves (its manifest has a version and is not private). */
function inPublishedPackage(repoRoot: string, file: string, tracked: Parsed): boolean {
  const directory = packageDirectory(file, tracked);
  if (!/^packages\/[^/]+$/.test(directory)) return false;
  const manifest = readJson(repoRoot, `${directory}/package.json`);
  return typeof manifest?.version === 'string' && manifest.private !== true;
}

function workspaceManifests(repoRoot: string, directory: string, tracked: Parsed) {
  const manifest = readJson(repoRoot, path.posix.join(directory, 'package.json'));
  const workspaces = Array.isArray(manifest?.workspaces) ? manifest.workspaces : manifest?.workspaces?.packages ?? [];
  const patterns = workspaces.map((entry: Parsed) => globExpression(path.posix.join(directory, entry)));
  return [...tracked].filter((entry) => path.posix.basename(entry) === 'package.json' && patterns.some((pattern: Parsed) => pattern.test(path.posix.dirname(entry))));
}

function missingScripts(repoRoot: string, directory: string, tracked: Parsed, name: string, workspaces: Parsed) {
  const manifests = workspaces ? workspaceManifests(repoRoot, directory, tracked) : [path.posix.join(directory, 'package.json')];
  if (!manifests.length) return [path.posix.join(directory, 'package.json')];
  return manifests.filter((file) => !Object.hasOwn(readJson(repoRoot, file)?.scripts ?? {}, name));
}

function scriptFindings(repoRoot: string, file: string, lines: string[], tracked: Parsed) {
  const findings = [];
  const initial = packageDirectory(file, tracked);
  let directory = initial;
  for (const [index, line] of lines.entries()) {
    if (/^\s*```/.test(line)) directory = initial;
    const changed = /(?:^|[;&]\s*|\$\s*)cd\s+([\w./-]+)/.exec(line);
    if (changed) directory = path.posix.normalize(path.posix.join(directory, changed[1]!));
    for (const match of line.matchAll(/\bnpm\s+(?:--prefix\s+([\w./-]+)\s+)?run\s+(?:--silent\s+)?([\w:.-]+)/g)) {
      const dir = match[1] ? path.posix.join(directory, match[1]) : directory;
      const name = match[2];
      const tail = line.slice(match.index + match[0].length).split(/[`;&|]/)[0];
      const workspaces = /(?:^|\s)--workspaces(?:\s|$)/.test(tail!);
      const missing = missingScripts(repoRoot, dir, tracked, name!, workspaces);
      for (const manifest of missing) findings.push(found(COMMAND_UNKNOWN, file, `${file} cites npm run ${name}, absent from ${manifest}; update the command or declare the script`, { line: index + 1, reference: `npm run ${name}` }));
    }
  }
  return findings;
}

function commandFindings(repoRoot: string, file: string, text: string, tracked: Parsed, commands: Parsed) {
  const findings = scriptFindings(repoRoot, file, text.split(/\r?\n/), tracked);
  for (const occurrence of extractCommands(text)) {
    if (!/^\s*app\s/.test(occurrence.text)) continue;
    for (const issue of checkCommand(occurrence, commands, { strictProse: true }).filter((reason: Parsed) => /^unknown verb\b/.test(reason))) {
      findings.push(found(COMMAND_UNKNOWN, file, `${file} cites a starci app command that does not resolve: ${issue}; use a verb from the CLI catalog`, { line: occurrence.line }));
    }
  }
  return findings;
}

function ruleFindings(file: string, lines: string[], rules: Parsed) {
  const findings = [];
  for (const [index, line] of lines.entries()) {
    for (const match of line.matchAll(/\bR\d+\b/g)) {
      findings.push(found(RULE_UNKNOWN, file, `${file} cites ${match[0]}; HFS rules have names, use hfs/rule/<topic>/<name> from the catalog`, { line: index + 1, reference: match[0] }));
    }
    for (const match of line.matchAll(new RegExp(RULE_PATH, 'g'))) {
      if (rules.rule(match[2])?.topic !== match[1]) findings.push(found(RULE_UNKNOWN, file, `${file} cites unknown rule ${match[0]}; use hfs/rule/<topic>/<name> from the HFS rule catalog`, { line: index + 1, reference: match[0] }));
    }
  }
  return findings;
}

/** Findings of `doc-path-missing` over product READMEs and docs, in and full; runtime docs retain their own checks. */
export function docFreshFindings({ repoRoot, files = [], all = files, repo, resolver, appSide = false, inScope = () => true }: { repoRoot: string; files?: string[]; all?: string[]; repo: Repo; resolver?: Resolver; appSide?: Parsed; inScope?: (file: string) => boolean }) {
  if (appSide || repo?.profile === 'runtime') return [];
  const inventory = repo.profile === 'app' ? all : files;
  const docs = inventory.filter((file: string) => DOCUMENT.test(file) && path.posix.basename(file) !== 'KEYS.md' && inScope(file));
  if (!docs.length) return [];
  const tracked = new Set(all);
  const { commands, rules } = catalogs();
  const generated = generatedReports(repoRoot, tracked, resolver);
  const sites = ((repo.docsSites as readonly DocsSite[] | undefined) ?? []).map((site) => siteFolder(site.name));
  const findings = [];
  for (const file of docs) {
    const read = readText(repoRoot, file);
    if (read === null) continue;
    const sitePage = sites.some((folder) => file.startsWith(folder));
    const text = sitePage ? withoutCode(read) : read;
    const lines = text.split(/\r?\n/);
    const cited = withoutFences(text, (language) => SOURCE_FENCE.test(language)).split(/\r?\n/);
    findings.push(...pathFindings(repoRoot, file, cited, tracked, generated, sitePage), ...commandFindings(repoRoot, file, text, tracked, commands), ...ruleFindings(file, lines, rules));
  }
  const seen = new Set();
  return findings.filter((finding) => {
    const key = `${finding.code}:${finding.path}:${finding.line}:${finding.reference ?? finding.message}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
