// `unused-symbol`'s value flow on call graphs that fan out: memoized per node it stays linear in the layers, its verdicts match the walk of
// every path, and past its caps it withholds catalog-key verdicts instead of reporting a key it could not follow as unused.
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import { unusedSymbolFindings } from '../runtime/scripts/hfs/rules/unused-symbol.mjs';
import { FLOW_DEPTH_LIMIT, useFlowMemo } from '../runtime/scripts/hfs/rules/unused-symbol-flow.mjs';
import { rulePulse, withRulePulse } from '../runtime/scripts/hfs/rule-memo.mjs';

let lastRoot = '';

function findings(t: TestContext, sources: Record<string, string>, catalog: unknown): string[] {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-flow-memo-'));
  lastRoot = repoRoot;
  t.after(() => fs.rmSync(repoRoot, { recursive: true, force: true }));
  const contents = { ...sources, 'fe/src/messages/en.json': JSON.stringify(catalog) };
  for (const [file, text] of Object.entries(contents)) {
    fs.mkdirSync(path.dirname(path.join(repoRoot, file)), { recursive: true });
    fs.writeFileSync(path.join(repoRoot, file), text);
  }
  return unusedSymbolFindings({ repoRoot, files: Object.keys(contents), repo: {}, ts }).map(item => item.name).sort();
}

/** Layer i calls layer i-1 twice, handing on the translator and the key: 2^layers paths reach the bottom call. */
const diamondChain = (layers: number) => [
  'export const l0 = (t: (key: string) => string, k: string) => t(k);',
  ...Array.from({ length: layers - 1 }, (_, index) =>
    `export const l${index + 1} = (t: (key: string) => string, k: string) => { l${index}(t, k); l${index}(t, k); };`),
  'const tr = useTranslations("ns");',
  `l${layers - 1}(tr, "used");`,
].join('\n');

test('a diamond wrapper chain of 40 layers resolves in linear time (12 layers took over a minute without the memo)', t => {
  const start = performance.now();
  assert.deepEqual(findings(t, { 'fe/src/chain.ts': diamondChain(40) }, { ns: { used: 'Used', unused: 'Unused' } }), ['ns.unused']);
  assert.ok(performance.now() - start < 20_000, `took ${String(Math.round(performance.now() - start))} ms`);
});

test('generic helper layers that each forward a key to two call sites stay fast and read only the keys handed in', t => {
  const layers = 30;
  const source = [
    'export const h0 = <T extends string>(t: (key: string) => string, k: T) => t(k);',
    ...Array.from({ length: layers - 1 }, (_, index) =>
      `export const h${index + 1} = <T extends string>(t: (key: string) => string, k: T) => [h${index}<T>(t, k), h${index}(t, k ?? k)];`),
    'const tr = useTranslations("table");',
    `h${layers - 1}(tr, "a"); h${layers - 1}(tr, "b" as const);`,
  ].join('\n');
  const start = performance.now();
  assert.deepEqual(findings(t, { 'fe/src/helpers.ts': source }, { table: { a: 'A', b: 'B', c: 'C' } }), ['table.c']);
  assert.ok(performance.now() - start < 20_000, `took ${String(Math.round(performance.now() - start))} ms`);
});

test('recursive and mutually recursive wrappers give the same verdicts with and without the memo', t => {
  const sources = {
    'fe/src/rec.ts': [
      'export const walk = (t: (key: string) => string, k: string, n: number): string => n ? walk(t, k, n - 1) : t(k);',
      'export const even = (t: (key: string) => string, k: string, n: number): string => n ? odd(t, k, n - 1) : t(k);',
      'export const odd = (t: (key: string) => string, k: string, n: number): string => n ? even(t, k, n - 1) : t(`odd_${k}`);',
      'export const both = (t: (key: string) => string, k: string) => [walk(t, k, 3), even(t, k, 2), walk(t, k, 1)];',
      'const pick = (o: { k: string; next?: any }): string => o.next ? pick(o.next) : o.k;',
      'const tr = useTranslations("rec");',
      'both(tr, "a"); both(tr, Math.random() ? "b" : "c"); tr(pick({ k: "d", next: { k: "e" } }));',
    ].join('\n'),
  };
  const catalog = { rec: { a: 'A', b: 'B', c: 'C', d: 'D', e: 'E', odd_a: 'A', odd_b: 'B', unused: 'U' } };
  const memoized = findings(t, sources, catalog);
  useFlowMemo(false);
  try { assert.deepEqual(findings(t, sources, catalog), memoized); } finally { useFlowMemo(true); }
  assert.ok(memoized.includes('rec.unused'));
});

/**
 * NIVO's shape (be delivery-excerpt.policy.ts): a reader that calls itself on a member it picked by key, over a shared `jsonOf`
 * whose parameter takes the arguments of every call site, under layers that hand the data on twice. The cycle sits under every
 * layer; a memo that refused every frame open at a cycle hit walked it once per path and passed its step cap.
 */
const excerptChain = (layers: number) => [
  'const KEYS = ["text", "message", "body"] as const;',
  'export const jsonOf = (data: unknown): unknown => typeof data === "string" ? JSON.parse(data) : data;',
  'const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;',
  'export const excerptOf = (data: unknown, depth = 0): string | null => {',
  '  const value = jsonOf(data);',
  '  if (typeof value === "string") return value;',
  '  if (!isObject(value)) return null;',
  '  for (const key of KEYS) {',
  '    const member = value[key];',
  '    if (typeof member === "string") return member;',
  '    if (depth === 0 && isObject(member)) { const inner = excerptOf(member, depth + 1); if (inner !== null) return inner; }',
  '  }',
  '  return null;',
  '};',
  'const t = useTranslations("ns");',
  'export const w0 = (d: unknown) => t(excerptOf(d) ?? "fallback");',
  ...Array.from({ length: layers - 1 }, (_, index) => `export const w${index + 1} = (d: unknown) => [w${index}(jsonOf(d)), w${index}(excerptOf(d) ?? d)];`),
  `w${layers - 1}("read");`,
].join('\n');
const excerptCatalog = { ns: { read: 'Read', fallback: 'Fallback', text: 'Text', unused: 'Unused' } };

test('a self-recursive reader over a widely shared helper memoizes outside its cycle: same verdicts as every path, no cap', t => {
  const memoized = findings(t, { 'fe/src/excerpt.ts': excerptChain(4) }, excerptCatalog);
  useFlowMemo(false);
  try { assert.deepEqual(findings(t, { 'fe/src/excerpt.ts': excerptChain(4) }, excerptCatalog), memoized); } finally { useFlowMemo(true); }
  const start = performance.now();
  assert.deepEqual(findings(t, { 'fe/src/excerpt.ts': excerptChain(30) }, excerptCatalog), memoized);
  assert.ok(performance.now() - start < 20_000, `took ${String(Math.round(performance.now() - start))} ms`);
  assert.deepEqual(memoized, ['ns.text', 'ns.unused']);
});

test('a chain deeper than the depth cap withholds catalog-key verdicts with a warning instead of reporting a key it could not follow', t => {
  const layers = FLOW_DEPTH_LIMIT + 50;
  const source = [
    'export const l0 = (t: (key: string) => string, k: string) => t(k);',
    ...Array.from({ length: layers - 1 }, (_, index) => `export const l${index + 1} = (t: (key: string) => string, k: string) => l${index}(t, k);`),
    'const tr = useTranslations("ns");',
    `l${layers - 1}(tr, "used");`,
    'export enum Dead { A = "a", Live = "live" }',
    'export enum OrderErrorCode { Missing = "ORDER_MISSING", Old = "ORDER_OLD" }',
    'export const useAfterCap = () => [Dead.Live, "ORDER_MISSING", tr("used")];',
  ].join('\n');
  // The enum is judged without value flow and stays reported; no catalog key is, neither the read one nor the dead one, and a
  // warning names the cap and where it cut the walk.
  assert.deepEqual(findings(t, { 'fe/src/deep.ts': source }, { ns: { used: 'Used', unused: 'Unused' } }), ['Dead.A', 'OrderErrorCode.Old', `depth ${String(FLOW_DEPTH_LIMIT)}`]);
  const warning = unusedSymbolFindings({ repoRoot: lastRoot, files: ['fe/src/deep.ts', 'fe/src/messages/en.json'], repo: {}, ts }).find(item => item.kind === 'value flow cap');
  assert.equal(warning?.level, 'warning');
  assert.equal(warning?.path, 'fe/src/deep.ts');
  assert.match(String(warning?.message), /passed its cap \(depth 256\), so this side's catalog keys are not judged/u);
});

test('the analysis pulses the structure step while it works, at most once a second, and never with no pulse installed', t => {
  let pulses = 0;
  let after = 0;
  rulePulse();
  withRulePulse(() => { pulses += 1; }, () => {
    assert.deepEqual(findings(t, { 'fe/src/chain.ts': diamondChain(20) }, { ns: { used: 'Used', unused: 'Unused' } }), ['ns.unused']);
    assert.ok(pulses >= 1, 'the analysis pulsed');
    after = pulses;
    rulePulse();
    rulePulse();
    rulePulse();
  });
  assert.ok(pulses - after <= 1, 'back-to-back pulses within a second print once');
  const outside = pulses;
  rulePulse();
  assert.equal(pulses, outside);
});
