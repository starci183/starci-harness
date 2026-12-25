# Changelog

Versioned history starts at beta; earlier history is in git.

## 9.22.29 - 2026-12-25

- Changed: the message of `control-height` names the one control height, 40 on a desk and 44 on a phone, where it said 40, and no longer offers `sm` as a smaller step: the Grammar draws none. No rule judges anything new. App follow-up: none.

## 9.22.28 - 2026-12-24

- Changed: the messages and comments name the truth that answers, `contexts/<folder>/<question>.yaml`; no rule judges anything new. App follow-up: none.
- Changed: the README and the code comments name the managed templates where they named `starci app sync`; no rule changes.

## 9.22.27 - 2026-12-24

- Changed: built and tested against @starci/hfs 6.18.79; no rule changes.

## 9.22.26 - 2026-12-24

- Changed: built and tested against @starci/hfs 6.18.78; no rule changes.

## 9.22.25 - 2026-12-23

- `starci-fe/swr-hook-family` (R285) admits one more importer of an API query: a server reader, `hooks/<domain>/<name>.server.ts`, for the head and preview picture of a public page. It opens with `import "server-only"`, exports no hook, calls queries only and never a session one, does not throw, and is imported only by a route file or by a feature's exported metadata function.
- `starci-fe/hooks-folder` admits `*.server.ts` in a domain folder of `hooks`.

## 9.22.24 - 2026-12-23

- `starci-fe/no-heading-above-card` (R354) also refuses a `SurfaceCard` with a `label` that opens with a second title (a `Heading` or a titled `Section`).

## 9.22.23 - 2026-12-22

- Added `starci-fe/no-placeholder-as-data` at error level (R367 `FE_PLACEHOLDER_AS_DATA`): a Grammar `Text` or `Heading` that prints a value inside a loading region takes the region's `isLoading`, so a placeholder is never read as data.

## 9.22.22 - 2026-12-22

Follow key and loading bindings, require the folded read’s loading state, and reject absent row keys and abort signals.

## 9.22.21 - 2026-12-20

- `file-size-growth` (R20 `HFS_SIZE_GROWTH`) reads the 2000-line file budget of @starci/hfs 6.18.42 (was 500): `size-growth.spec.ts` asserts the shipped budget is 2000 under `hardGrowth`, and its born and grew cases are sized against it. No rule, level or option changed.

## 9.22.20 - 2026-12-18

- Promoted the `COUNTING` cohort rule (`starci-fe/spacing-scale`) from `warn` to `error` (blocking) and emptied `COUNTING`.

## 9.22.19 - 2026-12-18

- `imports-first` (R462, `HFS_IMPORTS_FIRST`) at error, slot-free: every import of a module comes before its other statements, after the directive prologue only. The fix moves the imports up and never moves another statement. The plugin entry imports its appended `function-budget` law at the top, and three specs that declared a helper above their last imports now import first.

## 9.22.18 - 2026-12-18

- Added `starci-fe/no-app-inline-style` at error level: refuses inline JSX `style={...}`, imperative DOM `.style.*` mutations, and raw color literals (`#rgb`, `rgb()`, `oklch()`) in app TS/TSX source; third-party mockup palettes belong in colocated `*.fragment.css` sheets driven by `data-*` attributes.
- Scoped the frontend project-graph build per app workspace (`apps/<app>`) while dropping the redundant root `tsconfig.json`, preserved `FE_CROSS_APP_DUPLICATE` via a lightweight syntax-only cross-app token pass, and added `cacheLifetime: { glob: "Infinity" }` to `feParserOptions` so full type-aware ESLint runs locally on a nivoos app in under 3 minutes at ~4.2 GB peak RSS without loosening any rule.

## 9.22.17 - 2026-12-18

- `no-commit-in-collection-item` (CTA-6b, the lead item): one item of a `.map` may hold the view's one primary when every way to it is guarded so that ONE item is picked: the callback's index equal to a value that does not read the item (`index === 1`, `index === actions.length - 1`), or the item's React `key` expression equal to such a value (`key={path.number}` with `path.number === lead`). A flag every item may carry (`row.isLead`), all-but-one (`index === 0 ? "border" : "primary"`), a value read from the item or derived inside the callback, an `||` of guards, a Grammar item (`ListRow`, `ListBox.Item`, `GridList.Item`, `Table.Row`) and a `DataTable` `renderCell` stay refused. `single-commit-per-render` is unchanged and still counts the lead's primary. Rule id and level unchanged.

## 9.22.16 - 2026-12-17

- The canon now consumes the base instead of owning it: the shared readers (`lib/ast`, `bindings`, `scope`, `hfs`, `hfs-view`, `owner-source`, `root-page`, `page-body`, `fe-stack`, `class-text`, `typed-class-values`, `drawing-scope`, `rule`, `eslint-boundary`, `path`), the lint scope (`SOURCE_FILES`, `linterOptions`, `scopeToPackages`, `PACKAGE_*`) and the Fragment region detection (`lib/fragment`) moved to `@starci/eslint-grammar-common` 0.64.1, which this package now peers (`~0.64.0`). `@starci/eslint-canon-fe/lib/*.mjs` keeps every name as a re-export, so no consumer changes. `lib/package-root` keeps `PACKAGE_ROOT` and `OWN_RUNTIME_ROOT`; `RUNTIME_ROOT` is Common's. No rule, level or id changed.

## 9.22.15 - 2026-12-17

- Moved `starci-fe/fragment-only-library` and `starci-fe/fragment-css-import` to `@starci/eslint-grammar-common` as `starci-grammar/fragment-only-library` and `starci-grammar/fragment-css-import` (Fragment is Common's: the whole law lives in the Common Grammar lint). Rule bodies, findings and error level are unchanged; an app composing the canon and its grammar's lint resolves the same two rules at error. The canon keeps the region detection (`lib/fragment.mjs`: `isGrammarFragment`, `fragmentContext`, the same-file helper and constant exemption) because its own laws leave a region alone and it cannot depend on a Grammar package.

## 9.22.14 - 2026-12-17

- Added `starci-fe/fragment-css-import`: a `*.fragment.css` file is imported only by a module that renders a Grammar `Fragment` (recognised through the `@starci/grammar` export and its alias), or by the root-segment layout (`src/app/layout.tsx`, `src/app/[locale]/layout.tsx`) for a sheet of `src/app/`.
- A non-exported top-level `const` (a class-name string, `cn(...)` call, object or array) whose every read is inside a Fragment region counts as inside it, like an import used only there.

## 9.22.13 - 2026-12-17

- `server-safe-entry` (R55, `FE_ENTRY_REACHES_CLIENT`) treats `"use client"` as a legal boundary: an entry may re-export a `"use client"` module and the walk does not look inside it. It refuses a hook, `createContext` or a re-exported hook reached without crossing a boundary, and a non-component value re-exported from a `"use client"` module. Reads the machine of `@starci/hfs@6.18.4`.

## 9.22.12 - 2026-12-17

- `frontend-source-layout` accepts a package's declared entry files `src/entries/<name>.ts` (FE-FOLDER-5) and nothing else beside the tier folders; the new rule `server-safe-entry` (R55, `FE_ENTRY_REACHES_CLIENT`) refuses an entry that reaches a hook-using, `createContext` or `"use client"` module. Both read the machine of `@starci/hfs@6.18.3`.

## 9.22.11 - 2026-12-17

- Align `@starci/hfs` dependency range to `~6.18.0` for the `.mts` extension/script clean cut.

## 9.22.8 - 2026-12-16

- Require ESLint `>=10` (`10.17.0`), align `@typescript-eslint/*` to `^8.76.0` and `typescript` to `5.9.3`, and read `context.filename` and `context.sourceCode` directly without legacy fallbacks.

## 9.22.7 - 2026-12-16

- Describe spacing-utility counting cohort in present tense.

## 9.22.6 - 2026-12-11

- Changed: version only, for the lite-word removal and doc edits of h-no-lite and h-no-lite-2; no behaviour change.

## 9.22.5 - 2026-12-10

- Changed (train 2026-12-10): the typed fixture app names its lite connection `core` (h-multi-db); no rule changes.

## 9.22.4 - 2026-12-09

- Removed (owner 2026-12-09, with @starci/grammar 0.64.63): the Freestyle exemption (`lib/freestyle`, `exemptFreestyle`). `no-raw-brand-value`, `no-inline-class-name`, `no-spacing-utility`, `no-app-surface-paint`, `no-arbitrary-value` and `no-raw-font` keep only the Fragment exemption.

## 9.22.3 - 2026-11-27

- Released (train 2026-11-27): the removal of `no-native-img` (h-dedupe-checks), listed under 9.22.2, landed after 9.22.2 was published (npm's 9.22.2 is commit 3627d3358 and still holds the rule); this version carries it.

## 9.22.2 - 2026-11-25

- Removed (h-dedupe-checks, PROJECT-LINT-7): `no-native-img`, which refused a raw `<img>` a second time beside the Grammar lint's `no-raw-media` (R442) with a conflicting fix; `image-has-size` keeps `FE_NATIVE_IMAGE`.
- Changed (h-coverage-tiers): the renderer-purity rule documentation names the coverage tier and per-file floor (a comment in src/renderer-purity.ts).

## 9.22.1 - 2026-11-25

- Front-end canon lint rules for apps on @starci/hfs.
- served-locale reports an `Accept-Language` header set outside the locale link, the drawing rule names a shape union `XShape`, and every rule has one id.
