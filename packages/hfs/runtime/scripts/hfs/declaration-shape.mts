// declaration-shape.mts - the dependency-free hfs.json shape validation used by the HFS slot loader. Semantic checks
// against a loaded manifest remain in slots.mts; this module mirrors modules/schemas/hfs-repo.schema.yaml only.
import { rolePatternProblem } from './db-roles.mjs';
import type { Parsed } from './manifest-shape.mjs';
import { isPlainObject } from '../../engine/plain-object.mjs';
import { APP_KIND, connectionShapeProblems, NAME, PACKAGE_NAME, RUNTIME_KIND, SLOT_ID } from './manifest-shape.mjs';
import { dbFunctionsOk, ddlRenderersOk, receiptPortsOk, sqlPassThroughOk } from './rule-params-shape.mjs';
import { tierDeclarationProblems } from './coverage-tiers.mjs';
import { engineOwnedOk } from './engine-owned.mjs';
import { baselineResetOk } from './rules/database-reset.mjs';
import { kindShapeProblems, patternShapeProblems } from './declaration-slots.mjs';
import { byCodeUnit } from '../lib/list.mjs';
import { CONTRACT_KINDS, DEFAULT_CONTRACT } from './contract-kind.mjs';
import { SERVER_TRANSPORTS } from './server-transports.mjs';
import { signUpProblems } from './sign-up.mjs';
import { DECLARABLE_SIDE_KEYS, PROJECT_SIDES, isProjectSide } from './project-sides.mjs';
import { DESKTOP_SIDE, desktopSideProblems, feAppNames } from './desktop-side.mjs';
import { NIVOOS_SIDE, nivoosSideProblems } from './nivoos-side.mjs';
import { DOCS_KEY, docsBlockProblems } from './docs-sites.mjs';
import { DATABASES_KEY, databasesShapeProblems } from './databases.mjs';

/** Shape problems of the optional hfs.json `db` block of an app: the environment variable naming its database, its image, forced RLS and its application role. */
const isStringList = (value: Parsed) => Array.isArray(value) && value.every((entry: Parsed) => typeof entry === 'string' && entry.trim());

/** One db.destructiveRulings entry on a migration's destructive DDL: the exact file, the exact objects, the reason and the date it was accepted. */
const isDestructiveRuling = (ruling: Parsed): boolean => isPlainObject(ruling)
  && typeof ruling.migration === 'string' && /^db\/migrations\/(?:(?!archive\/)[a-z0-9][a-z0-9-]*\/)?\d{14}_[a-z0-9_-]+\.sql$/.test(ruling.migration)
  && isStringList(ruling.objects) && ruling.objects.length > 0
  && typeof ruling.reason === 'string' && ruling.reason.trim() !== ''
  && typeof ruling.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(ruling.date)
  && Object.keys(ruling).every((key) => ['migration', 'objects', 'reason', 'date'].includes(key));

function dbBlockProblems(block: Parsed): string[] {
  if (block === undefined) return [];
  if (!isPlainObject(block)) return ['db must be an object'];
  const bad: string[] = [];
  for (const key of Object.keys(block)) if (!['urlEnv', 'image', 'forceRls', 'forceRlsExemptions', 'appRole', 'rolePattern', 'scopeSettings', 'scopeColumns', 'scopeRoles', 'baselineReset', 'destructiveRulings', 'singulars', 'keyExceptions', 'sharedSchemas'].includes(key)) bad.push(`db has unknown key ${key}`);
  if (block.urlEnv !== undefined && (typeof block.urlEnv !== 'string' || !/^[A-Z][A-Z0-9_]*$/.test(block.urlEnv))) bad.push('db.urlEnv must name an UPPER_CASE environment variable');
  if (block.image !== undefined && (typeof block.image !== 'string' || !/@sha256:[0-9a-f]{64}$/.test(block.image))) bad.push('db.image must be a digest-pinned image reference');
  if (block.forceRls !== undefined && !isStringList(block.forceRls)) bad.push('db.forceRls must be a list of strings');
  if (block.rolePattern !== undefined) { const problem = rolePatternProblem(block.rolePattern); if (problem !== null) bad.push(problem); }
  if (block.appRole !== undefined) bad.push('db.appRole moved: the roles of a database are databases.<name>.roles (default <name>_owner, _migrator, _app, _readonly); an app that still runs as app_be declares databases.<name>.roles.app: "app_be" until it renames');
  if (block.scopeSettings !== undefined && !(isStringList(block.scopeSettings) && block.scopeSettings.every((setting: string) => /^[a-z_][a-z0-9_]*(\.[a-z_][a-z0-9_]*)+$/.test(setting) && !setting.startsWith('request.jwt.')))) bad.push('db.scopeSettings must list custom transaction settings the app sets per request, each a dotted lower-case name such as app.workspace_id (never request.jwt.*)');
  if (block.scopeColumns !== undefined && !(isStringList(block.scopeColumns) && block.scopeColumns.length > 0 && block.scopeColumns.every((column: string) => /^[a-z_][a-z0-9_]*$/.test(column)))) bad.push('db.scopeColumns must list the owning column names a scope policy compares (default workspace_id)');
  if (block.scopeRoles !== undefined && !(Array.isArray(block.scopeRoles) && block.scopeRoles.length > 0 && block.scopeRoles.every((entry: Parsed) => isPlainObject(entry) && typeof entry.role === 'string' && /^[a-z][a-z0-9_]*$/.test(entry.role) && typeof entry.reason === 'string' && entry.reason.trim() !== '' && Object.keys(entry).every((key) => key === 'role' || key === 'reason')))) bad.push('db.scopeRoles must be a list of { role, reason } naming the NOLOGIN roles whose policies may read a db.scopeSettings setting');
  if (block.scopeSettings !== undefined && !(Array.isArray(block.scopeRoles) && block.scopeRoles.length > 0)) bad.push('db.scopeSettings needs db.scopeRoles: a declared setting counts only in policies of declared scope roles');
  if (block.baselineReset !== undefined && !baselineResetOk(block.baselineReset)) bad.push('db.baselineReset must be { baseline (db/migrations/<database>/<ts14>_<name>.sql), ruling (the reset id), date (YYYY-MM-DD), reason } declaring the one baseline that replaces the whole older migration history, or a list of them, at most one for each database folder');
  if (block.forceRlsExemptions !== undefined && !Array.isArray(block.forceRlsExemptions)) bad.push('db.forceRlsExemptions must be a list of { table, reason }');
  if (block.singulars !== undefined && !(isPlainObject(block.singulars) && Object.entries(block.singulars).every(([plural, single]) => /^[a-z][a-z0-9_]*$/.test(plural) && typeof single === 'string' && /^[a-z][a-z0-9_]*$/.test(single)))) bad.push('db.singulars must map a lower-case plural table name or word to its singular ({ "people": "person" }), the irregular nouns of the foreign key names (R431)');
  if (block.keyExceptions !== undefined && !(Array.isArray(block.keyExceptions) && block.keyExceptions.every((entry: Parsed) => isPlainObject(entry) && typeof entry.table === 'string' && /^(?:[a-z_][a-z0-9_]*\.)?[a-z_][a-z0-9_]*$/.test(entry.table) && typeof entry.reason === 'string' && entry.reason.trim() !== '' && Object.keys(entry).every((key) => key === 'table' || key === 'reason')))) bad.push('db.keyExceptions must be a list of { table, reason } naming each table whose primary key and foreign key names are not judged (R431), with why');
  if (block.sharedSchemas !== undefined && !(isStringList(block.sharedSchemas) && block.sharedSchemas.every((schema: string) => /^[a-z_][a-z0-9_]*$/.test(schema)))) bad.push('db.sharedSchemas must list lower-case schema names that belong to no database (schemas the superuser bootstrap makes for every database, beside the built-in auth, storage, extensions, pg_catalog and information_schema; a module migration never creates one), which R459 and R460 never judge');
  if (block.destructiveRulings !== undefined && !(Array.isArray(block.destructiveRulings) && block.destructiveRulings.every(isDestructiveRuling))) bad.push('db.destructiveRulings must be a list of { migration, objects, reason, date } naming one db/migrations file, the objects it destroys, why and the date it was accepted (YYYY-MM-DD)');
  return bad;
}

/** The keys of one app entry: its folder name and kind, and for a client cli the npm package it is published as, the command it installs and whether it ships one bundled file. */
const APP_KEYS = ['name', 'kind', 'contract', 'transports', 'package', 'bin', 'bundle', 'archiveServer', 'boot', 'signIn', 'audience'];

const validServerTransports = (transports: Parsed): boolean => Array.isArray(transports)
  && transports.length > 0
  && transports.every((entry: Parsed) => typeof entry === 'string' && (SERVER_TRANSPORTS as readonly string[]).includes(entry))
  && new Set(transports).size === transports.length;

const supportsContract = (app: Parsed): boolean => app.kind === 'api'
  || (app.kind === 'server' && Array.isArray(app.transports) && app.transports.some((entry: Parsed) => entry === 'http' || entry === 'graphql'));

/** Shape problems of a next app's reader (contexts/ui/words/audience.yaml): `audience` is business or technical. A concept the audit reads; no check reads the copy. */
function contentShapeProblems(app: Parsed, at: string, side: Parsed): string[] {
  if (app.audience === undefined) return [];
  if (side !== 'fe' || app.kind !== 'next') return [`${at}.audience is declared by a next app of fe only`];
  return app.audience === 'business' || app.audience === 'technical' ? [] : [`${at}.audience is business or technical (contexts/ui/words/audience.yaml)`];
}

/** Shape problems of one app's `boot` (R448): the back-end module file the check composes, the export that is its root (or the factory that returns it) and the stub env it runs with. */
function bootShapeProblems(boot: Parsed, at: string, side: Parsed): string[] {
  if (side !== 'be') return [`${at}.boot is declared by an app of be only`];
  if (!isPlainObject(boot) || Object.keys(boot).some((key: string) => !['module', 'export', 'factory', 'env', 'timeoutMs'].includes(key))) return [`${at}.boot must be { module?, export?, factory?, env?, timeoutMs? }`];
  const bad: string[] = [];
  if (boot.module !== undefined && !(typeof boot.module === 'string' && /^[\w@.-]+(?:\/[\w@.-]+)*\.ts$/u.test(boot.module) && !boot.module.split('/').includes('..'))) bad.push(`${at}.boot.module must be a .ts file path relative to be/ (absent: apps/<name>/src/app.module.ts)`);
  for (const key of ['export', 'factory']) if (boot[key] !== undefined && !(typeof boot[key] === 'string' && /^[A-Za-z_$][\w$]*$/u.test(boot[key]))) bad.push(`${at}.boot.${key} must name an export of the module`);
  if (boot.timeoutMs !== undefined && !(Number.isInteger(boot.timeoutMs) && boot.timeoutMs >= 1000 && boot.timeoutMs <= 300000)) bad.push(`${at}.boot.timeoutMs must be a whole number of milliseconds from 1000 to 300000 (absent: 15000): the time the composition may take`);
  if (boot.export !== undefined && boot.factory !== undefined) bad.push(`${at}.boot declares export and factory: the root is one or the other`);
  if (boot.env !== undefined && !(isPlainObject(boot.env) && Object.entries(boot.env).every(([name, value]) => /^[A-Z][A-Z0-9_]*$/u.test(name) && typeof value === 'string' && value.length <= 200 && !/[\r\n]/u.test(value)))) bad.push(`${at}.boot.env must map UPPER_CASE variable names to short single-line stub values (they are committed: never a secret)`);
  return bad;
}

function appShapeProblems(apps: Parsed, at: Parsed, side: Parsed, names: Parsed): string[] {
  const bad: string[] = [];
  if (!Array.isArray(apps) || !apps.length) {
    bad.push(`${at}.apps must list every ${side}/apps/<name> with its kind`);
    return bad;
  }
  apps.forEach((app, index) => {
    if (!isPlainObject(app) || !NAME.test(String(app.name)) || !NAME.test(String(app.kind)) || Object.keys(app).some((key: Parsed) => !APP_KEYS.includes(key))) bad.push(`${at}.apps[${index}] must be {name, kind} (an api app of be may add contract; a server app of be adds transports and may add contract; a client cli adds package and bin, and may add bundle or archiveServer)`);
    else if (side === 'be' && app.kind === 'server' && !validServerTransports(app.transports)) bad.push(`${at}.apps[${index}].transports is required on a server app of be as a non-empty unique list of ${SERVER_TRANSPORTS.join(', ')}`);
    else if (app.transports !== undefined && (side !== 'be' || app.kind !== 'server')) bad.push(`${at}.apps[${index}].transports is declared by a server app of be only`);
    else if (app.contract !== undefined && (side !== 'be' || !supportsContract(app) || !CONTRACT_KINDS.includes(app.contract))) bad.push(`${at}.apps[${index}].contract is declared by an api app or an http/graphql server app of be only, as ${CONTRACT_KINDS.join(' or ')} (absent: ${DEFAULT_CONTRACT})`);
    else if (app.signIn !== undefined && (side !== 'fe' || app.kind !== 'next' || app.signIn !== true)) bad.push(`${at}.apps[${index}].signIn is declared true by a next app of fe only (the app that serves sign-in)`);
    else if (app.package !== undefined && !(typeof app.package === 'string' && app.package.length <= 214 && PACKAGE_NAME.test(app.package))) bad.push(`${at}.apps[${index}].package must be an npm package name`);
    else if (app.bin !== undefined && !(typeof app.bin === 'string' && NAME.test(app.bin))) bad.push(`${at}.apps[${index}].bin must be a command name`);
    else if (app.bundle !== undefined && (side !== 'be' || app.kind !== 'client-cli' || app.bundle !== true)) bad.push(`${at}.apps[${index}].bundle is declared true by a client cli of be only (its package ships one bundled file)`);
    else if (app.archiveServer !== undefined && (side !== 'be' || app.kind !== 'client-cli' || app.bundle !== undefined || typeof app.archiveServer !== 'string' || !NAME.test(app.archiveServer))) bad.push(`${at}.apps[${index}].archiveServer names the HTTP app distributing a private client cli of be without bundle`);
    else if (app.boot !== undefined && bootShapeProblems(app.boot, `${at}.apps[${index}]`, side).length > 0) bad.push(...bootShapeProblems(app.boot, `${at}.apps[${index}]`, side));
    else if (contentShapeProblems(app, `${at}.apps[${index}]`, side).length > 0) bad.push(...contentShapeProblems(app, `${at}.apps[${index}]`, side));
    else if (names.has(app.name)) bad.push(`app ${app.name} is declared twice (${names.get(app.name)} and ${side})`);
    else names.set(app.name, side);
  });
  if (side === 'fe' && apps.filter((app: Parsed) => isPlainObject(app) && app.signIn === true).length > 1) bad.push(`${at}.apps mark more than one app signIn: the sign-in app is one`);
  return bad;
}

function connectionProblems(side: Parsed, value: Parsed): string[] {
  const bad: string[] = [];
  if (side !== 'be') {
    bad.push('connections belong to the be side');
    return bad;
  }
  const list = Array.isArray(value.connections) ? value.connections : null;
  const shape = connectionShapeProblems(list, value.apps);
  if (shape.length) {
    bad.push(...shape);
    return bad;
  }
  if (new Set(list.map((connection: Parsed) => connection.name)).size !== list.length) bad.push('connections names must be unique');
  for (const a of list) for (const b of list) if (a !== b && `${b.envPrefix}_`.startsWith(`${a.envPrefix}_`)) bad.push(`connections ${a.name} and ${b.name} share env keys (${a.envPrefix}_ covers ${b.envPrefix}_)`);
  return bad;
}

/** Whether a declared list is present but not a list of distinct entries that all satisfy `valid`. */
const isBadUniqueList = (list: Parsed, valid: Parsed) => list !== undefined && (!Array.isArray(list) || !list.every((entry: Parsed) => valid(entry)) || new Set(list).size !== list.length);

function validExtraPackage(entry: Parsed) {
  return isPlainObject(entry) && Object.keys(entry).every(key => key === 'name' || key === 'reason')
    && typeof entry.name === 'string' && entry.name.length <= 214 && PACKAGE_NAME.test(entry.name)
    && typeof entry.reason === 'string' && entry.reason.trim().length > 0;
}

function extraPackageProblems(side: Parsed, entries: Parsed): string[] {
  if (entries === undefined) return [];
  if (side !== 'fe') return ['extraPackages belong to the fe side'];
  if (!Array.isArray(entries) || !entries.every(validExtraPackage)) return ['sides.fe.extraPackages must be a list of {name, reason} with a package name and a nonempty reason'];
  return [];
}

function grammarProblems(side: Parsed, grammar: Parsed): string[] {
  if (grammar === undefined) return [];
  if (side !== 'fe') return ['grammar belongs to the fe side'];
  return typeof grammar === 'string' && NAME.test(grammar) ? [] : ['sides.fe.grammar must name a Grammar family'];
}

function declarationSideProblems(side: Parsed, value: Parsed, names: Parsed): string[] {
  const bad: string[] = [];
  const at = `sides.${side}`;
  if (!isPlainObject(value)) return [`${at} must be an object`];
  for (const key of Object.keys(value)) if (!['apps', 'optionalSlots', 'patterns', 'kinds', 'connections', 'reads', 'extraPackages', 'grammar', 'backing', 'dbFunctions', 'sqlPassThrough', 'engineOwned', 'ddlRenderers', 'receiptPorts', 'coverageTiers', 'signUp'].includes(key)) bad.push(`${at} has unknown key ${key}`);
  // Which measured module is held to which coverage tier (contexts/code/be/test/tier.yaml): the app's own declaration, the numbers the canon's.
  if (value.coverageTiers !== undefined) bad.push(...(side === 'be' ? tierDeclarationProblems(value.coverageTiers) : [`${at}.coverageTiers belongs to the be side`]));
  // How a person signs up with email and password (contexts/code/be/api-auth/sign-up.yaml).
  bad.push(...signUpProblems(side, value.signUp));
  if (value.dbFunctions !== undefined && (side !== 'be' || !dbFunctionsOk(value.dbFunctions, { bare: true }))) bad.push(`${at}.dbFunctions belongs to the be side and lists {name, reason} database functions, each schema-qualified (schema.name, never pg_catalog) or a bare pg built-in of the canon's list, with unique names`);
  if (value.sqlPassThrough !== undefined && (side !== 'be' || !sqlPassThroughOk(value.sqlPassThrough))) bad.push(`${at}.sqlPassThrough belongs to the be side and lists {file, reason} files relative to the side folder, forward slashes, unique, each with the reason its SQL text is not the app's own`);
  if (value.receiptPorts !== undefined && (side !== 'be' || !receiptPortsOk(value.receiptPorts))) bad.push(`${at}.receiptPorts belongs to the be side and lists {class, method, repeat, reason} or {class, method, many: true, reason}: a class of the app, its method that records a delivery once, the answer it gives a repeat ("false" or "undefined"), or many: true for a delivery of several events whose method answers the new ones (no repeat then), and the reason, each class and method once (R263)`);
  if (value.ddlRenderers !== undefined && (side !== 'be' || !ddlRenderersOk(value.ddlRenderers))) bad.push(`${at}.ddlRenderers belongs to the be side and lists {path, reason} files of a root package (packages/<name>/..., relative to the app root, forward slashes, a * only in the file name), unique, each with the reason it renders DDL text that a cli command writes as a new migration`);
  if (value.engineOwned !== undefined && (side !== 'be' || !engineOwnedOk(value.engineOwned))) bad.push(`${at}.engineOwned belongs to the be side and is { capability (kebab-case folder), tables (snake_case, unique), partitionsOf (one of tables), views (a prefix pattern such as v_*), manifest (a relative .json path below the app root) }`);
  bad.push(...appShapeProblems(value.apps, at, side, names));
  if (isBadUniqueList(value.optionalSlots, (slot: Parsed) => SLOT_ID.test(String(slot)))) bad.push(`${at}.optionalSlots must be a unique list of slot ids`);
  if (value.backing !== undefined && side !== 'be') bad.push('backing belongs to the be side');
  else if (isBadUniqueList(value.backing, (name: Parsed) => NAME.test(String(name)))) bad.push(`${at}.backing must be a unique list of backing service names`);
  bad.push(...patternShapeProblems(value, at, NAME), ...kindShapeProblems(value, at, NAME));
  if (isBadUniqueList(value.reads, (read: Parsed) => typeof read === 'string' && read.length > 0)) bad.push(`${at}.reads must be a unique list of paths`);
  if (value.connections !== undefined) bad.push(...connectionProblems(side, value));
  bad.push(...extraPackageProblems(side, value.extraPackages), ...grammarProblems(side, value.grammar));
  return bad;
}

/** Front-end error reporting remains optional. */
function observeBlockProblems(observe: Parsed): string[] {
  if (observe === undefined) return [];
  if (!isPlainObject(observe)) return ['observe must be an object'];
  const bad: string[] = [];
  for (const key of Object.keys(observe)) if (key !== 'reporter') bad.push(`observe has unknown key ${key}`);
  if (observe.reporter !== undefined && (typeof observe.reporter !== 'string' || !observe.reporter.trim())) bad.push('observe.reporter must name the optional error reporter');
  return bad;
}

/** A package folder of `publishes`: repository-relative, forward slashes, no `..`, no leading slash. */
const PUBLISH_FOLDER = /^(?!\/)(?!.*\.\.)(?!.*\\)[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*$/u;

/** The workspace packages an app puts on the local registry (`starci npm publish-local`): a non-empty unique list of package folders. */
function publishesProblems(publishes: Parsed): string[] {
  if (publishes === undefined) return [];
  if (!Array.isArray(publishes) || publishes.length === 0 || !publishes.every((entry: Parsed) => typeof entry === 'string' && PUBLISH_FOLDER.test(entry)) || new Set(publishes).size !== publishes.length) return ['publishes must be a non-empty unique list of workspace package folders relative to the app root (for example "packages/nivoos-sdk"), the packages `starci npm publish-local` puts on the local registry'];
  return [];
}

/**
 * The app's dependency policy (`"deps": { "devAllowsLocalRegistry": true }`): its dev branch, and a lane branch that lands on it, may carry exact
 * local-registry pins of the harness packages and their lockfile entries (`starci app check --push-refs` on such a push accepts DEPS_PIN_UNPUBLISHED,
 * DEPS_LOCAL_REGISTRY_COMMITTED and DEPS_LOCK_INTEGRITY for the local registry; a release, a prod cut and main keep refusing them).
 */
function depsBlockProblems(deps: Parsed): string[] {
  if (deps === undefined) return [];
  if (!isPlainObject(deps)) return ['deps must be an object'];
  const bad: string[] = [];
  for (const key of Object.keys(deps)) if (key !== 'devAllowsLocalRegistry') bad.push(`deps has unknown key ${key}`);
  if (deps.devAllowsLocalRegistry !== undefined && deps.devAllowsLocalRegistry !== true) bad.push('deps.devAllowsLocalRegistry is `true` when the dev branch may carry local-registry pins, and is left out otherwise');
  return bad;
}

const DECLARATION_KEYS = new Set(['hfs', 'kind', 'project', 'db', DATABASES_KEY, 'sides', 'browser', 'observe', 'publishes', 'deps', DOCS_KEY]);
const RUNTIME_DECLARATION_KEYS = new Set(['hfs', 'kind', 'project']);

function productDeclarationProblems(declaration: Parsed, profiles: Parsed): string[] {
  const bad: string[] = [];
  for (const key of Object.keys(declaration)) if (!DECLARATION_KEYS.has(key)) bad.push(key === 'rulePacks' || key === 'checks' ? `unknown key ${key}: a project adds its own laws and checks in its ext/ folder (ext/manifest.json, contexts/lane/lint/own-rules.yaml), never through hfs.json` : `unknown key ${key}`);
  bad.push(...dbBlockProblems(declaration.db), ...observeBlockProblems(declaration.observe), ...publishesProblems(declaration.publishes), ...depsBlockProblems(declaration.deps), ...docsBlockProblems(declaration[DOCS_KEY]));
  if (declaration.browser !== undefined && declaration.browser !== true) bad.push('browser is `true` when the app has a browser journey (slot app.browser), and is left out otherwise');
  if (declaration.kind !== APP_KIND) bad.push(`kind must be ${APP_KIND} (a product is one app repository of the sides it declares) or ${RUNTIME_KIND} (the StarCi runtime repository)`);
  const sides = sidesProblems(declaration.sides);
  if (sides.length) { bad.push(...sides); return bad; }
  const names = new Map();
  for (const side of profiles) if (Object.hasOwn(declaration.sides, side)) bad.push(...declarationSideProblems(side, declaration.sides[side], names));
  const beApps = new Set<string>((Array.isArray(declaration.sides.be?.apps) ? declaration.sides.be.apps : []).filter((app: Parsed) => isPlainObject(app)).map((app: Parsed) => String(app.name)));
  bad.push(...databasesShapeProblems(declaration[DATABASES_KEY], beApps, Object.hasOwn(declaration.sides, 'be'), declaration));
  bad.push(...crossSideReadProblems(declaration.sides));
  return bad;
}

/**
 * contexts/project/shape/project.yaml: `sides` declares a non-empty subset of be, fe and packages; `packages` is the empty object `{}` (the root workspace packages/*).
 * It may also hold `nivoos`, the business packages authored with the nivoos SDK, each at packages/<name>/ (nivoos-side.mts, R436), and `desktop`, the
 * Tauri shell that wraps a front-end app in a native window at desktop/ (desktop-side.mts).
 */
function sidesProblems(sides: Parsed): string[] {
  if (!isPlainObject(sides)) return [`sides must be an object declaring some of ${PROJECT_SIDES.join(', ')}`];
  const keys = Object.keys(sides).sort(byCodeUnit);
  const bad = keys.filter((key) => !DECLARABLE_SIDE_KEYS.includes(key)).map((key) => `sides.${key} is not a side (a project declares some of ${DECLARABLE_SIDE_KEYS.join(', ')})`);
  if (!keys.length) bad.push(`sides is empty: a project declares at least one of ${DECLARABLE_SIDE_KEYS.join(', ')}`);
  if (Object.hasOwn(sides, 'packages') && !(isPlainObject(sides.packages) && Object.keys(sides.packages).length === 0)) bad.push('sides.packages is the empty object {} (it declares the root workspace packages/*)');
  if (Object.hasOwn(sides, NIVOOS_SIDE)) bad.push(...nivoosSideProblems(sides[NIVOOS_SIDE]));
  if (Object.hasOwn(sides, DESKTOP_SIDE)) bad.push(...desktopSideProblems(sides[DESKTOP_SIDE], Object.hasOwn(sides, 'fe') ? feAppNames(sides) : []));
  return bad;
}

/** A side reads only a declared side: a `reads` path below be/ or fe/ names a side hfs.json declares. */
function crossSideReadProblems(sides: Parsed): string[] {
  const bad: string[] = [];
  for (const side of ['be', 'fe']) {
    const reads = Array.isArray(sides[side]?.reads) ? sides[side].reads : [];
    for (const read of reads) {
      const head = typeof read === 'string' ? read.split('/')[0] : '';
      if (head !== side && isProjectSide(head) && !Object.hasOwn(sides, head)) bad.push(`sides.${side}.reads names ${read}, but the project does not declare the ${head} side`);
    }
  }
  return bad;
}

/** Shape problems of a parsed hfs.json, in the words of modules/schemas/hfs-repo.schema.yaml. */
export function declarationShapeProblems(declaration: Parsed, profiles: Parsed): string[] {
  const bad: string[] = [];
  if (!isPlainObject(declaration)) return ['hfs.json is not an object'];
  if (!(Number.isInteger(declaration.hfs) && declaration.hfs >= 1)) bad.push('hfs must be the pinned manifest major (an integer, 1 or more)');
  if (!NAME.test(String(declaration.project))) bad.push('project must be a project name');
  if (declaration.kind === RUNTIME_KIND) {
    for (const key of Object.keys(declaration)) if (!RUNTIME_DECLARATION_KEYS.has(key)) bad.push(`unknown key ${key} (a runtime declaration is {hfs, kind, project})`);
    return bad;
  }
  bad.push(...productDeclarationProblems(declaration, profiles));
  return bad;
}
