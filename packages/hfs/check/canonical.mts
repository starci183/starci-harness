// canonical.mts - one spelling of a value and one order of findings, whatever host, locale or input order they came from.
import type { Finding } from './types.mjs';

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value !== null && typeof value === 'object') {
    const source = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(source).sort(compare)) if (source[key] !== undefined) out[key] = sortKeys(source[key]);
    return out;
  }
  return value;
}

/** `value` as JSON with every object's keys sorted and undefined members dropped. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortKeys(value));
}

/** A column's sort key: a number as it is, anything else (a finding may name its column, `session_id`) after every number, by code unit; never NaN. */
const columnOrder = (a: unknown, b: unknown): number => {
  const left = typeof a === 'number' ? a : Number.NaN;
  const right = typeof b === 'number' ? b : Number.NaN;
  if (!Number.isNaN(left) && !Number.isNaN(right)) return left - right;
  if (!Number.isNaN(left)) return -1;
  if (!Number.isNaN(right)) return 1;
  return compare(String(a), String(b));
};

/** Findings sorted by line, column, rule, message, path, then canonical JSON: a total order that depends on no host, locale or input order. */
export function sortFindings(findings: readonly Finding[]): Finding[] {
  return [...findings].sort((a, b) => a.line - b.line || columnOrder(a.column, b.column) || compare(a.rule, b.rule) || compare(a.message, b.message) || compare(a.path, b.path) || compare(canonicalJson(a), canonicalJson(b)));
}
