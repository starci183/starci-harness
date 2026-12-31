# packages

The packages StarCi apps install from npm: the quality canon, the Grammar and its lint families, the app implementation behind `starci app`, the shared front-end and back-end libraries, and the AI pool router. Whenever a runtime capability is general across apps, it is built and shipped here as a reusable `@starci/<name>` package (consumed through a thin glue module in each app), never duplicated boilerplate across app repositories ([CONTRIBUTING.md](../CONTRIBUTING.md#every-change)). Each folder is its own npm package: install, build and test it inside its folder (`npm ci`, `npm run build --if-present`, then `npm test`). A spec may read a sibling package's fixtures or source by relative path (`../eslint-canon-be/fixtures/...`, `../eslint-canon-fe/src/index.ts`, `../grammar/src`), and a package whose published dependency is a sibling of this folder installs that sibling as a `file:../<name>` dev dependency under `install-links=true` (its `.npmrc`), so npm copies it instead of linking it; install and build the siblings a package needs before testing it, deps first (npm packs a `file:` copy from its sibling's folder, so the sibling's `dist/` must exist first); `starci release affected` lists that build order per package.

`@starci/hfs/runtime/` is the one home of the app laws. The two canons and `eslint-grammar` read it at run time from the installed `@starci/hfs`, which they peer by a same-minor range, and bundle no copy of it, so a change of its data releases hfs alone.

`grammar` and `eslint-grammar` share the Grammar's minor; the patch is each one's own. A new or stricter rule in `eslint-grammar` is a minor of both. Which one a change is: [release](../CONTRIBUTING.md#release-it).

## Build convention

Every package is TypeScript source built to JavaScript in `dist/`; no package ships hand-written JavaScript or a hand-written `.d.ts`.

- **Source.** Code lives in `src/` as `.ts` and imports a sibling file by its `.ts` name (`./scope.ts`); the build rewrites the specifier to `./scope.js`: tsc does it in the JavaScript, and a package whose source imports `.ts` follows `tsc` with the declaration step that does it in `dist/**/*.d.ts` (ai-router's `build` is the reference; it uses `\x22`, never `$1` or `\"`, so sh and cmd read it alike). Data that is input, never compiled (lint fixtures, CSS fixtures, app templates, YAML, the bundled `runtime/` copies), stays outside `src/` and is shipped or copied as it is. An untyped module the code imports (a `runtime/` copy, a sibling not yet converted) is typed by one ambient declaration file in `src/`, never by `any` or a suppression.
- **tsconfig.** `tsconfig.json` extends `@starci/tsconfig/package-esm.json` (ES modules) or `@starci/tsconfig/package-cjs.json` (a package jest or prettier loads with `require`: `jest-preset`, `prettier-config`), sets `noEmit` and includes `src` with its specs; it is the `typecheck`. `tsconfig.build.json` extends it, turns emit on and excludes the specs. The presets hold every strictness flag and anchor `rootDir` at `src/` and `outDir` at `dist/`, so a package config restates neither, except a CommonJS package, whose `tsconfig.json` sets `rootDir: "."` to typecheck `test/` beside `src/` and whose `tsconfig.build.json` sets it back to `src`. `@starci/tsconfig` is a `file:../tsconfig` dev dependency.
- **Build.** `npm run build` removes `dist/` and runs `tsc -p tsconfig.build.json` (then generates or copies the package's data, if it has any). `prepack` runs `build`, so `npm pack` and `npm publish` always ship a fresh `dist/`.
- **Manifest.** `main`, `types`, `exports` and `bin` point into `dist/`, every public specifier unchanged, and `files` ships `dist/` plus the generated or bundled data the code reads, nothing from `src/`.
- **Specs.** The Grammar keeps none: its `npm test` is typecheck, static checks, lint and build. Elsewhere a spec is `*.spec.ts` and `npm test` runs `typecheck` first. An ES-module package keeps its specs beside their subjects in `src/` and runs them on the source: Node strips the types, which is why the source holds only erasable syntax (`verbatimModuleSyntax`, `erasableSyntaxOnly`). A CommonJS package compiles `export =` and `import` to `require`, which Node cannot run from source, so its `test` builds first and its specs (in `test/`, an ES-module folder) load the built `dist/` the way jest or prettier does. A package with nothing to build (`tsconfig`) keeps its spec at its root. `hfs` keeps each spec beside the code it guards, in its verb folders and `runtime/`, and what specs share in `test/helpers` and `test/fixtures`; when a spec is named `*.heavy.spec.mts`: [proof](../CONTRIBUTING.md#prove-it).
- **Paths.** A file found through `import.meta.url` or `__dirname` is resolved from the package root, which sits one level above both `src/` and `dist/` at the same depth, so one relative path works from the source and from the build.

## The packages

What each one does, its API and its limits are in its own README.

| package | what it is |
|---|---|
| [`@starci/common`](common/README.md) | the concepts apps and packages share: `DomainError`, `Outcome`, object guards, `eachInOrder` |
| [`@starci/tsconfig`](tsconfig/README.md) | the strict TypeScript presets |
| [`@starci/prettier-config`](prettier-config/README.md) | the one Prettier config |
| [`@starci/eslint-canon-fe`](eslint-canon-fe/README.md) | front-end lint canon (TypeScript, Next.js) |
| [`@starci/eslint-canon-be`](eslint-canon-be/README.md) | back-end lint canon (Nest) |
| [`@starci/stylelint-canon`](stylelint-canon/README.md) | CSS lint canon: Grammar tokens only |
| [`@starci/jest-preset`](jest-preset/README.md) | jest config of a Nest back end and the unit test doubles |
| [`@starci/grammar`](grammar/README.md) | the Grammar a front end is drawn in: the Common contract and the families `core` and `offset-pop` |
| [`@starci/eslint-grammar`](eslint-grammar/README.md) | the Grammar lint, one package for every family |
| [`@starci/hfs`](hfs/README.md) | the implementation behind `starci app`: scaffold, check, stack, db |
| [`@starci/gallery`](gallery/README.md) | the screenshot gallery of an app, with the canvas frames beside the real shots |
| [`@starci/heroicons`](heroicons/README.md) | the icons `@heroicons/react` lacks, in its style |
| [`@starci/next-data`](next-data/README.md) | data helpers of a front end over SWR |
| [`@starci/next-i18n`](next-i18n/README.md) | the next-intl stack of a front end |
| [`@starci/execa`](execa/README.md) | External commands in a Node.js process |
| [`@starci/vendor-crypto`](vendor-crypto/README.md) | MD5 and AES-CBC, only for a format an outside vendor's API demands |
| [`@starci/event-stream`](event-stream/README.md) | Server-Sent Events client |
| [`@starci/visual-effects`](visual-effects/README.md) | visual effects on an overlay canvas, confetti first |
| [`@starci/nest-kit`](nest-kit/README.md) | back-end building blocks no capability owns: module definitions, failure classes |
| [`@starci/auth`](auth/README.md) | sign-in: server module, OIDC, front-end clients and test doubles |
| [`@starci/bus`](bus/README.md) | event bus with outbox, inbox and EventEmitter or NATS transports |
| [`@starci/kubernetes`](kubernetes/README.md) | Kubernetes of a back end: one-off Jobs, workloads, objects, exec, clusters through a tunnel, RBAC |
| [`@starci/jobs`](jobs/README.md) | background jobs of a back end: outbox, fenced claims, retries, parking, outside acts |
| [`@starci/steps`](steps/README.md) | ordered steps of one run on one machine, kept in a file: an installer or a restore that goes on where it was cut |
| [`@starci/monitor`](monitor/README.md) | metrics, errors and traces of an app, and the errors and web vitals of its pages |
| [`@starci/object-storage`](object-storage/README.md) | S3-compatible object storage |
| [`@starci/mail`](mail/README.md) | outgoing mail over SMTP |
| [`@starci/seed`](seed/README.md) | the data standard: standard seed and backup seed |
| [`@starci/test-world`](test-world/README.md) | the shared e2e world of a back end |
| [`@starci/ai-router`](ai-router/README.md) | router and gateway for chat and embeddings across providers |
