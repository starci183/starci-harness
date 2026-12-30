// docs-sites.mts - the developer documentation sites an app declares (contexts/project/docs/sites.yaml and its neighbours, `docs-site-undeclared`): hfs.json `docs` holds
//   "docs": { "sites": [ { "name": "<site>", "stack": "nextra" | "docusaurus", "locales": ["vi", "en"], "defaultLocale": "vi" } ] }
// one entry per site at `docs/<site>/` of the app root (slot app.docs-site, declaredBy docs; its build output is slot app.docs-site-build). A site
// is its own npm project, outside the root workspaces, built with one of two stacks, and carries the two locales, Vietnamese the default.
// Pure and dependency-free: the declaration shape, the parsed list and what each stack needs (the files, the packages, where each locale lives),
// which the tree rule (rules/docs-sites.mts), the slot resolver (slots.mts) and the managed ignore lines (managed/docs-sites.mts) all read.
import { isPlainObject } from '../../engine/plain-object.mjs';

/** The top-level key of hfs.json that declares the docs sites, and the name of the declared list the slot `app.docs-site` reads (`declaredBy`). */
export const DOCS_KEY = 'docs';
/** The folder of the app root that holds every site: `docs/<site>/`. */
export const DOCS_FOLDER = 'docs';
/** The two stacks a site is built with. */
export const DOCS_STACKS = Object.freeze(['nextra', 'docusaurus'] as const);
/** A docs stack. */
export type DocsStack = (typeof DOCS_STACKS)[number];
/** The locales every site carries, and the one it serves by default (contexts/project/docs/languages.yaml). */
export const DOCS_LOCALES = Object.freeze(['vi', 'en'] as const);
/** The default locale of every site. */
export const DOCS_DEFAULT_LOCALE = 'vi';
/** The npm scripts every site declares: its dev server and its static build. */
export const DOCS_SCRIPTS = Object.freeze(['dev', 'build'] as const);
/** The files a site never holds, at any depth: the repository's harness context is the one context (contexts/project/docs/no-context.yaml). */
export const DOCS_FORBIDDEN_NAMES = Object.freeze(['CLAUDE.md', 'AGENTS.md', '.claude'] as const);

/** One site a project declares. */
export interface DocsSite { readonly name: string; readonly stack: DocsStack; readonly locales: readonly string[]; readonly defaultLocale: string }

/** What one stack needs of a site: the packages its package.json declares and must not, its required files, where each locale's pages live and its build output. */
export interface DocsStackShape {
  /** Packages the site's package.json declares (dependencies or devDependencies). */
  readonly packages: readonly string[];
  /** Packages that belong to the other stack and never appear. */
  readonly foreign: readonly string[];
  /** Site-relative files that must be tracked, each a list of accepted alternatives. */
  readonly files: readonly (readonly string[])[];
  /** The site-relative folder that holds the pages of `locale`, the default locale first. */
  readonly pagesOf: (locale: string, defaultLocale: string) => string;
  /** The site-relative folders the stack's build writes, never tracked (git-ignored by the managed .gitignore lines). */
  readonly output: readonly string[];
}

/** The two stacks: Nextra 4 on Next.js, and Docusaurus 3. */
export const DOCS_STACK_SHAPES: Readonly<Record<DocsStack, DocsStackShape>> = Object.freeze({
  nextra: Object.freeze({
    packages: ['next', 'nextra', 'nextra-theme-docs'],
    foreign: ['@docusaurus/core'],
    files: [['package.json'], ['package-lock.json'], ['next.config.ts', 'next.config.mjs'], ['app/layout.jsx', 'app/layout.tsx', 'app/[lang]/layout.jsx', 'app/[lang]/layout.tsx']],
    pagesOf: (locale: string) => `content/${locale}/`,
    output: ['.next/', 'out/', 'public/_pagefind/'],
  }),
  docusaurus: Object.freeze({
    packages: ['@docusaurus/core'],
    foreign: ['nextra', 'nextra-theme-docs'],
    files: [['package.json'], ['package-lock.json'], ['docusaurus.config.js', 'docusaurus.config.ts']],
    pagesOf: (locale: string, defaultLocale: string) => (locale === defaultLocale ? 'docs/' : `i18n/${locale}/docusaurus-plugin-content-docs/current/`),
    output: ['build/', '.docusaurus/'],
  }),
});

const NAME = /^[a-z][a-z0-9-]*$/u;
const SITE_KEYS = ['name', 'stack', 'locales', 'defaultLocale'];
const SHAPE = `{ "sites": [ { "name": "<site>", "stack": "${DOCS_STACKS.join('" | "')}", "locales": ["${DOCS_LOCALES.join('", "')}"], "defaultLocale": "${DOCS_DEFAULT_LOCALE}" } ] }`;

/** Whether `locales` is exactly the two locales every site carries, each once, in any order. */
const twoLocales = (locales: unknown): boolean => Array.isArray(locales) && locales.length === DOCS_LOCALES.length && DOCS_LOCALES.every((locale) => locales.includes(locale));

/** The problems of one `docs.sites[]` entry. */
function siteProblems(entry: unknown, where: string, seen: Set<string>): string[] {
  if (!isPlainObject(entry)) return [`${where} must be an object { name, stack, locales, defaultLocale }`];
  const record = entry as Record<string, unknown>;
  const bad = Object.keys(record).filter((key) => !SITE_KEYS.includes(key)).map((key) => `${where} has unknown key ${key}`);
  const { name, stack, locales, defaultLocale } = record;
  if (typeof name !== 'string' || !NAME.test(name)) bad.push(`${where}.name must be the kebab-case folder name of the site at ${DOCS_FOLDER}/<name>/`);
  else if (seen.has(name)) bad.push(`${where}.name ${name} is declared twice`);
  else seen.add(name);
  if (typeof stack !== 'string' || !(DOCS_STACKS as readonly string[]).includes(stack)) bad.push(`${where}.stack must be ${DOCS_STACKS.join(' or ')}`);
  if (!twoLocales(locales)) bad.push(`${where}.locales must be ${JSON.stringify(DOCS_LOCALES)}: every site carries both languages (contexts/project/docs/languages.yaml)`);
  if (defaultLocale !== DOCS_DEFAULT_LOCALE) bad.push(`${where}.defaultLocale must be ${DOCS_DEFAULT_LOCALE} (contexts/project/docs/languages.yaml)`);
  return bad;
}

/** The problems of the hfs.json `docs` block: an object holding a non-empty list of sites, each named once. */
export function docsBlockProblems(value: unknown): string[] {
  if (value === undefined) return [];
  if (!isPlainObject(value)) return [`${DOCS_KEY} must be an object ${SHAPE}`];
  const bad = Object.keys(value).filter((key) => key !== 'sites').map((key) => `${DOCS_KEY} has unknown key ${key}`);
  const list: unknown = (value as Record<string, unknown>)['sites'];
  if (!Array.isArray(list) || list.length === 0) return [...bad, `${DOCS_KEY}.sites must be a non-empty list of sites, ${SHAPE}`];
  const seen = new Set<string>();
  list.forEach((entry: unknown, index) => { bad.push(...siteProblems(entry, `${DOCS_KEY}.sites[${String(index)}]`, seen)); });
  return bad;
}

/** The sites a parsed hfs.json declares, sorted by name; none when it declares none or the block is malformed (the shape check reports that). */
export function docsSitesOf(declaration: unknown): DocsSite[] {
  if (!isPlainObject(declaration)) return [];
  const block: unknown = (declaration as Record<string, unknown>)[DOCS_KEY];
  if (block === undefined || docsBlockProblems(block).length > 0) return [];
  const list = (block as { sites: DocsSite[] }).sites;
  return list.map((site) => ({ name: site.name, stack: site.stack, locales: [...site.locales], defaultLocale: site.defaultLocale })).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/** The folder of a site, relative to the app root, with its trailing slash: `docs/<site>/`. */
export const siteFolder = (name: string): string => `${DOCS_FOLDER}/${name}/`;

/** The name of the site an app-relative path lies in (`docs/<site>/...`), or null for a path outside `docs/<x>/`. */
export function siteOfPath(file: string): string | null {
  const match = /^docs\/([^/]+)\//u.exec(file);
  return match === null ? null : (match[1] as string);
}
