// param-names.mts - the one shape of `ruleParams.be.paramNames` of packages/hfs/catalog/slot (`be-raw-inject` injected-param-name): a non-empty list of unique
// entries `{type | typeSuffix, names, nameSuffix?}`. The loader of scripts/hfs/slots.mts calls it; the schema (modules/schemas/hfs-slots.schema.yaml)
// states the same shape.
import type { Parsed } from './manifest-shape.mjs';
import { isPlainObject } from '../../engine/plain-object.mjs';

const UPPER = /^[A-Z][A-Za-z0-9]*$/u;
const LOWER = /^[a-z][A-Za-z0-9]*$/u;

const entryOk = (e: Parsed) => isPlainObject(e) && ((e.type === undefined) !== (e.typeSuffix === undefined)) && UPPER.test(String(e.type ?? e.typeSuffix))
  && Array.isArray(e.names) && e.names.length > 0 && new Set(e.names).size === e.names.length && e.names.every((n: Parsed) => LOWER.test(String(n)))
  && (e.nameSuffix === undefined || UPPER.test(String(e.nameSuffix))) && Object.keys(e).every((k: Parsed) => ['type', 'typeSuffix', 'names', 'nameSuffix'].includes(k));

/** True when `list` is a well-formed paramNames table. */
export function paramNamesOk(list: Parsed) {
  if (!Array.isArray(list) || list.length === 0 || !list.every(entryOk)) return false;
  const keys = list.map((e: Parsed) => (e.type !== undefined ? `type:${e.type}` : `typeSuffix:${e.typeSuffix}`));
  return new Set(keys).size === keys.length;
}
