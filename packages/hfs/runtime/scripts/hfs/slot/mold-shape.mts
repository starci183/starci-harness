// mold-shape.mts - the shape of the `molds` a slot declares (tree/mold.mts reads them).
import { isPlainObject } from '../../../engine/plain-object.mjs';
import { stringList } from '../../lib/list.mjs';

type Parsed = import('./manifest-shape.mjs').Parsed;
const isText = (value: Parsed): boolean => typeof value === 'string' && value.length > 0;
const isTexts = (value: Parsed): boolean => stringList(value) && value.length > 0;
const isMap = (value: Parsed, keys: readonly string[]): boolean => isPlainObject(value) && Object.keys(value).length > 0 && Object.keys(value).every(key => keys.includes(key));
const isName = (value: Parsed): boolean => isMap(value, ['name', 'from']) && isText(value.name) && (isText(value.from) || isTexts(value.from));
const isNames = (value: Parsed): boolean => (Array.isArray(value) ? value.length > 0 && value.every(isName) : isName(value));
const isListOfLists = (value: Parsed): boolean => Array.isArray(value) && value.length > 0 && value.every(isTexts);
const isTextMap = (value: Parsed): boolean => isPlainObject(value) && Object.keys(value).length > 0 && Object.values(value).every(isText);

/** What each field of a mold holds, and the words that say it. */
const FIELDS: Readonly<Record<string, readonly [(value: Parsed) => boolean, string]>> = {
  file: [value => isText(value) || isTexts(value), 'a file name of the slot, or a list of them'],
  rule: [isText, 'one of the rules of the slot'],
  class: [isText, 'a class name'],
  extends: [isNames, '{name, from}, or a list of them'],
  implements: [isNames, '{name, from}, or a list of them'],
  decorator: [value => isMap(value, ['oneOf', 'from']) && isTexts(value.oneOf) && isText(value.from), '{oneOf, from}'],
  override: [isTexts, 'a list of member names'],
  require: [isTexts, 'a list of member names'],
  forbid: [isTexts, 'a list of member names'],
  extra: [value => value === 'none' || value === 'any' || (isMap(value, ['public']) && stringList(value.public)), 'none, any or {public: [patterns]}'],
  inject: [value => isMap(value, ['must', 'pairs']) && (value.must === undefined || isTexts(value.must)) && (value.pairs === undefined || isTextMap(value.pairs)), '{must, pairs}'],
  imports: [value => isMap(value, ['must', 'forbid']) && (value.must === undefined || isListOfLists(value.must)) && (value.forbid === undefined || isTexts(value.forbid)), '{must: lists of modules, forbid: modules}'],
  beside: [isListOfLists, 'a list of lists of file names'],
  export: [isTexts, 'a list of exported names'],
  directive: [value => isTextMap(value) && Object.values(value).every(item => item === 'must' || item === 'forbid'), 'a map of directives to must or forbid'],
};

/** The problems of the `molds` of a slot, each as one line. */
export const moldProblems = (slot: Parsed, at: string): string[] => {
  if (slot.molds === undefined) return [];
  if (!Array.isArray(slot.molds) || slot.molds.length === 0) return [`${at}: molds is a list of molds`];
  return slot.molds.flatMap((mold: Parsed, index: number) => {
    const where = `${at}: mold ${isPlainObject(mold) && isText(mold.file) ? String(mold.file) : String(index + 1)}`;
    if (!isPlainObject(mold)) return [`${where} is not a map`];
    const bad = Object.entries(mold).flatMap(([key, value]) => {
      const field = Object.hasOwn(FIELDS, key) ? FIELDS[key] : undefined;
      if (!field) return [`${where}: unknown field ${key}`];
      return field[0](value) ? [] : [`${where}: ${key} is ${field[1]}`];
    });
    for (const key of ['file', 'rule']) if (!Object.hasOwn(mold, key)) bad.push(`${where}: ${key} is missing`);
    if (isText(mold.rule) && !(slot.rules ?? []).includes(mold.rule)) bad.push(`${where}: rule ${String(mold.rule)} is none of the rules of the slot`);
    return bad;
  });
};
