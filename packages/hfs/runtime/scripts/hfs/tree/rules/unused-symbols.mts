// unused-symbols.mts - every error code, queue name and enum member the source declares is read by its code. A declaration, a table that lists them, a type and a test read nothing.
import type { Judging, TreeRule } from '../rule.mjs';
import { ERROR_NAME, QUEUE_NAME } from '../read-reads.mjs';
import { isDeclarationName, isTestName } from '../skeleton.mjs';
import type { At, Declaration } from '../skeleton.mjs';

const OUTSIDE = /(?:^|\/)(?:__generated__|_generated|dist|tests?|__tests__|test-support)\//u;
const COPY_FILE = /(?:\.messages|\.catalog)\.[cm]?[jt]s$/u;
const CODE_TABLE = /(?:ErrorCodes|ERROR_CODES)$/u;

/** `member` is null for a constant that is a code or a queue by itself. */
interface Declared { readonly kind: 'error code' | 'enum member' | 'queue constant'; readonly name: string; readonly member: string | null; readonly value: string | number | null; readonly at: At; used: boolean }

const declaredBy = (item: Declaration): Declared[] => {
  if (item.is === 'enum') {
    const kind = item.name.endsWith('ErrorCode') ? 'error code' as const : 'enum member' as const;
    return item.members.map(({ name, value, at }) => ({ kind, name: `${item.name}.${name}`, member: name, value, at, used: false }));
  }
  if (item.is !== 'variable' || item.of !== undefined || !item.value) return [];
  if (item.value.is === 'object' && CODE_TABLE.test(item.name)) {
    return item.value.entries.flatMap(({ name, value, at }) => (name !== null && value.is === 'literal' && typeof value.value === 'string' ? [{ kind: 'error code' as const, name: `${item.name}.${name}`, member: name, value: value.value, at, used: false }] : []));
  }
  const isQueue = QUEUE_NAME.test(item.name);
  if (item.value.is !== 'literal' || typeof item.value.value !== 'string' || !(isQueue || ERROR_NAME.test(item.name))) return [];
  return [{ kind: isQueue ? 'queue constant' : 'error code', name: item.name, member: null, value: item.value.value, at: item.at, used: false }];
};

const isAsked = ({ member, value }: Declared, asked: string | undefined): boolean => member === null || asked === undefined || member === asked || (typeof value === 'number' && String(value) === asked);

const judge = ({ tree, report }: Judging): void => {
  const files = [...tree.sources.values()].filter(({ rel, package: isPackage }) => !isPackage && /(?:^|\/)src\//u.test(rel) && !OUTSIDE.test(rel) && !isTestName(rel) && !isDeclarationName(rel));
  const all = new Map<string, Declared[]>();
  for (const { rel, skeleton } of files) {
    for (const item of skeleton.declarations) {
      const key = `${rel}\0${item.name}`;
      const found = COPY_FILE.test(rel) && item.is === 'variable' && item.value?.is === 'object' ? [] : declaredBy(item);
      if (found.length > 0) all.set(key, [...all.get(key) ?? [], ...found]);
    }
  }
  const texts = new Set<string>();
  for (const { rel, skeleton } of files) {
    for (const text of skeleton.texts ?? []) texts.add(text);
    for (const read of skeleton.reads ?? []) {
      const answer = tree.names.written(rel, read);
      if (answer?.found.is !== 'declared') continue;
      for (const item of all.get(`${answer.found.file}\0${answer.found.name}`) ?? []) if (isAsked(item, answer.rest[0])) item.used = true;
    }
  }
  for (const [key, found] of all) {
    const rel = key.slice(0, key.indexOf('\0'));
    for (const { kind, name, value, at, used } of found) {
      if (used || (kind === 'error code' && typeof value === 'string' && texts.has(value))) continue;
      report('HFS_UNUSED_SYMBOL', rel, at, `${rel} declares unused ${kind} ${name}; remove it or read it in production source (declarations, metadata maps and tests do not count).`);
    }
  }
};

export const UNUSED_SYMBOL_RULES: readonly TreeRule[] = [{ codes: ['HFS_UNUSED_SYMBOL'], sides: ['be', 'fe'], judge }];
