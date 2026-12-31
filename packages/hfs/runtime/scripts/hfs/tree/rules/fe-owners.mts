// fe-owners.mts - who may import what: the one library of each concern, the i18n stack, navigation and fonts, and what a route file
// declares and mounts.
import path from 'node:path';
import { forbiddingPackage } from '../../rules/fe-stack.mjs';
import type { Judging, TreeRule } from '../rule.mjs';
import type { At, Skeleton } from '../skeleton.mjs';
import { feTreeOf, importedFrom, importsOf, inSlot, isFunctionHere, isProductSource, lineStart, packageNameOf, placeOfSpecifier, referencesOf, TOP, topValues, usesGrammarFragment, type FeFile } from './fe-kit.mjs';

const STACK = 'FE_STACK_FORBIDDEN';
const forbiddenOf = (specifier: string) => {
  const name = packageNameOf(specifier);
  return name === null ? undefined : forbiddingPackage(name);
};

const stackImport: TreeRule = {
  codes: [STACK], sides: ['fe'],
  judge({ tree, report }) {
    for (const file of feTreeOf(tree).sources) {
      if (!isProductSource(file) || usesGrammarFragment(file.skeleton)) continue;
      for (const use of referencesOf(file.skeleton)) {
        const entry = forbiddenOf(use.specifier);
        if (!entry) continue;
        const canonical = entry.canonical.length ? entry.canonical.map((name: string) => `\`${name}\``).join(', ') : 'the canonical library of the concern';
        report(STACK, file.rel, use.from, `\`${packageNameOf(use.specifier)}\` is a forbidden alternative for the ${entry.concern} concern of the front-end stack. The stack has one library per concern, the same in every app: use ${canonical}. ${entry.why ?? ''}`);
      }
    }
  },
};

const I18N = 'FE_I18N_PLACEMENT';
/** Another i18n stack; one the fe-stack catalog forbids by name is the stack rule's finding. */
const OTHER_I18N = /^(?:react-i18next|i18next|next-i18next|react-intl|next-translate|typesafe-i18n|rosetta)(?:\/.*)?$|^@lingui\/.+$/u;
/** The next-intl stack factories: module specifier to the export that builds one layer of the stack. */
const STACK_FACTORIES = new Map([['next-intl/routing', 'defineRouting'], ['next-intl/navigation', 'createNavigation'], ['next-intl/server', 'getRequestConfig'], ['next-intl/middleware', 'default']]);

const factoryOf = (skeleton: Skeleton, written: string): string | null => {
  const from = importedFrom(skeleton, written);
  if (!from || STACK_FACTORIES.get(from.specifier) !== from.name) return null;
  return from.name === 'default' ? 'createMiddleware' : from.name;
};

const judgeI18n = (judging: Judging, file: FeFile): void => {
  const say = (at: At, message: string): void => judging.report(I18N, file.rel, at, message);
  const proxy = file.slot === 'fe.source-root-pinned' && file.role === 'proxy';
  for (const use of referencesOf(file.skeleton)) {
    if (use.form === 'import' && OTHER_I18N.test(use.specifier) && !forbiddenOf(use.specifier)) say(use.from, `\`${use.specifier}\` is a second i18n stack. Two stacks decide the language twice and disagree at the edges. Use \`next-intl\` through \`modules/i18n\`.`);
    if (!proxy || (use.form !== 'import' && use.form !== 'export') || !use.runtime) continue;
    if (use.specifier === 'next-intl/navigation' || placeOfSpecifier(judging, file, use.specifier)?.slot === 'fe.modules.routes') {
      say(use.from, `The proxy imports navigation runtime through ${use.specifier}. Build the proxy with \`createProxy\` of \`@starci/next-i18n/proxy\` over the i18n description; the proxy must not evaluate the routes/navigation barrel.`);
    }
  }
  for (const value of topValues(file.skeleton)) {
    const name = value.is === 'call' && value.of.is === 'name' ? factoryOf(file.skeleton, value.of.name) : null;
    if (name) say(value.at, `\`${name}\` builds the next-intl stack in the app. Describe the languages with \`defineI18n\` and use \`createProxy\`, \`createI18nNavigation\`, \`createRequestConfig\` and \`createReadLocaleSegment\` of \`@starci/next-i18n\`.`);
  }
};

const i18nStack: TreeRule = {
  codes: [I18N], sides: ['fe'],
  judge(judging) {
    for (const file of feTreeOf(judging.tree).sources) judgeI18n(judging, file);
  },
};

const NAVIGATION = 'FE_I18N_NAVIGATION';
/** The router helpers of `next/navigation` that do not know the locale. */
const LOCALE_BLIND = new Set(['useRouter', 'usePathname', 'redirect', 'permanentRedirect']);

const navigation: TreeRule = {
  codes: [NAVIGATION], sides: ['fe'],
  judge({ tree, report }) {
    const apps = tree.config.apps.length;
    for (const file of feTreeOf(tree).sources) {
      const isOwner = inSlot(file, 'fe.package.i18n') || (inSlot(file, 'fe.modules.routes') && apps === 1)
        || (file.slot === 'fe.source-root-pinned' && file.role === 'proxy') || (file.slot === 'fe.route' && file.role === 'global-error');
      if (isOwner) continue;
      for (const use of importsOf(file.skeleton)) {
        if (!use.runtime) continue;
        if (use.specifier === 'next/link') report(NAVIGATION, file.rel, use.from, '`next/link` does not know the locale: a link built with it drops the `[locale]` prefix. Import Link from the locale-aware public routes entry or shared i18n package.');
        if (use.specifier !== 'next/navigation') continue;
        for (const item of use.names ?? []) {
          if (!item.typeOnly && LOCALE_BLIND.has(item.name)) report(NAVIGATION, file.rel, item.at, `\`${item.name}\` from \`next/navigation\` does not know the locale. Import it from the locale-aware public routes entry or shared i18n package.`);
        }
      }
    }
  },
};

const FONT = 'FE_FONT_LOAD';
/** The files that may import `next/font`: the brand font module of an app or of a shared brand package, and the root layout. */
const FONT_OWNER = /(?:^|\/)(?:brand\/(?:src\/)?font\.[cm]?[jt]sx?|src\/app\/(?:\[[^/\]]+\]\/)?layout\.[jt]sx?)$/u;

const fontOwner: TreeRule = {
  codes: [FONT], sides: ['fe'],
  judge({ tree, report }) {
    for (const file of feTreeOf(tree).sources) {
      if (FONT_OWNER.test(file.rel) || usesGrammarFragment(file.skeleton)) continue;
      for (const use of importsOf(file.skeleton)) {
        if (use.runtime && /^next\/font(?:\/|$)/u.test(use.specifier)) report(FONT, file.rel, use.from, `\`${use.specifier}\` is imported outside the brand font module. One module loads the app's face (\`modules/brand/font.ts\`, or \`font\` of the shared brand package) and the root layout puts its class on \`<body>\`.`);
      }
    }
  },
};

/** The names a file exports by a statement of its own. */
const exportedNames = (skeleton: Skeleton): ReadonlySet<string> => new Set([
  ...skeleton.declarations.filter(item => item.exported === 'named').map(item => item.name),
  ...(skeleton.lists ?? []).map(item => item.as),
  ...skeleton.uses.filter(use => use.form === 'export').flatMap(use => (use.names ?? []).map(item => item.as)),
]);

const METADATA = 'FE_PAGE_METADATA_MISSING';
const pageMetadata: TreeRule = {
  codes: [METADATA], sides: ['fe'],
  judge({ tree, report }) {
    for (const file of feTreeOf(tree).sources) {
      if (file.slot !== 'fe.route' || file.role !== 'page') continue;
      const names = exportedNames(file.skeleton);
      if (!names.has('metadata') && !names.has('generateMetadata')) report(METADATA, file.rel, TOP, 'This page exports neither `metadata` nor `generateMetadata`, so it ships with whatever title its layout has. Export `metadata` (or `generateMetadata` when the title comes from data), from the message catalogue.');
    }
  },
};

/** The default export of a page is a function of the file: declared in place, or named by `export default`. */
const hasLocalDefault = (skeleton: Skeleton): boolean => {
  if (skeleton.declarations.some(item => item.is === 'function' && item.exported === 'default')) return true;
  const listed = (skeleton.lists ?? []).find(item => item.as === 'default');
  const declared = listed && skeleton.declarations.find(item => item.name === listed.name);
  return declared !== undefined && (declared.is === 'function' || (declared.is === 'variable' && declared.value?.is === 'function'));
};

const ROUTE_HOOKS = new Set(['useRouter', 'usePathname', 'useSearchParams', 'useParams', 'useSelectedLayoutSegment', 'useSelectedLayoutSegments']);
const pageAdapter: TreeRule = {
  codes: ['FE_ROUTE_DEFAULT_EXPORT', 'FE_ROUTE_CLIENT_BOUNDARY', 'FE_ROUTE_CLIENT_HOOK'], sides: ['fe'],
  judge({ tree, report }) {
    const { routes } = tree.config.frontend;
    for (const file of feTreeOf(tree).files.values()) {
      if (path.posix.basename(file.rel).toLowerCase() !== 'page.tsx' || !routes.some(root => file.rel.startsWith(`${root}/`))) continue;
      if (!hasLocalDefault(file.skeleton)) {
        report('FE_ROUTE_DEFAULT_EXPORT', file.rel, TOP, 'A page.tsx must default-export one local route function.');
        continue;
      }
      if (file.skeleton.directives?.includes('use client')) report('FE_ROUTE_CLIENT_BOUNDARY', file.rel, file.skeleton.start, 'A page.tsx route adapter cannot own the client boundary.');
      for (const use of importsOf(file.skeleton)) {
        if (use.specifier !== 'next/navigation' || !use.runtime) continue;
        for (const item of use.names ?? []) if (!item.typeOnly && ROUTE_HOOKS.has(item.name)) report('FE_ROUTE_CLIENT_HOOK', file.rel, item.at, `Server route adapter imports ${item.name}.`);
      }
    }
  },
};

const THIN = 'FE_ROUTE_FILES_THIN';
const MOUNTING_ROUTES = new Set(['layout', 'template', 'loading', 'not-found']);
/** The client providers wrap the mounted owner like a package shell; they are not a second owner. */
const PROVIDERS_SLOT = 'fe.components.providers';

/** The feature owners a file imports, each once: the file and name an imported binding ends at. */
const ownersImported = ({ tree }: Judging, file: FeFile): ReadonlySet<string> => new Set(importsOf(file.skeleton).filter(use => use.runtime).flatMap(use => (use.names ?? []).flatMap((item) => {
  if (item.typeOnly) return [];
  const found = tree.names.through(file.rel, use.specifier, item.name);
  if (found?.is !== 'declared' && found?.is !== 'module') return [];
  const target = tree.files.get(found.file);
  return target?.tier === 'feature' && target.slot !== PROVIDERS_SLOT ? [`${found.file}#${found.is === 'declared' ? found.name : '*'}`] : [];
})));

/** A mounting route file mounts one feature and declares no component of its own. */
const routeFilesThin: TreeRule = {
  codes: [THIN], sides: ['fe'],
  judge(judging) {
    const { tree, report } = judging;
    for (const file of feTreeOf(tree).files.values()) {
      const stem = path.posix.basename(file.rel).replace(/\.[cm]?[jt]sx?$/u, '');
      if (file.slot !== 'fe.route' || !MOUNTING_ROUTES.has(stem) || !file.rel.endsWith('x')) continue;
      const listed = (file.skeleton.lists ?? []).find(item => item.as === 'default')?.name;
      for (const item of file.skeleton.declarations) {
        const isComponent = /^[A-Z][A-Za-z0-9]*[a-z][A-Za-z0-9]*$/u.test(item.name) && isFunctionHere(file.skeleton, item);
        if (!isComponent || item.exported === 'default' || item.name === listed) continue;
        const at = item.is === 'variable' && item.value ? item.value.at : lineStart(item.at);
        report(THIN, file.rel, at, `A function other than the default export draws JSX in a ${stem} route file; that is an inline component. Move it into the feature the route mounts.`);
      }
      const owners = ownersImported(judging, file).size;
      if (owners > 1) report(THIN, file.rel, TOP, `${file.rel} mounts ${owners} feature owners; a ${stem} route file mounts exactly one feature (a layouts- or pages-tier component of the app), optionally inside a package shell.`);
    }
  },
};

export const FE_OWNER_RULES: readonly TreeRule[] = [stackImport, i18nStack, navigation, fontOwner, pageMetadata, pageAdapter, routeFilesThin];
