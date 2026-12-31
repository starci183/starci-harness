// fe-owners.mts - who may import what: the libraries an app reaches only through the Grammar, navigation and fonts, what the proxy
// evaluates, and what a route file declares and mounts.
import path from 'node:path';
import { forbiddingImport } from '../../../rules/fe/fe-stack.mjs';
import type { Judging, TreeRule } from '../../rule.mjs';
import type { Skeleton } from '../../skeleton.mjs';
import { feTreeOf, importsOf, inSlot, isFunctionHere, isProductSource, lineStart, packageNameOf, placeOfSpecifier, referencesOf, TOP, usesGrammarFragment, type FeFile } from './fe-kit.mjs';

const STACK = 'FE_STACK_FORBIDDEN';
/** A library the manifest may declare, a peer of the Grammar, and no app file imports: the Grammar's extension is its one door. */
const stackImport: TreeRule = {
  codes: [STACK], sides: ['fe'],
  judge({ tree, report }) {
    for (const file of feTreeOf(tree).sources) {
      if (!isProductSource(file) || usesGrammarFragment(file.skeleton)) continue;
      for (const use of referencesOf(file.skeleton)) {
        const name = packageNameOf(use.specifier);
        const entry = name === null ? undefined : forbiddingImport(name);
        if (entry) report(STACK, file.rel, use.from, `\`${name}\` is a library of the ${entry.concern} concern that no app file imports: reach it through its extension of \`@starci/grammar\`.`);
      }
    }
  },
};

const I18N = 'FE_I18N_PLACEMENT';
/** The proxy is evaluated at the edge: it takes no navigation runtime, so not the routes barrel either. */
const proxyImports: TreeRule = {
  codes: [I18N], sides: ['fe'],
  judge(judging) {
    for (const file of feTreeOf(judging.tree).sources) {
      if (file.slot !== 'fe.source-root-pinned' || file.role !== 'proxy') continue;
      for (const use of referencesOf(file.skeleton)) {
        if ((use.form !== 'import' && use.form !== 'export') || !use.runtime) continue;
        // `next-intl/navigation` itself is HFS_PACKAGE_BYPASS's; what reaches it through the routes barrel is judged here.
        if (placeOfSpecifier(judging, file, use.specifier)?.slot === 'fe.modules.routes') {
          judging.report(I18N, file.rel, use.from, `The proxy imports navigation runtime through ${use.specifier}. Build the proxy with \`createProxy\` of \`@starci/next-i18n/proxy\` over the i18n description; the proxy must not evaluate the routes/navigation barrel.`);
        }
      }
    }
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

const FONT = 'FE_FONT_OWNER';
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

const THIN = 'FE_ROUTE_FILES_THIN';
const MOUNTING_ROUTES = new Set(['layout', 'template', 'loading', 'not-found']);
/** The client providers wrap the mounted owner like a package shell; they are not a second owner. */
const PROVIDERS_SLOT = 'fe.components.providers';

/** The feature owners a file imports, each once: the folder of the feature an imported binding ends in. */
const ownersImported = ({ tree }: Judging, file: FeFile): ReadonlySet<string> => new Set(importsOf(file.skeleton).filter(use => use.runtime).flatMap(use => (use.names ?? []).flatMap((item) => {
  if (item.typeOnly) return [];
  const found = tree.names.through(file.rel, use.specifier, item.name);
  if (found?.is !== 'declared' && found?.is !== 'module') return [];
  const target = tree.files.get(found.file);
  return target?.tier === 'feature' && target.slot !== PROVIDERS_SLOT ? [target.owner?.root ?? found.file] : [];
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

export const FE_OWNER_RULES: readonly TreeRule[] = [stackImport, proxyImports, navigation, fontOwner, pageMetadata, routeFilesThin];
