// proves: FE_STORAGE_OUTSIDE_MODULES, FE_TRANSPORT_OWNER, FE_STACK_FORBIDDEN, FE_SWR_OUTSIDE_FAMILY, FE_I18N_PLACEMENT, FE_COMPONENT_API, FE_SOURCE_FORM, FE_HOOKS_ARE_HOOKS
// Spellings TypeScript lets pass unseen (parentheses, `!`, `as`, `X["name"]`, a namespace import) get the answer the canon gave each.
import test from 'node:test';
import assert from 'node:assert/strict';
import { archFixture, runArch, type FileMap } from '../../../../test/helpers/hfs-arch-fixture.mjs';

type Case = [check: string, place: (n: number) => string, reported: boolean, codes: string[]];
const block = (n: number): string => `apps/web/src/components/blocks/S${n}/index.tsx`;
const marker = (n: number): string => `apps/web/src/components/blocks/c/S${n}/index.tsx`;
const page = (n: number): string => `apps/web/src/app/s${n}/page.tsx`;
const hook = (n: number): string => `apps/web/src/hooks/dom${n}/useA.ts`;
const shared = (n: number): string => `apps/web/src/hooks/sh${n}/sh${n}.shared.ts`;
const state = 'import { useState } from "react"\n';
const own = 'import { useOwn } from "../base/useOwn"\n';

const CASES: Case[] = [
  ['feWebStorage', block, true, ['(window).localStorage.getItem("a")', '(globalThis).sessionStorage.clear()', '((window)).localStorage']],
  ['feWireOwner', block, true, [
    '(window).fetch("/x")', 'window[("fetch")]("/x")', 'const { fetch: f } = (window)', 'new (Request)("/x")', 'new (EventSource)("/x")', 'new (XMLHttpRequest)()', '(navigator).sendBeacon("/x")',
    'new (window).Request("/x")', 'new (window.EventSource)("/x")', '(window).WebSocket', 'new (self)["XMLHttpRequest"]()', 'import(("axios"))', 'require(("axios"))', '(require)("axios")',
  ]],
  ['feStackImport', block, true, ['import(("moment"))', 'require(("moment"))', '(require)("moment")']],
  ['feSwrOwner', block, true, ['export const a = import(("swr"))', 'export const a = require(("swr"))', 'export const a = (require)("swr")']],
  ['feSwrOwner', block, false, ['import * as S from "swr"\nexport const a = (S).SWRConfig']],
  ['feI18nModule', block, true, [
    'import { createNavigation } from "next-intl/navigation"\nexport const a = (createNavigation)({})', 'import * as n from "next-intl/navigation"\nexport const a = (n).createNavigation({})',
    'import * as n from "next-intl/navigation"\nexport const a = (n.createNavigation)({})', 'import m from "next-intl/middleware"\nexport default (m)({})',
  ]],
  ['feClassNamesFile', block, true, ['const cn = (a: string) => a\nexport const a = (cn)("x")', 'const cn = (a: string) => a\nexport const a = ((cn))("x")', 'const cn = (a: string) => a\nexport const a = cn?.("x")']],
  ['feTierMarker', marker, true, ['export const meta = { shape: ("leaf") }']],
  ['feRouteSlotName', page, false, ['const Page = () => null\nexport default (Page)', 'const Page = () => null\nexport default ((Page))']],
  ['feRouteSlotName', page, true, ['const Page = () => null\nexport { Page as "default" }']],
  ['feHooksMold', hook, true, [
    'import * as o from "../base/useOwn"\nexport const useA = () => o.useOwn()', 'import * as o from "../base/useOwn"\nexport const useA = () => (o).useOwn()',
  ]],
  ['feHooksMold', hook, false, [`${state}export const useA = (() => useState(0))!`, `${own}export const useA = () => (useOwn)()`, `${own}export const useA = () => useOwn!()`]],
  ['feHooksMold', shared, true, ['export default function useX() {}']],
];

test('a molded rule reads a spelling the way the canon read it', (t) => {
  const files: FileMap = { 'apps/web/src/hooks/base/useOwn.ts': `${state}export const useOwn = () => useState(0)\n` };
  const placed: { file: string; check: string; reported: boolean; code: string }[] = [];
  for (const [check, place, reported, codes] of CASES) {
    for (const code of codes) {
      const file = place(placed.length);
      placed.push({ file, check, reported, code });
      files[file] = /(^|\n)\s*(import|export)\b/.test(code) ? code : `${code}\nexport {}`;
    }
  }
  const report = runArch(archFixture(t, { profile: 'fe', files }));
  assert.ok(report.coverage && 'hfsMachine' in report.coverage, `the machine did not run: ${report.errors.map((error) => error.message).join('; ')}`);
  const wrong = placed.filter(({ file, check, reported }) => report.violations.some((violation) => violation.path === file && 'check' in violation && violation.check === check) !== reported);
  assert.deepEqual(wrong.map(({ check, reported, code }) => `${check} ${reported ? 'silent' : 'reports'} ${JSON.stringify(code)}`), []);
});
