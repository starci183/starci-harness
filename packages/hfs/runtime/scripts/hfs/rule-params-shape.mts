// rule-params-shape.mts - the shape of `ruleParams` of an app slot manifest (packages/hfs/catalog/slot): the parameters both sides
// share (`common`), the back end's own (`be`) and the front end's overrides (`fe`). Pure: a parsed manifest in, a list of
// problems out, in the words of modules/schemas/hfs-slots.schema.yaml. scripts/hfs/slots.mts (loadSlotManifest) is the reader.
import type { Parsed } from './manifest-shape.mjs';
import { isPlainObject } from '../../engine/plain-object.mjs';
import { paramNamesOk } from './param-names.mjs';
import { kindParamProblems, scenarioProblem } from './declaration-slots.mjs';
import { NAME, namedMapValid, PACKAGE_NAME, roleListProblems, SCHEMA_AUTHORITIES, unitRolesProblems } from './manifest-shape.mjs';
import { byCodeUnit, nonemptyUniqueList } from '../lib/list.mjs';

const PROFILES = ['be', 'fe'];
const BE_OWN = ['infraOwners', 'packageUse', 'eventBus', 'specDoubles', 'paramNames', 'suffixes', 'bannedSuffixes', 'contractShape', 'unitRoles', 'logicRoles', 'valueRoles', 'thinRoles', 'patternScenarios', 'kindPatterns', 'addKinds', 'backing'];
const backingEntryOk = (entry: Parsed) => isPlainObject(entry) && Object.keys(entry).every((key: Parsed) => ['clients', 'images', 'patterns'].includes(key))
  && nonemptyUniqueList(entry.clients, (name: Parsed) => PACKAGE_NAME.test(String(name)))
  && Array.isArray(entry.patterns) && entry.patterns.every((name: Parsed) => NAME.test(String(name))) && new Set(entry.patterns).size === entry.patterns.length
  && nonemptyUniqueList(entry.images, (name: Parsed) => PACKAGE_NAME.test(String(name)));
const FORM_NAMES = new Set(['call', 'new', 'curried', 'object', 'primitive', 'array']);
const blockOk = (v: Parsed) => isPlainObject(v) && Number.isInteger(v.lines) && v.lines >= 2 && Number.isInteger(v.tokens) && v.tokens >= 1 && Object.keys(v).length === 2;
const fileLinesOk = (v: Parsed) => isPlainObject(v) && Number.isInteger(v.soft) && v.soft >= 1 && typeof v.hardGrowth === 'boolean' && Object.keys(v).length === 2;
const SHARED_PARAMS: Record<string, (v: Parsed) => boolean> = {
  fileLines: fileLinesOk,
  duplicateBlock: blockOk,
  functionLines: (v: Parsed) => Number.isInteger(v) && v >= 1,
  featureFiles: (v: Parsed) => Number.isInteger(v) && v >= 1,
};
const sharedParam = (key: Parsed, v: Parsed) => Object.hasOwn(SHARED_PARAMS, key) && (SHARED_PARAMS[key] as (v: Parsed) => boolean)(v);
const sideOk = (side: Parsed, own: string[], extra: string[] = []) => own.every((k: Parsed) => side[k] !== undefined) && Object.entries(side).every(([k, v]: [string, Parsed]) => own.includes(k) || extra.includes(k) || sharedParam(k, v));
const memberMap = (v: Parsed, allowEmpty: Parsed) => isPlainObject(v) && Object.keys(v).length > 0 && Object.values(v).every((list: Parsed) => Array.isArray(list) && (allowEmpty || list.length > 0) && list.every((x: Parsed) => /^[A-Z][A-Za-z0-9]*$/.test(String(x))) && new Set(list).size === list.length);
const roleList = (v: Parsed) => nonemptyUniqueList(v, (role: Parsed) => NAME.test(String(role)));
const formsOk = (v: Parsed) => Array.isArray(v) && v.length > 0 && v.every((x: Parsed) => FORM_NAMES.has(x)) && new Set(v).size === v.length;
const doubleOk = (v: Parsed) => isPlainObject(v) && /^[A-Za-z][A-Za-z0-9]*$/.test(String(v.double)) && formsOk(v.forms);
const regexOk = (v: Parsed) => { try { return typeof v === 'string' && v.length > 0 && Boolean(new RegExp(v)); } catch { return false; } };
const dbExtensionsOk = (value: Parsed) => Array.isArray(value) && value.every((name: Parsed) => typeof name === 'string' && name.length > 0) && new Set(value).size === value.length;
const DB_PARAMS: Record<string, (value: Parsed) => boolean> = { extensions: dbExtensionsOk };
/** True for an absent block or the gallery parameters of `app-gallery-invalid`: the folder of a gallery of screens, the folder of the site, the dev script, a whole port offset, an exact Vite version, the pages folder below the app root and the pattern below the gallery folder that ignores them. */
const GALLERY_KEYS = 'devScript,dir,ignoredShots,pages,portOffset,site,vite';
export const galleryParamsOk = (gallery: Parsed) => gallery === undefined || (isPlainObject(gallery) && Object.keys(gallery).sort().join() === GALLERY_KEYS
  && [gallery.dir, gallery.site, gallery.devScript, gallery.pages, gallery.ignoredShots].every((value: Parsed) => typeof value === 'string' && value.length > 0 && !value.startsWith('/') && !value.split('/').includes('..'))
  && Number.isInteger(gallery.portOffset) && gallery.portOffset >= 2 && gallery.portOffset <= 99 && typeof gallery.vite === 'string' && /^\d+\.\d+\.\d+$/.test(gallery.vite) && gallery.pages.startsWith(`${gallery.dir}/`));
const dbParamsOk = (db: Parsed) => db === undefined || (isPlainObject(db) && Object.entries(db).every(([key, value]: [string, Parsed]) => Object.hasOwn(DB_PARAMS, key) && (DB_PARAMS[key] as (value: Parsed) => boolean)(value)));

function beSpecificProblems(be: Parsed, manifest: Parsed): string[] {
  const bad: string[] = [];
  bad.push(...scenarioProblem(be.patternScenarios), ...kindParamProblems(be, manifest.triggerKinds));
  if (!isPlainObject(be.contractShape) || Object.keys(be.contractShape).length !== 1 || !/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(String(be.contractShape.helper))) bad.push('ruleParams.be.contractShape must be {helper: <identifier>}');
  const owners = be.infraOwners;
  const ownerId = /^(?:(?:platform|integrations)\/[a-z][a-z0-9-]*|slot:be\.[a-z][a-z0-9.-]*)$/;
  if (!isPlainObject(owners) || !Object.keys(owners).length || !Object.entries(owners).every(([key, list]) => key && Array.isArray(list) && list.every((o: Parsed) => ownerId.test(String(o))) && new Set(list).size === list.length)) bad.push('ruleParams.be.infraOwners must map a non-empty specifier to a list of unique platform/<capability>, integrations/<provider> or slot:<be slot id> owners ([] means nowhere)');
  if (!isPlainObject(be.packageUse) || !Object.keys(be.packageUse).length || !Object.entries<Parsed>(be.packageUse).every(([name, entry]) =>
    name.startsWith('@starci/') && PACKAGE_NAME.test(name) && isPlainObject(entry) && Object.keys(entry).every(key => ['drivers', 'runtimeDriversOnly', 'module', 'patterns', 'contracts', 'alternatives', 'also'].includes(key))
    && Array.isArray(entry.drivers) && entry.drivers.every((driver: Parsed) => typeof driver === 'string' && PACKAGE_NAME.test(driver))
    && (entry.module === undefined || /^[A-Z]\w+Module$/u.test(String(entry.module))) && (entry.contracts === undefined || typeof entry.contracts === 'boolean')
    && (entry.also === undefined || /^[A-Z]\w+Module$/u.test(String(entry.also)))
    && (entry.alternatives === undefined || nonemptyUniqueList(entry.alternatives, (id: Parsed) => /^\w+$/u.test(String(id))))
    && (entry.patterns === undefined || nonemptyUniqueList(entry.patterns, (pattern: Parsed) => NAME.test(String(pattern)))))) bad.push('ruleParams.be.packageUse needs StarCi packages with drivers and optional module, patterns or contracts');
  const eventBus = be.eventBus;
  if (!isPlainObject(eventBus) || Object.keys(eventBus).sort(byCodeUnit).join() !== 'classes,imports' || !memberMap(eventBus.imports, true) || !memberMap(eventBus.classes, false)) bad.push('ruleParams.be.eventBus must be {imports: {<module>: [unique PascalCase members]}, classes: {<module>: [non-empty unique PascalCase classes]}}');
  if (!paramNamesOk(be.paramNames)) bad.push('ruleParams.be.paramNames must be a non-empty list of unique {type | typeSuffix, names, nameSuffix?} entries');
  if (!namedMapValid(be.backing, backingEntryOk)) bad.push('ruleParams.be.backing must map a backing service name to {clients: [unique package names], patterns: [unique pattern names], images: [unique image repositories], editions?: [unique known editions]}');
  if (!roleList(be.suffixes)) bad.push('ruleParams.be.suffixes must be a non-empty list of unique kebab-case role suffixes');
  if (!roleList(be.bannedSuffixes)) bad.push('ruleParams.be.bannedSuffixes must be a non-empty list of unique kebab-case suffixes');
  else if (roleList(be.suffixes) && be.suffixes.some((x: Parsed) => be.bannedSuffixes.includes(x))) bad.push('ruleParams.be.suffixes and bannedSuffixes must be disjoint');
  const sd = be.specDoubles;
  if (!isPlainObject(sd) || Object.keys(sd).sort(byCodeUnit).join() !== 'doubles,fallback,kit' || typeof sd.kit !== 'string' || !sd.kit || !Array.isArray(sd.doubles) || !sd.doubles.length || !sd.doubles.every((e: Parsed) => doubleOk(e) && regexOk(e.token) && (e.from === undefined || regexOk(e.from)) && (e.kit === undefined || (typeof e.kit === 'string' && e.kit !== '')) && Object.keys(e).length === 3 + Number(e.from !== undefined) + Number(e.kit !== undefined)) || !doubleOk(sd.fallback) || Object.keys(sd.fallback).length !== 2) bad.push('ruleParams.be.specDoubles must be {kit, doubles: [{token: regex, double, forms, from?: regex, kit?: package}], fallback: {double, forms}} with forms drawn from call, new, curried, object, primitive, array');
  return bad;
}

/** A database function name (`be-persistence-no-raw-sql`): `schema.name` outside pg_catalog, or, where `bare` admits it, a pg built-in named alone. */
const dbFunctionNameOk = (name: Parsed, bare: Parsed) => typeof name === 'string' && (/^[a-z_][a-z0-9_]*\.[a-z_][a-z0-9_]*$/.test(name) ? !name.startsWith('pg_catalog.') : bare && /^[a-z_][a-z0-9_]*$/.test(name));

/**
 * True for an absent list or a list of {name, reason} database functions, names unique and schema-qualified; `bare` also admits
 * a bare name, which only the canon's list (ruleParams.be.dbFunctions) uses, for the pg built-ins its helpers call.
 */
export const dbFunctionsOk = (list: Parsed, { bare = false }: { bare?: boolean } = {}) => list === undefined || (Array.isArray(list) && list.every((entry: Parsed) => isPlainObject(entry) && Object.keys(entry).sort().join() === 'name,reason' && dbFunctionNameOk(entry.name, bare) && typeof entry.reason === 'string' && entry.reason.trim().length > 0) && new Set(list.map((entry: Parsed) => entry.name)).size === list.length);

/**
 * True for an absent list or a list of receipt ports (`be-webhook-scope`), each `{class, method, repeat, reason}` or `{class, method, many: true, reason}`:
 * `class` a class of the app, `method` its method that records a delivery once, `repeat` the answer it gives a repeated delivery (`false`, like
 * the Inbox port's `claim`, or `undefined`, like its `claimRow`); `many: true` instead for a delivery that carries several events, whose method
 * answers the list of the new events only (a repeat answers the empty list, so no `repeat` is given). Each class and method once, and the reason
 * says what the method writes and what makes a delivery a repeat.
 */
export const receiptPortsOk = (list: Parsed) => list === undefined || (Array.isArray(list) && list.length > 0 && list.every((entry: Parsed) => isPlainObject(entry)
  && (Object.keys(entry).sort().join() === 'class,method,reason,repeat' && (entry.repeat === 'false' || entry.repeat === 'undefined')
    || Object.keys(entry).sort().join() === 'class,many,method,reason' && entry.many === true)
  && typeof entry.class === 'string' && /^[A-Z][A-Za-z0-9]*$/.test(entry.class) && typeof entry.method === 'string' && /^[a-z][A-Za-z0-9]*$/.test(entry.method)
  && typeof entry.reason === 'string' && entry.reason.trim().length >= 12)
  && new Set(list.map((entry: Parsed) => `${String(entry.class)}.${String(entry.method)}`)).size === list.length);

/**
 * True for an absent list or a list of {path, reason} DDL renderers (`be-schema-authority`): `path` is a forward-slash path below `packages/` of the app root
 * (no leading slash, no `..`), whose last segment may carry `*`, unique, and the reason says what the renderer renders and where its text is written.
 */
export const ddlRenderersOk = (list: Parsed) => list === undefined || (Array.isArray(list) && list.every((entry: Parsed) => isPlainObject(entry) && Object.keys(entry).sort().join() === 'path,reason' && typeof entry.path === 'string' && /^packages\/[A-Za-z0-9_.-]+(\/[A-Za-z0-9_.-]+)*\/[A-Za-z0-9_.*-]+$/.test(entry.path) && !entry.path.split('/').slice(0, -1).some((segment: string) => segment === '..' || segment.includes('*')) && typeof entry.reason === 'string' && entry.reason.trim().length > 0) && new Set(list.map((entry: Parsed) => entry.path)).size === list.length);

/**
 * True for an absent list or a list of {file, reason} SQL pass-through files (`be-persistence-no-raw-sql`): `file` is a forward-slash path relative to the
 * side folder (no leading slash, no `..`), unique, and the reason names whose text the file passes through.
 */
export const sqlPassThroughOk = (list: Parsed) => list === undefined || (Array.isArray(list) && list.every((entry: Parsed) => isPlainObject(entry) && Object.keys(entry).sort().join() === 'file,reason' && typeof entry.file === 'string' && /^[A-Za-z0-9_.-]+(\/[A-Za-z0-9_.-]+)*$/.test(entry.file) && !entry.file.split('/').includes('..') && typeof entry.reason === 'string' && entry.reason.trim().length > 0) && new Set(list.map((entry: Parsed) => entry.file)).size === list.length);

/** The shape problems of `m.ruleParams`. */
export function ruleParamsProblems(m: Parsed): string[] {
  const bad: string[] = [];
  const rp = m.ruleParams;
  if (!isPlainObject(rp) || Object.keys(rp).some((k: Parsed) => ![...PROFILES, 'common', 'db', 'gallery'].includes(k)) || !isPlainObject(rp.common) || !isPlainObject(rp.be) || (rp.fe !== undefined && !isPlainObject(rp.fe))) return ['ruleParams must be a map with common, be and optionally fe, db and gallery'];
  else {
    // common holds the parameters both sides share; a side may restate one of them (a valid value) as an override, nothing else.
    if (!sideOk(rp.common, []) || !fileLinesOk(rp.common.fileLines) || !blockOk(rp.common.duplicateBlock)) bad.push('ruleParams.common needs fileLines {soft, hardGrowth} and duplicateBlock {lines >= 2, tokens >= 1}; optional functionLines and featureFiles must be positive integers');
    if (!sideOk(rp.be, BE_OWN, ['schemaAuthority', 'dbFunctions', 'sqlPassThrough']) || (rp.be.schemaAuthority !== undefined && !SCHEMA_AUTHORITIES.includes(rp.be.schemaAuthority)) || !dbFunctionsOk(rp.be.dbFunctions, { bare: true }) || !sqlPassThroughOk(rp.be.sqlPassThrough)) bad.push('ruleParams.be needs infraOwners, eventBus, specDoubles, paramNames, suffixes, bannedSuffixes, contractShape {helper}, unitRoles, logicRoles, thinRoles, patternScenarios, kindPatterns, addKinds and backing (shared parameters live in ruleParams.common, a side may override them); optional: schemaAuthority (' + SCHEMA_AUTHORITIES.join(' | ') + '), dbFunctions ([{name, reason}]: a pg built-in bare, every other function schema.name), sqlPassThrough ([{file, reason}]: a file whose SQL text is not written by the app)'); else bad.push(...unitRolesProblems(rp.be), ...roleListProblems(rp.be));
    bad.push(...beSpecificProblems(rp.be, m));
    if (rp.fe !== undefined && !sideOk(rp.fe, [])) bad.push('ruleParams.fe may only restate the shared parameters of ruleParams.common');
    if (!galleryParamsOk(rp.gallery)) bad.push('ruleParams.gallery needs dir, site, devScript, pages (below dir), ignoredShots (non-empty relative paths), portOffset (a whole number from 2 to 99) and vite (an exact version)');
    if (!dbParamsOk(rp.db)) bad.push('ruleParams.db may contain only extensions (a list of unique non-empty extension names)');
  }
  return bad;
}
