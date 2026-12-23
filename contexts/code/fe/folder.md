---
slots: [fe.app, fe.app.next, fe.feature, fe.components, fe.hooks, fe.modules, fe.package, fe.package.api, fe.package.i18n]
# The files Next.js loads from the source root (the directory holding app/). Exact basenames, read by the source-layout
# check; which of them a repository may keep is the slot fe.source-root-pinned's decision.
frameworkPinnedRootFiles: [middleware.ts, middleware.js, middleware.mjs, proxy.ts, proxy.js, proxy.mjs, instrumentation.ts, instrumentation.js, instrumentation.mjs, instrumentation-client.ts, instrumentation-client.js, instrumentation-client.mjs, next-env.d.ts]
# Export names the framework mandates in a pinned root file, by file stem; they keep the framework's spelling.
frameworkPinnedRootExports:
  middleware: [config, middleware, default]
  proxy: [config, proxy, default]
  instrumentation: [register, onRequestError]
  instrumentation-client: [onRouterTransitionStart]
---
# Folders, units, apps and packages

Which directory and which file a piece of front-end code gets. The paths are the slots of
[hfs/slots.yaml](../../hfs/slots.yaml); this topic gives the reasons and the choices the slots leave.

## FE-FOLDER-1 Every source file sits in its tier folder

All product source is `fe/apps/<app>/src/` with `app/` (route files, `[locale]/providers.tsx`, `globals.css` and the optional shared `site.fragment.css`),
`features/{pages,layouts,overlays}/<Name>/`, `components/{blocks,frames,composites,branches,leaves}/<Name>/`, `hooks/`,
`redux/` and `modules/<capability>/`; only the framework-pinned files (front matter) sit beside them, and the request
interceptor is `proxy.ts`, never `middleware.ts`.

Why: one fixed shape per app leaves no undeclared home for a helper, so nothing is written twice.

- When a file such as `config.ts` or `i18n/request.ts` sits in the source root → move it into its module and point
  `next.config.ts` at the new path.

Enforced by: R01 (`slot-undeclared`), R91 (`frontend-source-layout`, `route-tree-holds-routes-only`), R54, R94 (machine `fe-slot-allows`).

## FE-FOLDER-2 A unit folder holds `index.tsx`, an optional `component.tsx` and an optional `classNames.ts`

A connected block, page, layout or overlay keeps the two halves of [function.md](function.md) FE-FUNCTION-2, `X` in
`index.tsx` and `XBase` with its `XBaseProps` in `component.tsx`; a frame, composite, branch or leaf is `index.tsx` alone; `classNames.ts` exists when the unit
writes layout classes. A block that renders a Fragment may keep its `<kebab-name>.fragment.css` beside the TSX ([FE-CSS-4](ui.md#fe-css-4-one-global-stylesheet-per-web-app)). Each file stays within its slot budget.

Why: stable basenames make both halves findable without opening a file, and a helper in a component folder is
invisible to the next author who needs it.

Enforced by: R91 (`surface-folder-two-files-only`, `no-helper-folder-in-components`, `export-matches-folder`),
R92 (`base-import-pair`), R65 (`component-line-budget`), R20 (`file-size-growth`).

## FE-FOLDER-3 `hooks/` holds hooks; everything else is a module

`hooks/` holds one hook per `use*.ts` file, a function that calls a hook (React, SWR, Redux, a listed library hook or
the app's own hook, resolved by symbol), in its families (`swr`, `rhf`, `zustand/<store>`, `effects` with its
`*SideEffect.tsx`, `reuseables`, `socketio`) and in `hooks/<domain>/` with an `index.ts` and at most one
`<domain>.shared.ts` for that domain's constants, view types and pure helpers, and the server readers `<name>.server.ts` of a page's
head and preview image ([data.md](data.md) FE-DATA-HEAD); the transport, session, toast,
environment, routes, i18n, storage and brand each live in their `modules/<capability>`.

Why: saying what a hooks folder is also says where everything else goes, so no transport hides in a hook and no helper
is copied.

Enforced by: R56 (`hooks-folder-holds-hooks-only`, `hooks-are-hooks`, `hook-location`), R49 (`no-env-outside-config`),
R21 (`duplicate-code`, `duplicate-symbol`).

## FE-FOLDER-4 Every app has its boundary files

Every app has `app/global-error.tsx` and, under `app/[locale]/`, `layout.tsx`, `error.tsx`, `not-found.tsx` and
`loading.tsx`, plus an `error.tsx` and a `loading.tsx` for each route group whose regions fail or wait on their own
([boundaries.md](boundaries.md)); a redirect from an old URL lives in `next.config.ts` `redirects()`.

The `loading.tsx` and `error.tsx` of the locale may sit in a route group directly under `[locale]`, and they should: a
`loading.tsx` at `[locale]` itself wraps the `[...rest]` catch-all, so Next starts streaming a 200 before `notFound()` runs
and every unknown address is a soft 404 with the default title. The shape is `app/[locale]/(pages)/{page,loading,error}.tsx`
(with every page of the app beside them), `app/[locale]/[...rest]/page.tsx` calling `notFound()`, and
`app/[locale]/not-found.tsx` exporting its `generateMetadata`, the last two outside the group. A `loading.tsx` still at
`[locale]` is accepted and reported as info with this move.

Why: without a boundary a render error blanks the page and a slow segment shows nothing.

Enforced by: R53 (machine `error-boundary-missing`), R02.

## FE-FOLDER-5 A package's second entry is `src/entries/<name>.ts`, declared in `exports`

A shared UI package has one root entry, `src/index.ts`. It may declare more entries, and each has one place and one declaration:
the file is `src/entries/<name>.ts` (one folder, one file per entry, kebab-case name, `.ts`), and `package.json` `exports` holds
`"./<name>"` pointing at `./dist/entries/<name>.d.ts` and `./dist/entries/<name>.js`. `entries/` is the one folder of a package
`src/` that is not a tier folder, it holds exactly the files its `exports` map declares, and nothing else sits beside the tier
folders but `index.ts`. An entry declared this way is server-safe by definition ([boundaries.md](boundaries.md) FE-BOUNDARY-2): it exists so a
Server Component can import part of the package without the hook code of the root barrel entering the server graph, and it re-exports
only what is safe there.

Why: the root barrel re-exports hook-using composites, and a Server Component that imports one name from it pulls them all into the
server graph; `"use client"` on a composite is refused ([boundaries.md](boundaries.md) FE-BOUNDARY-2), so the fix is a second, narrower
entry. A frame or composite folder that carries such an entry in disguise (`src/frames/Isomorphic/index.ts`) is a barrel pretending
to be a unit, and the next author cannot find it by its path.

- When an app imports a package only for plain functions, constants, types or server-renderable components and the root barrel poisons
  the server graph → add `src/entries/isomorphic.ts` re-exporting those names and the `"./isomorphic"` key, then import
  `<package>/isomorphic`.
- When an entry must also hold a hook-using composite → it is not server-safe unless the composite sits behind a `"use client"` module (a legal boundary, re-export its component); leave a bare hook-using name to the root barrel.

```json
{
  "exports": {
    ".": { "types": "./dist/index.d.ts", "default": "./dist/index.js" },
    "./isomorphic": { "types": "./dist/entries/isomorphic.d.ts", "default": "./dist/entries/isomorphic.js" }
  }
}
```

Enforced by: R91 (`frontend-source-layout`: exactly the declared files of `src/entries/`), R63 (machine `package-shape`: the key, its
targets and the source file), R55 (`server-safe-entry`: the reach, [boundaries.md](boundaries.md) FE-BOUNDARY-2).

## FE-APPS-1 One independent app per audience

Each app is `fe/apps/<app>/`, a private npm workspace declared in `hfs.json` `sides.fe.apps`, with its own required
modules (`config`, `i18n`, `routes`) and catalogs; a draft or preview of an app is a branch or a preview deployment,
never a second app folder with the same routes.

Why: independent apps build, deploy and fail separately, and a copied route tree diverges byte by byte.

Enforced by: R64 (`app-isolation`), R144 (hfs `monorepo`); a draft app folder is review only.

## FE-PACKAGES-1 A shared package builds to `dist` and exports named symbols

A shared package is `fe/packages/<pkg>/` with `package.json` whose `exports` point at `dist/*.js` and `.d.ts`, a
`build` script (`tsc -p tsconfig.build.json`) and `src/index.ts` plus one source file per declared subpath export (a UI package keeps each in `src/entries/<name>.ts`, FE-FOLDER-5).

Why: a package that ships source depends on its consumer's compiler, and a declared export with no file breaks the
first consumer that reaches for it.

```json
{
  "name": "@<project>/i18n",
  "private": true,
  "type": "module",
  "exports": {
    ".": { "types": "./dist/index.d.ts", "default": "./dist/index.js" },
    "./proxy": { "types": "./dist/proxy.d.ts", "default": "./dist/proxy.js" }
  },
  "scripts": { "build": "tsc -p tsconfig.build.json" }
}
```

Enforced by: R63 (machine `package-shape`), R30 (`package-export-bypass`), R25 (`dead-exports`).

## FE-PACKAGES-2 A shared package draws only with the grammar

A shared front-end package holds transport, the i18n description of the languages (the stack itself is `@starci/next-i18n`'s, FE-I18N-1), catalogs, types, pure data and logic, and the context
provider and hooks over its own client (a provider draws nothing). It owns no visual of its own: no class string, colour
or world lifecycle, and no component built from anything but the grammar's. A root package
([project/README.md](../../project/README.md) PROJECT-3) draws its screens with grammar components alone: every `.tsx`
file of its source, and every slot the project declares `lint: "fe"` for it
([project/lint.md](../../project/lint.md) PROJECT-LINT-3), is judged from the app root's managed `eslint.config.mjs`
by the front-end canon and the grammar lint with the rules of the front end; a visual two apps share belongs to the
grammar. A renderer of a root package (a `.tsx` file of its source) holds presentation only: it maps rows to
components, chooses what to show and formats. Data computation, aggregation, date math, a comparison of two data values and a mutation outside a declared action live in a measured `.ts` module it calls (BE-TEST-13), since the unit run measures `.ts` only.

Why: a second visual owner beside the grammar is a fork of the design system, and drawing with the grammar's own parts
adds none.

Enforced by: R91 (`monorepo-tier-belongs-to-its-side`), R63 (machine `package-shape`), the front-end canon and the
grammar lint over the package view (`starciFePackagesConfig`, the family's `<family>GrammarPackagesConfig`), R384 (`renderer-presentation-only`).

## FE-PACKAGES-3 One version of every dependency, from the declared stack

Every front-end dependency is a package of [stack/fe.yaml](../../stack/fe.yaml) or is declared in `hfs.json`
`sides.fe.extraPackages` with a reason, at the one exact version of [stack/pins.yaml](../../stack/pins.yaml) across the
root and workspace manifests.

Why: two versions of one library in one bundle give one component two behaviours, and an undeclared dependency is a
second library for a concern that already has one.

Enforced by: R244 (`fe-stack-import`), R288 (hfs `fe-stack-allowlist`); the pins are review only.
