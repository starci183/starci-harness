// docs-sites.mts - `docs-site-undeclared`: the developer documentation sites an app declares (hfs.json `docs.sites`, docs-sites.mts, contexts/project/docs/sites.yaml and its neighbours) agree with its tree, each way:
//   HFS_DOCS_SITE_UNDECLARED      a folder docs/<x>/ tracks a package.json, but no docs.sites entry names <x>;
//   HFS_DOCS_SITE_MISSING         a declared site's folder docs/<site>/ tracks nothing;
//   HFS_DOCS_SITE_STACK           the site's package.json does not match its stack: a nextra site lacks next, nextra or nextra-theme-docs or declares
//                                 @docusaurus/core; a docusaurus site lacks @docusaurus/core or declares nextra; or it lacks the dev or build script;
//   HFS_DOCS_SITE_FILE_MISSING    a file the stack needs is not tracked (package.json, package-lock.json, next.config.(ts|mjs) and app/layout.(jsx|tsx) of
//                                 nextra, docusaurus.config.(js|ts) of docusaurus), or a declared locale's page folder holds no file;
//   HFS_DOCS_SITE_LOCALE_PARITY   a page (.md, .mdx) of the default locale has no counterpart at the same relative path in another declared locale,
//                                 or another locale holds a page the default locale lacks;
//   HFS_DOCS_SITE_FORBIDDEN       a site holds CLAUDE.md, AGENTS.md or .claude/ (on disk, tracked or not: the repository's harness context is the one
//                                 context), or tracks what a build writes (node_modules/, .next/, out/, build/, .docusaurus/).
// Read from the tracked tree of the app root and, for the forbidden context files, the disk; nothing is built or installed.
import fs from 'node:fs';
import path from 'node:path';
import { DOCS_FORBIDDEN_NAMES, DOCS_SCRIPTS, DOCS_STACK_SHAPES, siteFolder, siteOfPath, type DocsSite } from '../docs-sites.mjs';
import { found, readJson } from './read.mjs';
import type { Finding, Repo } from './rule-types.mjs';

const PAGE = /\.mdx?$/u;
const RULE = 'contexts/project/docs/sites.yaml';
/** The site-relative folders a build of either stack writes, plus the installed packages: none is ever tracked. */
const BUILD_OUTPUT = [...new Set(['node_modules/', ...Object.values(DOCS_STACK_SHAPES).flatMap((shape) => shape.output)])];

/** The names a parsed package.json declares in dependencies or devDependencies. */
function declaredPackages(manifest: unknown): Set<string> {
  const record = (manifest ?? {}) as Record<string, unknown>;
  const names = new Set<string>();
  for (const block of ['dependencies', 'devDependencies']) {
    const value = record[block];
    if (value !== null && typeof value === 'object') for (const name of Object.keys(value)) names.add(name);
  }
  return names;
}

/** HFS_DOCS_SITE_STACK: the site's package.json declares its stack's packages, none of the other stack's, and the dev and build scripts. */
function stackFindings(repoRoot: string, site: DocsSite, tracked: ReadonlySet<string>): Finding[] {
  const file = `${siteFolder(site.name)}package.json`;
  if (!tracked.has(file)) return [];
  const manifest = readJson(repoRoot, file);
  const shape = DOCS_STACK_SHAPES[site.stack];
  const names = declaredPackages(manifest);
  const findings: Finding[] = [];
  const lacking = shape.packages.filter((name) => !names.has(name));
  if (lacking.length > 0) findings.push(found('HFS_DOCS_SITE_STACK', file, `${file} is the ${site.stack} site ${site.name}, but it does not declare ${lacking.join(', ')}: a ${site.stack} site depends on ${shape.packages.join(', ')} (${RULE} contexts/project/docs/stack-files.yaml)`, { site: site.name, stack: site.stack, missing: lacking }));
  const foreign = shape.foreign.filter((name) => names.has(name));
  if (foreign.length > 0) findings.push(found('HFS_DOCS_SITE_STACK', file, `${file} is the ${site.stack} site ${site.name}, but it declares ${foreign.join(', ')} of the other stack: a site is built with one stack; change docs.sites[].stack or drop the dependency (${RULE} contexts/project/docs/stack-files.yaml)`, { site: site.name, stack: site.stack, foreign }));
  const scripts = ((manifest ?? {}) as { scripts?: Record<string, unknown> }).scripts ?? {};
  const noScript = DOCS_SCRIPTS.filter((name) => typeof scripts[name] !== 'string');
  if (noScript.length > 0) findings.push(found('HFS_DOCS_SITE_STACK', file, `${file} has no ${noScript.join(' or ')} script: every site runs its dev server with \`npm run dev\` and builds with \`npm run build\` from its own folder (${RULE} contexts/project/docs/own-project.yaml)`, { site: site.name, scripts: noScript }));
  return findings;
}

/** The pages (.md, .mdx) of one locale of a site, relative to the locale's page folder. */
function pagesOf(site: DocsSite, locale: string, tracked: readonly string[]): Set<string> {
  const folder = `${siteFolder(site.name)}${DOCS_STACK_SHAPES[site.stack].pagesOf(locale, site.defaultLocale)}`;
  return new Set(tracked.filter((file) => file.startsWith(folder) && PAGE.test(file)).map((file) => file.slice(folder.length)));
}

/** HFS_DOCS_SITE_FILE_MISSING: the files the stack needs, and a page folder holding a file for every declared locale. */
function fileFindings(site: DocsSite, tracked: readonly string[], trackedSet: ReadonlySet<string>): Finding[] {
  const root = siteFolder(site.name);
  const shape = DOCS_STACK_SHAPES[site.stack];
  const findings: Finding[] = [];
  for (const alternatives of shape.files) {
    if (alternatives.some((file) => trackedSet.has(`${root}${file}`))) continue;
    const file = `${root}${alternatives[0] as string}`;
    findings.push(found('HFS_DOCS_SITE_FILE_MISSING', file, `the ${site.stack} site ${site.name} does not track ${alternatives.map((name) => `${root}${name}`).join(' or ')}: add it (${RULE} contexts/project/docs/stack-files.yaml)`, { site: site.name, stack: site.stack }));
  }
  for (const locale of site.locales) {
    const folder = `${root}${shape.pagesOf(locale, site.defaultLocale)}`;
    if (tracked.some((file) => file.startsWith(folder))) continue;
    findings.push(found('HFS_DOCS_SITE_FILE_MISSING', folder, `the ${site.stack} site ${site.name} declares the locale ${locale}, whose pages live in ${folder}, but that folder tracks nothing: write the ${locale} pages there (${RULE} contexts/project/docs/stack-files.yaml)`, { site: site.name, locale }));
  }
  return findings;
}

/** HFS_DOCS_SITE_LOCALE_PARITY: every other locale holds exactly the default locale's pages, path for path. */
function parityFindings(site: DocsSite, tracked: readonly string[]): Finding[] {
  const shape = DOCS_STACK_SHAPES[site.stack];
  const root = siteFolder(site.name);
  const base = pagesOf(site, site.defaultLocale, tracked);
  const findings: Finding[] = [];
  for (const locale of site.locales.filter((entry) => entry !== site.defaultLocale)) {
    const pages = pagesOf(site, locale, tracked);
    const folder = `${root}${shape.pagesOf(locale, site.defaultLocale)}`;
    const baseFolder = `${root}${shape.pagesOf(site.defaultLocale, site.defaultLocale)}`;
    for (const page of [...base].filter((entry) => !pages.has(entry)).sort()) findings.push(found('HFS_DOCS_SITE_LOCALE_PARITY', `${folder}${page}`, `${baseFolder}${page} has no ${locale} counterpart: write ${folder}${page} (every page exists in every locale, ${RULE} contexts/project/docs/languages.yaml)`, { site: site.name, locale, page }));
    for (const page of [...pages].filter((entry) => !base.has(entry)).sort()) findings.push(found('HFS_DOCS_SITE_LOCALE_PARITY', `${folder}${page}`, `${folder}${page} has no page in the default locale ${site.defaultLocale}: write ${baseFolder}${page} or remove it (every page exists in every locale, ${RULE} contexts/project/docs/languages.yaml)`, { site: site.name, locale, page }));
  }
  return findings;
}

/** HFS_DOCS_SITE_FORBIDDEN over every folder docs/<x>/ the tree or the declaration names: no harness context of its own, no build output tracked. */
function forbiddenFindings(repoRoot: string, sites: readonly string[], tracked: readonly string[]): Finding[] {
  const findings: Finding[] = [];
  const reported = new Set<string>();
  const report = (file: string, message: string, site: string): void => {
    if (reported.has(file)) return;
    reported.add(file);
    findings.push(found('HFS_DOCS_SITE_FORBIDDEN', file, message, { site }));
  };
  const context = (site: string, entry: string): string => `${siteFolder(site)}${entry} is a harness context inside the docs site ${site}: a site carries no CLAUDE.md, AGENTS.md or .claude/ of its own, the repository's harness context is the one context; delete it (${RULE} contexts/project/docs/no-context.yaml)`;
  for (const site of sites) {
    for (const name of DOCS_FORBIDDEN_NAMES) if (fs.existsSync(path.join(repoRoot, 'docs', site, name))) report(`${siteFolder(site)}${name}`, context(site, name), site);
  }
  for (const file of tracked) {
    const site = siteOfPath(file);
    if (site === null) continue;
    const inner = file.slice(siteFolder(site).length);
    const segments = inner.split('/');
    const named = segments.findIndex((segment) => (DOCS_FORBIDDEN_NAMES as readonly string[]).includes(segment));
    if (named >= 0) { report(`${siteFolder(site)}${segments.slice(0, named + 1).join('/')}`, context(site, segments.slice(0, named + 1).join('/')), site); continue; }
    const output = BUILD_OUTPUT.find((folder) => inner.startsWith(folder));
    if (output !== undefined) report(`${siteFolder(site)}${output}`, `${siteFolder(site)}${output} is build output of the docs site ${site} and is tracked: untrack it (git rm -r --cached) and let the managed .gitignore lines ignore it (${RULE} contexts/project/docs/no-context.yaml)`, site);
  }
  return findings;
}

/** The findings of `docs-site-undeclared` over the tracked tree `files` (app-relative, every tracked path) of the app root. */
export function docsSitesFindings({ repoRoot, files, repo }: { repoRoot: string; files: readonly string[]; repo: Repo }): Finding[] {
  const declared: readonly DocsSite[] = (repo.docsSites as readonly DocsSite[] | undefined) ?? [];
  const names = new Set(declared.map((site) => site.name));
  const tracked = files.filter((file) => file.startsWith('docs/'));
  const trackedSet = new Set(tracked);
  const findings: Finding[] = [];
  for (const file of tracked) {
    const match = /^docs\/([^/]+)\/package\.json$/u.exec(file);
    if (match === null || names.has(match[1] as string)) continue;
    findings.push(found('HFS_DOCS_SITE_UNDECLARED', file, `${file} makes docs/${match[1] as string}/ a docs site, but hfs.json does not declare it: add { "name": "${match[1] as string}", "stack": "nextra" | "docusaurus", "locales": ["vi", "en"], "defaultLocale": "vi" } to docs.sites, or move the folder (${RULE} contexts/project/docs/sites.yaml)`, { site: match[1] }));
  }
  for (const site of declared) {
    if (!tracked.some((file) => file.startsWith(siteFolder(site.name)))) {
      findings.push(found('HFS_DOCS_SITE_MISSING', siteFolder(site.name), `hfs.json declares the docs site ${site.name}, but ${siteFolder(site.name)} tracks nothing: add the ${site.stack} site there, or remove ${site.name} from docs.sites (${RULE} contexts/project/docs/sites.yaml)`, { site: site.name }));
      continue;
    }
    findings.push(...stackFindings(repoRoot, site, trackedSet), ...fileFindings(site, tracked, trackedSet), ...parityFindings(site, tracked));
  }
  const folders = [...new Set([...names, ...tracked.map(siteOfPath).filter((site): site is string => site !== null)])].sort();
  findings.push(...forbiddenFindings(repoRoot, folders, tracked));
  return findings;
}
