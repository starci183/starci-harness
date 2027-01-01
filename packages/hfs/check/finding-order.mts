// finding-order.mts - the one order of findings, whatever host, locale or input order they came from.
import { byCodeUnit } from '../lint/order.mjs';
import type { Finding } from './types.mjs';

/** A column's place: a number as it is, anything else (a finding may name its column, `session_id`) after every number, by code unit; never NaN. */
const columnOrder = (a: unknown, b: unknown): number => {
  const left = typeof a === 'number' ? a : Number.NaN;
  const right = typeof b === 'number' ? b : Number.NaN;
  if (!Number.isNaN(left) && !Number.isNaN(right)) return left - right;
  if (!Number.isNaN(left)) return -1;
  if (!Number.isNaN(right)) return 1;
  return byCodeUnit(String(a), String(b));
};

/** Findings by line, column, rule, message and path. */
export const sortFindings = (findings: readonly Finding[]): Finding[] =>
  [...findings].sort((a, b) => a.line - b.line || columnOrder(a.column, b.column) || byCodeUnit(a.rule, b.rule) || byCodeUnit(a.message, b.message) || byCodeUnit(a.path, b.path));
