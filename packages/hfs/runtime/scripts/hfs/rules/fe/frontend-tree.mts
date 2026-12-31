// frontend.mts - the front-end tree checks of starci app check. Per app of the fe side (`apps/<app>`, kind next, side-relative paths):
//   FE_I18N_PLACEMENT (`fe-i18n-placement`)     every catalog is `modules/i18n/messages/<locale>.json`, flat; and the soft 404 of a
//                               `[locale]/loading.tsx` is told as info
// Over the whole app (the root scope, app-relative paths: the one package.json and the be contract snapshots sit outside the fe side):
//   FE_WIRE_GENERATED (`fe-wire-generated`)     wire types come from the be contract snapshots the fe side reads in place (its declared reads,
//                               `be/contracts/`): the root package.json declares the `codegen` script, and each fe app's generated
//                               types on disk (`modules/api/graphql/__generated__/`, never tracked) record the schema digest
//   FE_STACK_CORE_MISSING       no fe workspace depends on `next-intl`
// The files each app must hold (proxy.ts, messages/, the [locale] layout) are the slot manifest's requires
// (HFS_SLOT_REQUIRED_MISSING); which source may hold display text and how copy resolves is eslint-fe's.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { found, readJson, readText } from '../read.mjs';
import { intlDependencyFindings } from './fe-stack.mjs';
import { byCodeUnit } from '../../../lib/list.mjs';
import type { Parsed, Repo } from '../rule-types.mjs';

export const WIRE_GENERATED = 'FE_WIRE_GENERATED';
const I18N_PLACEMENT = 'FE_I18N_PLACEMENT';
const LOCALE = /^[a-z]{2,3}(?:-[A-Za-z0-9]+)*$/;
export const WIRE_SCHEMA_STAMP = '.schema-sha256';

/** Digest protocol for codegen: sorted app-relative schema path, NUL, LF-normalized source, NUL. */
export function wireSchemaDigest(repoRoot: string, snapshots: Parsed) {
  const hash = createHash('sha256');
  for (const snapshot of [...snapshots].sort(byCodeUnit)) {
    let source;
    try { source = fs.readFileSync(path.join(repoRoot, snapshot), 'utf8'); } catch { return null; }
    hash.update(`${snapshot}\0${source.replaceAll('\r\n', '\n')}\0`);
  }
  return hash.digest('hex');
}

/** Generated output is untracked, so inspect disk; the digest sidecar alone is not generated wire types. */
function hasGeneratedTypes(directory: string): Parsed {
  let entries;
  try { entries = fs.readdirSync(directory, { withFileTypes: true }); } catch { return false; }
  return entries.some((entry): Parsed => entry.isDirectory() ? hasGeneratedTypes(path.join(directory, entry.name)) : entry.isFile() && entry.name.endsWith('.ts'));
}

const scriptsOf = (repoRoot: string, file: string) => readJson(repoRoot, file)?.scripts ?? {};

function wireDigestProblem(digest: string, stamped: Parsed) {
  if (digest === null) return 'cannot be verified against unreadable contract snapshots';
  if (!/^[0-9a-f]{64}$/.test(stamped ?? '')) return 'has no valid schema digest recorded by codegen';
  if (stamped !== digest) return 'records a different schema digest from the contract snapshots';
  return null;
}

function appWireFindings({ repoRoot, files, app, snapshots, digest }: { repoRoot: string; files: string[]; app: Parsed; snapshots: Parsed; digest: string | null }) {
  const graphql = `fe/apps/${app}/src/modules/api/graphql/`;
  const generated = `${graphql}__generated__`;
  if (!hasGeneratedTypes(path.join(repoRoot, generated))) {
    const operations = files.some((file: string) => file.startsWith(graphql) && /^(?:(?:queries|mutations)\/[^/]+\.ts|(?!(?:__generated__|node_modules)\/).*\.graphql)$/.test(file.slice(graphql.length)));
    if (operations) return [found(WIRE_GENERATED, generated, `${app} keeps GraphQL operations but ${generated} has no generated wire types; run \`npm run codegen\``, { app })];
    return [];
  }
  if (!snapshots.length) return [];
  const stamped = readText(repoRoot, `${generated}/${WIRE_SCHEMA_STAMP}`)?.trim();
  const problem = wireDigestProblem(digest!, stamped);
  if (problem === null) return [];
  return [found(WIRE_GENERATED, generated, `${generated} ${problem}; run \`npm run codegen\` so its wire types and ${WIRE_SCHEMA_STAMP} match the schema`, { app, snapshots })];
}

/** `fe-wire-generated`'s tracked-source obligations, plus generated local artifacts in the workspace phase. */
function wireFindings({ repoRoot, files, apps, reads, phase }: { repoRoot: string; files: string[]; apps: Parsed; reads: Parsed; phase: Parsed }) {
  const snapshots = files.filter((file: string) => file.endsWith('/schema.graphql') && reads.some((read: Parsed) => file.startsWith(read)));
  const findings = [];
  if (snapshots.length && typeof scriptsOf(repoRoot, 'package.json').codegen !== 'string') findings.push(found(WIRE_GENERATED, 'package.json', `the app keeps contract snapshots (${reads.join(', ')}) but its package.json declares no \`codegen\` script; wire types are generated from the snapshots, never typed by hand`));
  // A clean checkout has no ignored build artifacts. The runtime's source-render check judges their tracked inputs;
  // the ordinary app check/lint judges the generated output after the app's codegen step (also required by L4).
  if (phase === 'source') return findings;
  const digest = snapshots.length ? wireSchemaDigest(repoRoot, snapshots) : null;
  findings.push(...apps.flatMap((app: Parsed) => appWireFindings({ repoRoot, files, app, snapshots, digest })));
  return findings;
}

function placementFindings({ app, tracked }: { app: Parsed; tracked: Parsed }) {
  const messages = `apps/${app}/src/modules/i18n/messages/`;
  const catalogs = tracked.filter((f: Parsed) => f.startsWith(messages) && f.endsWith('.json'));
  const nested = catalogs.filter((file: Parsed) => path.posix.dirname(file) + '/' !== messages || !LOCALE.test(path.posix.basename(file, '.json')));
  return nested.map((file: Parsed) => found(I18N_PLACEMENT, file, `${file} is not a <locale>.json catalog directly under modules/i18n/messages/`, { app }));
}

/**
 * The unknown-path 404 of a locale segment. A `loading.tsx` at `[locale]` wraps the `[...rest]` catch-all, so Next streams a 200
 * before `notFound()` runs and an unknown address answers a soft 404; it stays accepted and is reported as info with the move into a
 * route group directly under `[locale]` (`[locale]/(pages)/`, with the pages).
 */
function localeBoundaryFindings({ app, tracked }: { app: Parsed; tracked: Parsed }) {
  const directory = `apps/${app}/src/app/[locale]/`;
  const findings: Parsed[] = [];
  if (tracked.includes(`${directory}loading.tsx`)) {
    findings.push({ ...found(I18N_PLACEMENT, `${directory}loading.tsx`, `${directory}loading.tsx wraps the [...rest] catch-all, so an unknown address answers 200 instead of 404; move loading.tsx and error.tsx into a route group directly under [locale] (${directory}(pages)/) together with the pages, and add ${directory}[...rest]/page.tsx that calls notFound()`, { app }), level: 'info' });
  }
  return findings;
}

/** The fe side's tree findings of `fe-i18n-placement` for every `next` app; `files` are side-relative. */
export function frontendFindings({ files, repo }: { files: string[]; repo: Repo }) {
  return repo.apps!.filter((a: Parsed) => a.kind === 'next').flatMap((a: Parsed) => [placementFindings, localeBoundaryFindings].flatMap((check) => check({ app: a.name, tracked: files })));
}

/** The app's front-end findings that read the root; workspace checks include `fe-wire-generated`'s ignored local artifacts. */
export function appFrontendFindings({ repoRoot, files, repo, phase = 'workspace' }: { repoRoot: string; files: string[]; repo: Repo; phase?: Parsed }) {
  const apps = repo.sides!.fe.apps.filter((a: Parsed) => a.kind === 'next').map((a: Parsed) => a.name);
  // The snapshots are the paths the fe side declares it reads of the be side (hfs.json sides.fe.reads: be/contracts/).
  return [...wireFindings({ repoRoot, files, apps, reads: repo.sides!.fe.reads, phase }), ...intlDependencyFindings({ repoRoot, files })];
}
