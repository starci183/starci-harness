// slot-manifest-shape.mts - the product slot manifest's schema-shaped validation.
import type { Parsed } from './manifest-shape.mjs';
import { isPlainObject } from '../../../engine/plain-object.mjs';
import { byCodeUnit } from '../../lib/list.mjs';
import { ruleParamsProblems } from './rule-params-shape.mjs';
import { NAME, SEMVER, slotProblems, tierMapProblems } from './manifest-shape.mjs';

/** A side of an app: the folder of that name holds it. */
export type Side = 'be' | 'fe';
export const PROFILES: readonly Side[] = ['be', 'fe'];
/** Whether `value` names a side of an app. */
export const isSide = (value: unknown): value is Side => (PROFILES as readonly unknown[]).includes(value);
export const APP_SCOPE = 'app';
export const SCOPES: string[] = [APP_SCOPE, ...PROFILES];

/** Shape problems of a parsed manifest. */
function checkCoreManifestFields(m: Parsed, bad: string[]) {
  const allowed = new Set(['version', 'sides', 'appKinds', 'triggerKinds', 'tiers', 'ruleParams', 'crossOwner', 'slots']);
  for (const key of Object.keys(m)) if (!allowed.has(key)) bad.push(`unknown top-level key ${key}`);
  if (!SEMVER.test(String(m.version))) bad.push('version must be MAJOR.MINOR.PATCH');
}

function checkSideShapes(m: Parsed, bad: string[]) {
  if (!isPlainObject(m.sides) || Object.keys(m.sides).sort(byCodeUnit).join() !== PROFILES.join()) bad.push('sides must be a map with exactly be and fe');
  else for (const side of PROFILES) {
    const def = m.sides[side];
    if (!isPlainObject(def) || Object.keys(def).join() !== 'reads' || !Array.isArray(def.reads) || !def.reads.every((r: Parsed) => typeof r === 'string' && /^[a-z][a-z0-9-]*\/([^/]+\/)+$/.test(r)) || new Set(def.reads).size !== def.reads.length) bad.push(`sides.${side} must be {reads: [unique <owner>/<dir>/ paths]}`);
  }
}

function checkTriggerKinds(m: Parsed, bad: string[]) {
  if (m.triggerKinds !== undefined && (!Array.isArray(m.triggerKinds) || !m.triggerKinds.length || !m.triggerKinds.every((k: Parsed) => NAME.test(String(k))) || new Set(m.triggerKinds).size !== m.triggerKinds.length)) bad.push('triggerKinds must be a non-empty list of unique names');
}

function checkProfileMaps(m: Parsed, bad: string[]) {
  for (const key of ['appKinds', 'tiers']) {
    if (!isPlainObject(m[key])) { bad.push(`${key} must be a map with be and fe`); continue; }
    for (const extra of Object.keys(m[key])) if (!isSide(extra) && !(key === 'tiers' && extra === COMPONENT_LIBRARY)) bad.push(`${key}.${extra} is not a profile`);
    for (const profile of PROFILES) if (!(profile in m[key])) bad.push(`${key}.${profile} is missing`);
  }
}

/** The tier matrix of a component library (packages/grammar), beside the be and fe profiles: tiers.grammar. */
const COMPONENT_LIBRARY = 'grammar';

function checkComponentLibraryTiers(m: Parsed, bad: string[]) {
  const tiers = m.tiers?.[COMPONENT_LIBRARY];
  if (tiers === undefined) return;
  bad.push(...tierMapProblems(COMPONENT_LIBRARY, tiers));
  if (!isPlainObject(tiers)) return;
  for (const [tier, def] of Object.entries(tiers)) for (const target of (def as Parsed)?.mayImport ?? []) if (!(target in tiers)) bad.push(`tiers.${COMPONENT_LIBRARY}.${tier}.mayImport names ${target}, which is not a ${COMPONENT_LIBRARY} tier`);
}

function checkAppKindAndTierShapes(m: Parsed, bad: string[]) {
  for (const profile of PROFILES) {
    const kinds = m.appKinds?.[profile];
    if (kinds !== undefined && (!Array.isArray(kinds) || !kinds.length || !kinds.every((k: Parsed) => NAME.test(String(k))) || new Set(kinds).size !== kinds.length)) bad.push(`appKinds.${profile} must be a non-empty list of unique names`);
    const tiers = m.tiers?.[profile];
    if (tiers === undefined) continue;
    bad.push(...tierMapProblems(profile, tiers));
  }
  checkComponentLibraryTiers(m, bad);
}

function checkSlotShapes(m: Parsed, bad: string[]) {
  if (!Array.isArray(m.slots) || !m.slots.length) { bad.push('slots must be a non-empty list'); return false; }
  const logicRoles = Array.isArray(m.ruleParams?.be?.logicRoles) ? m.ruleParams.be.logicRoles : [];
  m.slots.forEach((slot: Parsed, index: number) => bad.push(...slotProblems(slot, index, { appScope: APP_SCOPE, scopes: SCOPES, logicRoles })));
  return true;
}

export function manifestShapeProblems(m: Parsed): string[] {
  const bad: string[] = [];
  if (!isPlainObject(m)) return ['the manifest is not a map'];
  checkCoreManifestFields(m, bad);
  checkSideShapes(m, bad);
  checkTriggerKinds(m, bad);
  checkProfileMaps(m, bad);
  checkAppKindAndTierShapes(m, bad);
  bad.push(...ruleParamsProblems(m));
  if (!checkSlotShapes(m, bad)) return bad;
  return bad;
}
