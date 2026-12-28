// proves: FE_CLIENT_SERVER_IMPORT, FE_SERVER_ACTION_FORBIDDEN, FE_I18N_PLACEMENT
// Three front-end rules stay in the canon for plain trees alone: in an app and its root packages the machine is their one judge. Every
// invalid case of their canon specs is judged here in an app, in a spec file of an app and in a root package, and reaches one editor rule.
import test from 'node:test';
import assert from 'node:assert/strict';
import { archFixture, runArch, type FileMap } from './helpers/hfs-arch-fixture.mjs';
import { LINT_ENFORCERS, NATIVE_ENFORCERS, belongsTo } from '../runtime/scripts/hfs/architecture/surface.mjs';

interface Kept { canon: string; row: string; code: string; cases: string[] }
const client = (line: string): string => `"use client"\n${line}\n`;
const KEPT: Kept[] = [
  { canon: 'client-no-server-import', row: 'client-imports-server-module', code: 'FE_CLIENT_SERVER_IMPORT', cases: [
    client('import "server-only"'), client('import { cookies } from "next/headers"'), client('import fs from "node:fs"'),
    client('import { getTranslations } from "next-intl/server"'), client('import { NextResponse } from "next/server"'), client('import { join } from "path"'),
    client('import { headers } from "next/headers"'),
  ] },
  { canon: 'no-server-action', row: 'server-action-forbidden', code: 'FE_SERVER_ACTION_FORBIDDEN', cases: [
    '"use server"\nexport const save = async () => 1\n', '"use strict"\n"use server"\nexport const save = async () => 1\n',
    'export async function save() { "use server"; return 1 }\n', 'export const save = async function () { "use server" }\n',
    'export const save = async () => { "use server" }\n',
  ] },
  { canon: 'no-second-i18n-stack', row: 'second-i18n-library', code: 'FE_I18N_PLACEMENT', cases: [
    'import { t } from "@lingui/core"\nexport const a = t\n', 'import useTranslation from "next-translate/useTranslation"\nexport const a = useTranslation\n',
    'import { createI18n } from "typesafe-i18n"\nexport const a = createI18n\n',
  ] },
];

/** Where a case stands: the front-end files the canon's app config and root-package config read. */
const PLACES: Record<string, (rule: number, n: number) => string> = {
  app: (rule, n) => `apps/web/src/components/blocks/Case${rule}x${n}/index.tsx`,
  'app spec file': (rule, n) => `apps/web/src/components/blocks/Spec${rule}x${n}/component.spec.tsx`,
  'root package': (rule, n) => `../packages/tools/src/Case${rule}x${n}.tsx`,
  'root package fe slot': (rule, n) => `../packages/tools/src/views/case-${rule}-${n}.ts`,
};

test('the machine finds every invalid case of the three, and each finding reaches one editor rule', (t) => {
  const files: FileMap = {
    '../package.json': JSON.stringify({ name: 'fixture', private: true, workspaces: ['packages/*'] }),
    '../ext/manifest.json': JSON.stringify({ schema: 'starci/project-ext', api: 1, packages: { 'packages/tools': { closed: false, slots: [{ id: 'views', path: 'src/views/**', lint: 'fe', coverage: { none: 'front-end views of the package' } }] } } }),
    '../packages/tools/package.json': JSON.stringify({ name: '@fixture/tools', version: '0.1.0', private: true }),
    '../packages/tools/tsconfig.json': JSON.stringify({ compilerOptions: { target: 'ES2022', module: 'ESNext', moduleResolution: 'Bundler', jsx: 'preserve', strict: true, noEmit: true, types: [], lib: ['ES2022', 'DOM'] }, include: ['src/**/*'] }),
    'tsconfig.json': JSON.stringify({ compilerOptions: { module: 'ESNext', moduleResolution: 'Bundler', jsx: 'preserve', strict: true, noEmit: true, types: [] }, include: ['apps/**/*'] }),
  };
  KEPT.forEach((kept, rule) => kept.cases.forEach((code, n) => {
    for (const place of Object.values(PLACES)) files[place(rule, n)] = code;
  }));
  const report = runArch(archFixture(t, { profile: 'fe', files }));
  assert.ok(report.coverage && 'hfsMachine' in report.coverage, `the machine did not run: ${report.errors.map((error) => error.message).join('; ')}`);
  const wrong: string[] = [];
  KEPT.forEach((kept, rule) => kept.cases.forEach((code, n) => {
    for (const [name, place] of Object.entries(PLACES)) {
      const found = report.violations.filter((violation) => violation.path === place(rule, n) && violation.ruleId === kept.code);
      const rows = found.flatMap((violation) => LINT_ENFORCERS.filter((row) => belongsTo(row, violation)).map((row) => row.id));
      if (!rows.includes(kept.row) || rows.some((id) => id !== kept.row)) wrong.push(`${kept.canon} ${name} ${JSON.stringify(code)} rows[${rows.join()}] findings ${found.length}`);
    }
  }));
  assert.deepEqual(wrong, []);
});

test('no canon rule of the three stands in for the machine, and no editor rule takes its name', () => {
  for (const kept of KEPT) {
    assert.ok(!NATIVE_ENFORCERS.some((owner) => owner.id === kept.canon), `${kept.canon} still hides the machine's finding`);
    assert.ok(!LINT_ENFORCERS.some((owner) => owner.id === kept.canon), `${kept.canon} collides with the canon rule`);
  }
});
