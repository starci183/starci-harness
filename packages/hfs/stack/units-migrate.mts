// units-migrate.mts - `starci app stacks migrate`: moves an app from the one-level layout (.starcistacks/<env>/, `environments.<env>` with any
// name) to the two axes of contexts/project/stacks.md PROJECT-STACKS-1 (.starcistacks/<env>/<stack>/, `stacks:` and `environments.<env>/<stack>`).
// Dry by default: it prints the plan (every move, every rewritten file, the GitHub Environments that change name with the secret and variable
// NAMES each must be given again) and changes nothing. With --execute it rewrites the text files first, then moves each folder with `git mv`
// (sealed members move byte-identical: nothing is decrypted, and the run proves each digest unchanged), then stages the result. Nothing else
// reads the old layout: every check and verb refuses it naming this verb (stack-units.mts STACKS_LEGACY_LAYOUT).
//
// It also moves the retired Work folder of an app into .starcistacks/ (work-migrate.mts), planned before anything changes and applied after the units.
//
// The map: `--map <old>=<env>/<stack>` names the unit of an old environment. Stack names are an app's own, so an old name only maps by itself
// when it is unambiguous: dev, staging, production and prod map to their environment with the stack --stack names (default: the app's one stack,
// `app`). Any other old name (control, local) needs --map: stack names are the app's own and never guessed. `--placeholder <stack>` adds a
// `.gitkeep` placeholder <env>/<stack>/ in each environment that holds no such unit.
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { isPlainObject as plain } from '../runtime/engine/plain-object.mjs';
import { parseYaml } from '../runtime/engine/yaml.mjs';
import { RESERVED_STACK_FOLDERS } from '../runtime/scripts/hfs/rules/stacks.mjs';
import { gitIn, MigrateRefusal, type GitRun } from './migrate-git.mjs';
import { applyWorkMigration, planWorkMigration, workPlanLines } from './work-migrate.mjs';
import { ENVIRONMENT_LEVELS, isUnitId, legacyEnvironmentKeys, STACK_NAME, UNIT_ENTRIES, unitSlug } from '../runtime/scripts/lib/stack-units.mjs';

export { MigrateRefusal } from './migrate-git.mjs';

/** The options of one run. */
export interface MigrateOptions {
  /** `<old>` -> `<env>/<stack>`, from --map. */
  maps?: Record<string, string>;
  /** The stack the environment-named old environments (dev, staging, production, prod) move into, from --stack (default `app`). */
  stack?: string;
  /** Stacks to hold a `.gitkeep` placeholder in every environment, from --placeholder. */
  placeholders?: string[];
}

/** One folder move. */
export interface UnitMove { from: string; to: string; sealed: string[] }
/** One GitHub Environment that changes name: the secret and variable names it must be given again (names only, never values). */
export interface EnvironmentRename { unit: string; from: string; to: string; secrets: string[]; vars: string[] }
/** The plan of a migration. */
export interface MigratePlan {
  root: string;
  /** `<old>` -> unit id. */
  map: Record<string, string>;
  /** The stacks the `stacks:` block gains. */
  stacks: string[];
  moves: UnitMove[];
  /** Repository-relative files whose text changes. */
  rewrites: string[];
  placeholders: string[];
  githubEnvironments: EnvironmentRename[];
  /** What the app's owner does after the run, in words. */
  notes: string[];
}

const DECLARATION = '.starcistacks/application-stacks.yaml';
const STACKS = '.starcistacks';
const DEFAULT_STACK = 'app';
/** The old names that are an environment by themselves: each maps to its environment. */
const LEVEL_OF_OLD: Readonly<Record<string, string>> = Object.freeze({ dev: 'dev', staging: 'staging', production: 'prod', prod: 'prod' });
/** Text files the reference rewrite reads (sealed members and lockfiles never). */
const TEXT = /\.(?:ya?ml|json|md|mts|ts|mjs|js|cjs|tsx|sh|txt|tpl|toml|conf|properties|env\.example)$|(?:^|\/)(?:Dockerfile|\.gitignore|\.sops\.yaml|CODEOWNERS)$/u;
const SKIP = /(?:^|\/)(?:node_modules|dist)\/|^\.starcistacks\/cache\/|\.enc(?:\.yaml)?$|package-lock\.json$/u;

const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`);
const isDir = (target: string): boolean => fs.statSync(target, { throwIfNoEntry: false })?.isDirectory() === true;
const filesBelow = (dir: string): string[] => (isDir(dir) ? fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const full = path.join(dir, entry.name);
  return entry.isDirectory() ? filesBelow(full) : entry.isFile() ? [full] : [];
}) : []);
const posix = (root: string, file: string): string => path.relative(root, file).split(path.sep).join('/');
const digest = (file: string): string => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

/** The old environments of the tree: legacy keys of the declaration, then folders that are no environment or that hold unit entries directly. */
function oldEnvironments(root: string, doc: unknown): string[] {
  const names = new Set(legacyEnvironmentKeys(doc));
  const stacks = path.join(root, STACKS);
  for (const entry of isDir(stacks) ? fs.readdirSync(stacks, { withFileTypes: true }) : []) {
    if (!entry.isDirectory() || RESERVED_STACK_FOLDERS.has(entry.name) || entry.name === 'k8s' || entry.name.startsWith('.')) continue;
    if (!(ENVIRONMENT_LEVELS as readonly string[]).includes(entry.name)) { names.add(entry.name); continue; }
    if (fs.readdirSync(path.join(stacks, entry.name)).some((child) => UNIT_ENTRIES.has(child))) names.add(entry.name);
  }
  return [...names];
}

/** The unit each old environment moves to; refuses an old name with no map, a map to no unit id and two old names on one unit. */
function unitMap(olds: readonly string[], options: MigrateOptions): Record<string, string> {
  const stack = options.stack ?? DEFAULT_STACK;
  if (!STACK_NAME.test(stack)) throw new MigrateRefusal('STACKS_MIGRATE_USAGE', `--stack ${stack} is no stack name (lower-case kebab, not infra, runtime, secrets or seeds)`);
  const given = options.maps ?? {};
  for (const [old, unit] of Object.entries(given)) {
    if (!olds.includes(old)) throw new MigrateRefusal('STACKS_MIGRATE_USAGE', `--map ${old}=${unit}: ${old} is no old environment of this app (${olds.join(', ') || 'none'})`);
    if (!isUnitId(unit)) throw new MigrateRefusal('STACKS_MIGRATE_USAGE', `--map ${old}=${unit}: ${unit} is no unit <env>/<stack> with <env> one of ${ENVIRONMENT_LEVELS.join(', ')}`);
  }
  const map: Record<string, string> = {};
  for (const old of olds) {
    const unit = given[old] ?? (LEVEL_OF_OLD[old] !== undefined ? `${LEVEL_OF_OLD[old]}/${stack}` : null);
    if (unit === null) throw new MigrateRefusal('STACKS_MIGRATE_MAP_MISSING', `${old} maps to no unit by itself: name it with --map ${old}=<env>/<stack>`);
    map[old] = unit;
  }
  const seen = new Map<string, string>();
  for (const [old, unit] of Object.entries(map)) {
    const other = seen.get(unit);
    if (other !== undefined) throw new MigrateRefusal('STACKS_MIGRATE_COLLISION', `${other} and ${old} would both become ${unit}: map one elsewhere with --map`);
    seen.set(unit, old);
  }
  return map;
}

/** The declaration with its environments renamed, references rewritten and a `stacks:` block before `environments:`. */
export function rewriteDeclaration(text: string, map: Readonly<Record<string, string>>, stacks: readonly string[], declared: ReadonlySet<string>): string {
  const lines = text.split('\n');
  const start = lines.findIndex((line) => /^environments:\s*(?:#.*)?$/u.test(line));
  if (start >= 0) {
    for (let index = start + 1; index < lines.length && !/^\S/u.test(lines[index] ?? ''); index += 1) {
      const key = /^ {2}(["']?)([^\s"':#]+)\1:(.*)$/u.exec(lines[index] ?? '');
      const unit = key === null ? undefined : map[key[2] as string];
      if (key !== null && unit !== undefined) lines[index] = `  ${unit}:${key[3]}`;
    }
    const missing = stacks.filter((stack) => !declared.has(stack));
    if (missing.length && !lines.some((line) => /^stacks:/u.test(line))) {
      lines.splice(start, 0, '# The stacks of the app (contexts/project/stacks.md PROJECT-STACKS-1): what runs. Each unit below is environments.<env>/<stack>.',
        'stacks:', ...missing.map((stack) => `  ${stack}: {summary: "${stack}: what it runs (written by starci app stacks migrate; say it in words)"}`));
    }
  }
  return rewriteReferences(lines.join('\n'), map);
}

/** Every reference to an old environment rewritten: `.starcistacks/<old>` paths, `environment: <old>` fields and `environments: [<old>, ...]` lists. */
export function rewriteReferences(text: string, map: Readonly<Record<string, string>>): string {
  let next = text;
  for (const [old, unit] of Object.entries(map)) {
    const name = escape(old);
    next = next.replace(new RegExp(String.raw`\.starcistacks/${name}(?=[/"'\s)\]},;:]|$)`, 'gmu'), `.starcistacks/${unit}`);
    next = next.replace(new RegExp(String.raw`\.starcistacks\[/\\\\\]${name}\[/\\\\\]`, 'gu'), `.starcistacks[/\\\\]${unit.replace('/', String.raw`[/\\]`)}[/\\\\]`);
    next = next.replace(new RegExp(String.raw`(\benvironment:\s*)(["']?)${name}\2(?=\s*(?:[,}#\n]|$))`, 'gmu'), `$1$2${unit}$2`);
    next = next.replace(new RegExp(String.raw`(\benvironments:\s*\[[^\]\n]*?)(?<=[\[,\s])${name}(?=\s*[,\]])`, 'gu'), `$1${unit}`);
  }
  return next;
}

// The app's .gitignore rules of one level (a star segment then x, below .starcistacks) made two-level (two star segments then x).
export const rewriteGitignore = (text: string): string => text.replace(/(\.starcistacks\/)\*\/(?!\*)/gu, '$1*/*/');

/** The GitHub Environments that change name: every old environment whose deploy binds one (custody environment), with what it held by name. */
function environmentRenames(doc: Record<string, unknown>, map: Readonly<Record<string, string>>): EnvironmentRename[] {
  const environments = plain(doc.environments) ? doc.environments as Record<string, unknown> : {};
  const ci = plain(doc.ci) ? doc.ci as Record<string, unknown> : {};
  const ciSecrets = Array.isArray(ci.secrets) ? ci.secrets as Array<Record<string, unknown>> : [];
  return Object.entries(map).flatMap(([old, unit]) => {
    const spec = plain(environments[old]) ? environments[old] as Record<string, unknown> : {};
    const deploy = plain(spec.deploy) ? spec.deploy as Record<string, unknown> : null;
    const scoped = ciSecrets.filter((entry) => entry.scope === 'environment' && entry.environment === old).map((entry) => String(entry.name));
    if (deploy === null && !scoped.length) return [];
    if (deploy?.custody === 'ci-key') return [{ unit, from: `repository variable STARCI_DEPLOY_PAUSED_${old.toUpperCase().replaceAll('-', '_')}`, to: `STARCI_DEPLOY_PAUSED_${unitSlug(unit).toUpperCase().replaceAll('-', '_')}`, secrets: [], vars: [] }];
    const swarm = deploy !== null && deploy.kind !== 'k3s';
    const passEnv = swarm && Array.isArray(deploy.passEnv) ? deploy.passEnv.map(String) : [];
    return [{ unit, from: old, to: unitSlug(unit), secrets: [...new Set(['SOPS_AGE_KEY', ...scoped])], vars: swarm ? ['STARCI_DEPLOY_PAUSED', ...passEnv] : [] }];
  });
}

/** The tracked files of the repository (git ls-files), repository-relative posix. */
const trackedFiles = (root: string): string[] => {
  const listed = spawnSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  if (listed.status !== 0) throw new MigrateRefusal('STACKS_MIGRATE_GIT', `git ls-files failed in ${root}: ${String(listed.stderr).trim()}`);
  return String(listed.stdout).split('\0').filter(Boolean);
};

/** The plan of the migration of the app at `root`, and the new text of every file it rewrites; changes nothing. */
export function planUnitsMigration(root: string, options: MigrateOptions = {}): { plan: MigratePlan; texts: Map<string, string> } {
  const declarationFile = path.join(root, DECLARATION);
  if (!fs.existsSync(declarationFile)) throw new MigrateRefusal('STACKS_MIGRATE_USAGE', `${root} has no ${DECLARATION}: run the verb in an app's root`);
  const declarationText = fs.readFileSync(declarationFile, 'utf8');
  const doc = parseYaml(declarationText) as Record<string, unknown>;
  if (!plain(doc)) throw new MigrateRefusal('STACKS_MIGRATE_USAGE', `${DECLARATION} is no YAML mapping`);
  const olds = oldEnvironments(root, doc);
  const map = unitMap(olds, options);
  const declared = new Set(Object.keys(plain(doc.stacks) ? doc.stacks as Record<string, unknown> : {}));
  const stacks = [...new Set(Object.values(map).map((unit) => unit.split('/')[1] as string))];
  const texts = new Map<string, string>();
  if (olds.length) {
    const nextDeclaration = rewriteDeclaration(declarationText, map, stacks, declared);
    if (nextDeclaration !== declarationText) texts.set(DECLARATION, nextDeclaration);
    for (const file of trackedFiles(root)) {
      if (file === DECLARATION || SKIP.test(file) || !TEXT.test(file) || !fs.existsSync(path.join(root, file))) continue;
      const before = fs.readFileSync(path.join(root, file), 'utf8');
      let after = rewriteReferences(before, map);
      if (file === '.gitignore') after = rewriteGitignore(after);
      const environmentFile = /^\.starcistacks\/([^/]+)\/environment\.json$/u.exec(file);
      if (environmentFile !== null && map[environmentFile[1] as string] !== undefined) after = after.replace(/("environment"\s*:\s*")[^"]*(")/u, `$1${map[environmentFile[1] as string]}$2`);
      if (after !== before) texts.set(file, after);
    }
  }
  const moves: UnitMove[] = Object.entries(map).filter(([old]) => isDir(path.join(root, STACKS, old))).map(([old, unit]) => {
    if (isDir(path.join(root, STACKS, unit))) throw new MigrateRefusal('STACKS_MIGRATE_COLLISION', `${STACKS}/${unit} exists already: ${STACKS}/${old} cannot move there`);
    const sealed = filesBelow(path.join(root, STACKS, old)).filter((file) => /\.enc(?:\.yaml)?$/u.test(file)).map((file) => posix(root, file));
    return { from: `${STACKS}/${old}`, to: `${STACKS}/${unit}`, sealed };
  });
  const units = new Set([...Object.values(map), ...Object.keys(plain(doc.environments) ? doc.environments as Record<string, unknown> : {}).filter(isUnitId)]);
  const placeholders = (options.placeholders ?? []).flatMap((stack) => {
    if (!STACK_NAME.test(stack)) throw new MigrateRefusal('STACKS_MIGRATE_USAGE', `--placeholder ${stack} is no stack name`);
    return ENVIRONMENT_LEVELS.map((env) => `${env}/${stack}`).filter((unit) => !units.has(unit) && !isDir(path.join(root, STACKS, unit))).map((unit) => `${STACKS}/${unit}/.gitkeep`);
  });
  const githubEnvironments = environmentRenames(doc, map);
  const notes = olds.length ? [
    `rewrite the summary of each new stacks: entry (${stacks.filter((stack) => !declared.has(stack)).join(', ') || 'none'}) to say what the stack runs`,
    'run starci app sync to render the managed workflows (k3s-deploy.yml, stack-deploy.yml, ci.yml, images.yml) with the environment and stack inputs',
    ...githubEnvironments.filter((rename) => rename.secrets.length).map((rename) => `create the GitHub Environment ${rename.to} (deployment refs v* tags, the same reviewers as ${rename.from}) and set again by name: secrets ${rename.secrets.join(', ')}${rename.vars.length ? `; variables ${rename.vars.join(', ')}` : ''}; then delete ${rename.from}`),
    ...githubEnvironments.filter((rename) => !rename.secrets.length).map((rename) => `rename the ${rename.from} to the repository variable ${rename.to}`),
    'delete the stale decrypted copies under %LOCALAPPDATA%/StarCi/secrets/<project>/<old>/ (they are made again under <env>/<stack>/ on the next open)',
  ] : [];
  return { plan: { root, map, stacks, moves, rewrites: [...texts.keys()].sort(), placeholders, githubEnvironments, notes }, texts };
}

/**
 * Applies a plan: writes the rewritten texts, moves each folder with git mv (through a temporary name when the unit lies inside the old folder,
 * dev -> dev/<stack>), writes the placeholders, stages everything and proves every sealed member byte-identical after its move.
 */
export function applyUnitsMigration(root: string, plan: MigratePlan, texts: ReadonlyMap<string, string>, git: GitRun = gitIn(root)): void {
  const before = new Map(plan.moves.flatMap((move) => move.sealed.map((file) => [file, digest(path.join(root, file))] as const)));
  for (const [file, text] of texts) fs.writeFileSync(path.join(root, file), text);
  // -f: the declaration and the rosters sit below the deny-all custody rule of .gitignore, re-included one by one; every file here is text the run rewrote.
  if (texts.size) git(['add', '-f', '--', ...texts.keys()]);
  for (const move of plan.moves) {
    const inside = move.to.startsWith(`${move.from}/`);
    const from = inside ? `${STACKS}/.migrate-${path.posix.basename(move.from)}` : move.from;
    if (inside) git(['mv', move.from, from]);
    fs.mkdirSync(path.join(root, path.posix.dirname(move.to)), { recursive: true });
    git(['mv', from, move.to]);
  }
  for (const keep of plan.placeholders) {
    fs.mkdirSync(path.join(root, path.posix.dirname(keep)), { recursive: true });
    fs.writeFileSync(path.join(root, keep), '');
  }
  if (plan.placeholders.length) git(['add', '-f', '--', ...plan.placeholders]);
  for (const move of plan.moves) for (const file of move.sealed) {
    const moved = `${move.to}${file.slice(move.from.length)}`;
    if (digest(path.join(root, moved)) !== before.get(file)) throw new MigrateRefusal('STACKS_MIGRATE_SEALED_CHANGED', `${moved} is not byte-identical to ${file} after the move`);
  }
}

/** The plan in words, one line per fact. */
export function planText(plan: MigratePlan, executed: boolean): string {
  if (!Object.keys(plan.map).length && !plan.placeholders.length) return 'stacks migrate: nothing to move; the app is on the <env>/<stack> layout\n';
  return [
    `stacks migrate${executed ? '' : ' (dry run: add --execute to apply)'}:`,
    ...Object.entries(plan.map).map(([old, unit]) => `  map      ${old} -> ${unit}`),
    ...plan.moves.map((move) => `  git mv   ${move.from} -> ${move.to} (${move.sealed.length} sealed member${move.sealed.length === 1 ? '' : 's'}, moved byte-identical)`),
    ...plan.rewrites.map((file) => `  rewrite  ${file}`),
    ...plan.placeholders.map((file) => `  keep     ${file}`),
    ...plan.githubEnvironments.map((rename) => `  github   ${rename.from} -> ${rename.to}${rename.secrets.length ? `: set again secrets ${rename.secrets.join(', ')}` : ''}${rename.vars.length ? `; variables ${rename.vars.join(', ')}` : ''}`),
    ...plan.notes.map((note) => `  then     ${note}`),
    '',
  ].join('\n');
}

/** `starci app stacks migrate [--map <old>=<env>/<stack>]... [--stack <name>] [--placeholder <stack>]... [--execute] [--json]`. */
export function stacksMain(argv: string[], io: { cwd: string; stdout: (text: string) => unknown; stderr: (text: string) => unknown }): number {
  const [action, ...rest] = argv;
  if (action !== 'migrate') { io.stderr('usage: starci app stacks migrate [--map <old>=<env>/<stack>]... [--stack <name>] [--placeholder <stack>]... [--execute] [--json]\n'); return 2; }
  const maps: Record<string, string> = {};
  const placeholders: string[] = [];
  let stack: string | undefined;
  let execute = false, json = false;
  for (let index = 0; index < rest.length; index += 1) {
    const flag = rest[index] as string;
    const value = (): string => {
      const next = rest[index + 1];
      if (next === undefined || next.startsWith('--')) throw new MigrateRefusal('STACKS_MIGRATE_USAGE', `${flag} takes a value`);
      index += 1;
      return next;
    };
    if (flag === '--execute') execute = true;
    else if (flag === '--json') json = true;
    else if (flag === '--stack') stack = value();
    else if (flag === '--placeholder') placeholders.push(value());
    else if (flag === '--map') {
      const pair = value(), at = pair.indexOf('=');
      if (at <= 0) throw new MigrateRefusal('STACKS_MIGRATE_USAGE', `--map ${pair}: write it <old>=<env>/<stack>`);
      maps[pair.slice(0, at)] = pair.slice(at + 1);
    } else throw new MigrateRefusal('STACKS_MIGRATE_USAGE', `stacks migrate takes no ${flag}`);
  }
  const { plan, texts } = planUnitsMigration(io.cwd, { maps, ...(stack === undefined ? {} : { stack }), placeholders });
  // Both halves are planned before either changes a file, so a refusal of the second leaves the app as it was.
  let work = planWorkMigration(io.cwd);
  if (execute) {
    applyUnitsMigration(io.cwd, plan, texts);
    if (texts.size || plan.moves.length) work = planWorkMigration(io.cwd); // the first half rewrote and moved files the second reads
    if (work.plan.present) applyWorkMigration(io.cwd, work.plan, work.texts, gitIn(io.cwd));
  }
  const workLines = workPlanLines(work.plan);
  const unitsMove = Object.keys(plan.map).length > 0 || plan.placeholders.length > 0;
  const human = workLines.length === 0 ? planText(plan, execute)
    : `${unitsMove ? planText(plan, execute) : `stacks migrate${execute ? '' : ' (dry run: add --execute to apply)'}:\n`}${workLines.join('\n')}\n`;
  io.stdout(json ? `${JSON.stringify({ ...plan, work: work.plan, executed: execute }, null, 2)}\n` : human);
  return 0;
}
