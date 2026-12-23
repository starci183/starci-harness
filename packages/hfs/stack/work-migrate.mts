// work-migrate.mts - the second half of `starci app stacks migrate`: moves the retired Work folder of an app into .starcistacks/ (R212, contexts/project/work.md).
//   concepts/** and brand/**  keep their names      prompts/**  becomes writing/**      master-plan.yaml  sits beside application-stacks.yaml
//   workspace.yaml            goes, once each of its facts is proven to be in hfs.json (`project`) and the fixed layout (be/, fe/)
//   .gitignore                goes: the managed block of the root .gitignore admits the Work now
//   evidence/look/**          (untracked shots of `starci app look`) goes to reports/look/, which git ignores
// Dry by default, like the unit migration it runs beside. It plans everything before it changes anything and refuses the whole run when one file cannot move:
// a target that exists with other bytes, a tracked file with no place in the new tree, a workspace.yaml that says more than hfs.json. Tracked files move with
// `git mv`, byte for byte; then every reference to the old folder in a tracked text file is rewritten, never the words around it. A second run finds nothing.
// Not rewritten: a landed migration (db/migrations/, immutable), a sealed member, the check cache, a lockfile, and the files `starci app sync` renders.
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { isPlainObject as plain } from '../runtime/engine/plain-object.mjs';
import { parseYaml } from '../runtime/engine/yaml.mjs';
import { LEGACY_WORK_DIR } from '../runtime/scripts/lib/legacy-work.mjs';
import { MigrateRefusal, type GitRun } from './migrate-git.mjs';

/** One file move: tracked files go through `git mv`, a local leftover is renamed. */
export interface WorkMove { from: string; to: string; tracked: boolean }
/** The plan of the move; `present` false when the app has no retired folder. */
export interface WorkPlan {
  present: boolean;
  moves: WorkMove[];
  /** Tracked files that go without a new place: what each held is elsewhere, said in `why`. */
  drops: { file: string; why: string }[];
  /** Tracked text files whose references change (named where they are BEFORE the move). */
  rewrites: string[];
  notes: string[];
}

const STACKS = '.starcistacks';
const LOOK_TARGET = 'reports/look';
/** Text files whose references are rewritten. */
const TEXT = /\.(?:ya?ml|json|md|mdx|mts|cts|ts|tsx|mjs|cjs|js|jsx|sh|ps1|txt|tpl|toml|conf|properties|html|css|svg|sql)$|(?:^|\/)(?:Dockerfile(?:\.[\w-]+)?|Caddyfile|Makefile|\.gitattributes|CODEOWNERS)$/u;
const SKIP = /(?:^|\/)(?:node_modules|dist)\/|^\.starcistacks\/cache\/|^db\/migrations\/|\.enc(?:\.yaml)?$|package-lock\.json$/u;
/** A line the managed nested .gitignore held: a comment, the deny-all, or the re-admission of one root entry. */
const MANAGED_IGNORE_LINE = /^(?:#.*|\/\*|!\/[\w.-]+\/?|)$/u;

const digest = (file: string): string => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const isFile = (file: string): boolean => fs.lstatSync(file, { throwIfNoEntry: false })?.isFile() === true;
const lines = (list: readonly string[]): string => list.slice(0, 12).map((item) => `\n  ${item}`).join('') + (list.length > 12 ? `\n  and ${list.length - 12} more` : '');

function filesBelow(root: string, rel: string): string[] {
  let entries: fs.Dirent[];
  try { entries = fs.readdirSync(path.join(root, rel), { withFileTypes: true }); } catch { return []; }
  return entries.flatMap((entry) => (entry.isDirectory() ? filesBelow(root, `${rel}/${entry.name}`) : [`${rel}/${entry.name}`]));
}

function trackedOf(root: string): string[] {
  const listed = spawnSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  if (listed.status !== 0) throw new MigrateRefusal('STACKS_MIGRATE_GIT', `git ls-files failed in ${root}: ${String(listed.stderr).trim()}`);
  return String(listed.stdout).split('\0').filter(Boolean);
}

/** Where a file of the retired folder (`rel`, relative to it) lives now, app-relative; null when it has no place. */
export function workTarget(rel: string): string | null {
  if (rel === 'master-plan.yaml' || rel.startsWith('brand/') || rel.startsWith('concepts/')) return `${STACKS}/${rel}`;
  if (rel.startsWith('prompts/')) return `${STACKS}/writing/${rel.slice('prompts/'.length)}`;
  if (rel.startsWith('evidence/look/')) return `${LOOK_TARGET}/${rel.slice('evidence/look/'.length)}`;
  return null;
}

/** The sentences earlier scaffolds wrote about the folder itself: with only their paths rewritten they would say something false, so they say what holds now. */
const SCAFFOLD_SENTENCES: readonly (readonly [RegExp, string])[] = (() => {
  const old = String.raw`\.${LEGACY_WORK_DIR.slice(1)}`, work = '`.starcistacks/concepts/`, `.starcistacks/master-plan.yaml` and `.starcistacks/brand/`';
  return [
    [new RegExp(String.raw`beside be/, fe/ and ${old}(?![\w/-])`, 'gu'), 'beside be/ and fe/'],
    [new RegExp(String.raw`^- \x60${old}/\x60: \x60\.gitignore\x60, .*$`, 'gmu'), '- `.starcistacks/concepts/`, `.starcistacks/master-plan.yaml`, `.starcistacks/brand/`: the product\'s Work (see [Work](#work)).'],
    [new RegExp(String.raw`Brand records live in \x60${old}/brand/\x60\.[\s\S]*?workspace metadata remains optional\.`, 'gu'), `The product's Work lives in ${work}, beside the stacks. \`hfs.json\` names the project and its sides.`],
    [new RegExp(String.raw`Work records live in \x60${old}/\x60; \x60${old}/workspace\.yaml\x60 supplies [^\n]*? tools read\.`, 'gu'), `Work records live in ${work}; \`hfs.json\` names the project and its sides.`],
  ];
})();

/** What moved, by the first segment below the old folder, and what stands there now. */
const MOVED: ReadonlyMap<string, string> = new Map([['concepts', 'concepts'], ['brand', 'brand'], ['prompts', 'writing'], ['master-plan.yaml', 'master-plan.yaml']]);
/** The start of a path outside the app (a drive, a home, an absolute path, an address): what it names did not move. */
const OUTSIDE = /^(?:[A-Za-z]:[\\/]|~[\\/]|\/\w|[a-z][a-z+.-]*:\/\/)/u;

/**
 * Every reference to the retired folder rewritten to where its content lives; escaped separators (a regular expression) keep their form. A path of another
 * repository, and a path below the folder that never had a place in the new tree (an old receipt), is history: it stays, and `kept` receives its line.
 */
export function rewriteWorkReferences(text: string, kept: (line: number) => void = () => {}): string {
  const held = SCAFFOLD_SENTENCES.reduce((now, [sentence, said]) => now.replace(sentence, said), text);
  const reference = new RegExp(String.raw`(\\*)\.${LEGACY_WORK_DIR.slice(1)}(?![\w-])(?:([\\/]+)((?:[\w-]|\\*\.(?=[\w-]))+))?`, 'gu');
  return held.replace(reference, (whole: string, escape: string, separator: string | undefined, segment: string | undefined, at: number) => {
    const before = /[^\s"'`()<>[\]|,]*$/u.exec(held.slice(Math.max(0, at - 400), at))?.[0] ?? '';
    const name = segment?.replaceAll('\\', ''), root = `${escape}${STACKS}`;
    if (!OUTSIDE.test(before)) {
      if (separator === undefined || segment === undefined || name === undefined) return `${root}${separator ?? ''}`;
      if (name === 'workspace.yaml') return segment.replace('workspace', 'hfs').replace('yaml', 'json');
      const now = MOVED.get(name);
      if (now !== undefined) return `${root}${separator}${name === now ? segment : now}`;
    }
    kept(held.slice(0, at).split('\n').length);
    return whole;
  });
}

/** The links inside the moved writing rules and concepts that named the old sibling folder: `../prompts/x.md` is `../writing/x.md`. */
const rewriteSiblingLinks = (text: string): string => text.replace(/(\]\((?:\.\.\/)+)prompts\//gu, '$1writing/');

/** What workspace.yaml says that hfs.json and the fixed layout do not; empty when every fact of it is derivable. */
function workspaceProblems(root: string, file: string): string[] {
  let doc: unknown, app: Record<string, unknown>;
  try { doc = parseYaml(fs.readFileSync(path.join(root, file), 'utf8')); } catch { return ['it is not YAML']; }
  try { app = JSON.parse(fs.readFileSync(path.join(root, 'hfs.json'), 'utf8')) as Record<string, unknown>; } catch { return ['hfs.json cannot be read']; }
  if (!plain(doc)) return ['it is not a mapping'];
  const record = doc as Record<string, unknown>, sides = plain(app['sides']) ? Object.keys(app['sides'] as Record<string, unknown>) : ['be', 'fe'];
  const problems = Object.keys(record).filter((key) => !['schema', 'id', 'project', 'description', 'repositories'].includes(key)).map((key) => `it holds \`${key}\`, which hfs.json does not`);
  for (const key of ['id', 'project']) if (record[key] !== undefined && record[key] !== app['project']) problems.push(`its ${key} is ${JSON.stringify(record[key])} and hfs.json project is ${JSON.stringify(app['project'])}`);
  const repositories = record['repositories'] ?? [];
  if (!Array.isArray(repositories)) return [...problems, 'its repositories is not a list'];
  for (const entry of repositories as unknown[]) {
    const { role, name, ...rest } = (plain(entry) ? entry : {}) as Record<string, unknown>;
    if (typeof role !== 'string' || role !== name || !sides.includes(role) || Object.keys(rest).length > 0) problems.push(`its repository ${JSON.stringify(entry)} is not a side folder of hfs.json (${sides.join(', ')})`);
  }
  return problems;
}

/** The plan of the move of the app at `root`, and the new text of every rewritten file; changes nothing, refuses with every blocker at once. */
export function planWorkMigration(root: string): { plan: WorkPlan; texts: Map<string, string> } {
  const plan: WorkPlan = { present: false, moves: [], drops: [], rewrites: [], notes: [] };
  const texts = new Map<string, string>();
  const all = trackedOf(root), prefix = `${LEGACY_WORK_DIR}/`;
  const tracked = all.filter((file) => file.startsWith(prefix)), trackedSet = new Set(tracked);
  if (tracked.length === 0 && !fs.existsSync(path.join(root, LEGACY_WORK_DIR))) return { plan, texts };
  plan.present = true;
  const gone = tracked.filter((file) => !isFile(path.join(root, file)));
  if (gone.length) throw new MigrateRefusal('STACKS_MIGRATE_WORK_DIRTY', `these tracked files of ${LEGACY_WORK_DIR}/ are not on disk; commit or restore them first:${lines(gone)}`);
  const homeless: string[] = [], taken: string[] = [];
  for (const file of [...new Set([...tracked, ...filesBelow(root, LEGACY_WORK_DIR)])].sort()) {
    const rel = file.slice(prefix.length), held = trackedSet.has(file);
    if (rel === '.gitignore') {
      const own = fs.readFileSync(path.join(root, file), 'utf8').split(/\r?\n/u).filter((line) => !MANAGED_IGNORE_LINE.test(line.trim()));
      if (own.length) throw new MigrateRefusal('STACKS_MIGRATE_WORK_UNKNOWN', `${file} holds rules of the app's own (${own.join(' | ')}); move them to the root .gitignore, outside the managed block, and delete them there`);
      plan.drops.push({ file, why: 'the managed .gitignore block admits the Work in .starcistacks/' });
      continue;
    }
    if (rel === 'evidence/.gitignore') { plan.drops.push({ file, why: `${LOOK_TARGET}/ is ignored by the managed .gitignore block` }); continue; }
    if (rel === 'workspace.yaml') {
      const problems = workspaceProblems(root, file);
      if (problems.length) throw new MigrateRefusal('STACKS_MIGRATE_WORK_UNKNOWN', `${file} says more than hfs.json and the fixed layout: ${problems.join('; ')}. Put that fact in hfs.json or in a concept, take it out of the file and run again`);
      plan.drops.push({ file, why: 'hfs.json names the project and its sides' });
      continue;
    }
    const target = workTarget(rel);
    if (target === null) { homeless.push(file); continue; }
    if (fs.existsSync(path.join(root, target))) {
      if (isFile(path.join(root, target)) && digest(path.join(root, target)) === digest(path.join(root, file))) plan.drops.push({ file, why: `${target} is the same file already` });
      else taken.push(`${file} -> ${target}`);
      continue;
    }
    plan.moves.push({ from: file, to: target, tracked: held });
  }
  if (taken.length) throw new MigrateRefusal('STACKS_MIGRATE_COLLISION', `these targets exist with other content, and nothing is overwritten; merge each pair by hand and delete the old file:${lines(taken)}`);
  if (homeless.length) throw new MigrateRefusal('STACKS_MIGRATE_WORK_UNKNOWN', `these files have no place in .starcistacks/ (it takes concepts/, master-plan.yaml, brand/ and writing/); move what is still true into a concept and delete the rest:${lines(homeless)}`);
  const seen = new Map<string, string>();
  for (const { from, to } of plan.moves) {
    const key = to.toLowerCase(), other = seen.get(key);
    if (other !== undefined) throw new MigrateRefusal('STACKS_MIGRATE_COLLISION', `${other} and ${from} would both become ${to}`);
    seen.set(key, from);
  }
  const dropped = new Set(plan.drops.map((drop) => drop.file));
  const history: string[] = [];
  for (const file of all) {
    if (dropped.has(file) || SKIP.test(file) || !TEXT.test(file) || !isFile(path.join(root, file))) continue;
    const before = fs.readFileSync(path.join(root, file), 'utf8');
    const moved = file.startsWith(prefix);
    const after = rewriteWorkReferences(moved ? rewriteSiblingLinks(before) : before, (line) => history.push(`${moved ? workTarget(file.slice(prefix.length)) ?? file : file}:${line}`));
    if (after !== before) texts.set(file, after);
  }
  plan.rewrites = [...texts.keys()].sort();
  const kept = all.filter((file) => /^db\/migrations\//u.test(file) && isFile(path.join(root, file)) && fs.readFileSync(path.join(root, file), 'utf8').includes(LEGACY_WORK_DIR));
  plan.notes = [
    'run starci app sync --execute: the managed .gitignore block must admit the moved files, and .prettierignore and .dockerignore drop the old folder',
    ...(kept.length ? [`${kept.length} landed migration${kept.length === 1 ? '' : 's'} still name${kept.length === 1 ? 's' : ''} the old folder in a comment and stay as they are (a migration is immutable): ${kept.join(', ')}`] : []),
    ...(history.length ? [`${history.length} reference${history.length === 1 ? '' : 's'} to a path that did not move (another repository, or a folder with no place in the new tree) stay${history.length === 1 ? 's' : ''} as history: ${history.join(', ')}`] : []),
    'run the formatter on the rewritten files: a longer path moves the columns of an aligned Markdown table',
    'read the README sections "Repository layout" and "Work": only the paths and the sentences of the scaffold were rewritten',
  ];
  return { plan, texts };
}

/** Applies a plan: rewrites the texts in place, moves every file, drops the files whose facts live elsewhere, and proves each moved file has the bytes it was given. */
export function applyWorkMigration(root: string, plan: WorkPlan, texts: ReadonlyMap<string, string>, git: GitRun): void {
  for (const [file, text] of texts) fs.writeFileSync(path.join(root, file), text);
  const before = new Map(plan.moves.map((move) => [move.to, digest(path.join(root, move.from))] as const));
  const untrackedDrop = new Set(trackedOf(root));
  for (const move of plan.moves) {
    fs.mkdirSync(path.join(root, path.posix.dirname(move.to)), { recursive: true });
    if (move.tracked) git(['mv', move.from, move.to]);
    else fs.renameSync(path.join(root, move.from), path.join(root, move.to));
  }
  for (const { file } of plan.drops) {
    if (untrackedDrop.has(file)) git(['rm', '-q', '-f', '--', file]);
    else fs.rmSync(path.join(root, file));
  }
  const target = new Map(plan.moves.map((move) => [move.from, move.to] as const));
  const staged = [...texts.keys()].map((file) => target.get(file) ?? file);
  // -f: until `starci app sync` renders the new block, the old one still ignores the moved files; every file here is tracked already.
  for (let at = 0; at < staged.length; at += 100) git(['add', '-f', '--', ...staged.slice(at, at + 100)]);
  for (const [file, hash] of before) if (digest(path.join(root, file)) !== hash) throw new MigrateRefusal('STACKS_MIGRATE_CHANGED', `${file} does not hold the bytes it was moved with`);
  removeEmptyFolders(path.join(root, LEGACY_WORK_DIR));
}

/** Removes `dir` and the folders below it that hold nothing; a folder that still holds a file stays. */
function removeEmptyFolders(dir: string): void {
  if (fs.lstatSync(dir, { throwIfNoEntry: false })?.isDirectory() !== true) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) if (entry.isDirectory()) removeEmptyFolders(path.join(dir, entry.name));
  if (fs.readdirSync(dir).length === 0) fs.rmdirSync(dir);
}

/** The plan in words, one line per fact; empty when there is nothing to move. */
export function workPlanLines(plan: WorkPlan): string[] {
  if (!plan.present) return [];
  return [
    ...plan.moves.map((move) => `  ${move.tracked ? 'git mv ' : 'move   '}  ${move.from} -> ${move.to}`),
    ...plan.drops.map((drop) => `  remove   ${drop.file} (${drop.why})`),
    ...plan.rewrites.map((file) => `  rewrite  ${file}`),
    ...plan.notes.map((note) => `  then     ${note}`),
  ];
}
