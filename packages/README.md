# packages

The packages StarCi apps install from npm: the quality canon, the Grammar and its lint families, the app implementation behind `starci app`, the shared front-end and back-end libraries, and the AI pool router. Whenever a runtime capability is general across apps, it is built and shipped here as a reusable `@starci/<name>` package (consumed through a thin glue module in each app), never duplicated boilerplate across app repositories ([CONTRIBUTING.md](../CONTRIBUTING.md) CONTRIB-22). Each folder is its own npm package: install, build and test it inside its folder (`npm ci`, `npm run build --if-present`, then `npm test`). A spec may read a sibling package's fixtures or source by relative path (`../eslint-canon-be/fixtures/...`, `../eslint-canon-fe/src/index.ts`, `../grammar/src`), and a package whose published dependency is a sibling of this folder installs that sibling as a `file:../<name>` dev dependency under `install-links=true` (its `.npmrc`), so npm copies it instead of linking it; install and build the siblings a package needs before testing it, deps first (npm packs a `file:` copy from its sibling's folder, so the sibling's `dist/` must exist first); `starci release affected` lists that build order per package.

`@starci/hfs/runtime/` is the one runtime of the app laws (the slot manifest, the rule catalog, the canon pins, the failure codes, the architecture machine): its canonical code is `hfs/runtime/**/*.mts`, built to `.mjs` by the HFS build. `eslint-canon-be`, `eslint-canon-fe` and `eslint-grammar-common` (and, through it, `eslint-grammar-core` and `eslint-grammar-offset-pop`) read it at run time from the installed `@starci/hfs` (`@starci/hfs/runtime/*`, their `RUNTIME_ROOT`), which they peer by a same-minor range, and bundle no copy of it: an hfs data change releases hfs alone. A canon's own `runtime/` keeps only the files hfs does not ship (its project graph rule, the jsdoc, sonar and next helpers, the knowledge grammar-core cites), listed under `own` in its `runtime/bundle.json`; `node scripts/sync-bundles.mjs --check` in `hfs` keeps that list true. The canon pins name each `@starci` package by its folder here (`source: packages/<name>/package.json`) at that folder's version, or a same-minor `range` for the Grammar family and the two canons (`packages/hfs/src/canon-pins.spec.mts` holds both). The CLI is not pinned there: an app's `starci-harness` is the version of the CLI that runs `@starci/hfs` (`runtime/scripts/hfs/canon-pins.mjs`), since the CLI depends on `@starci/hfs` exactly.

## Grammar family versions

`grammar`, `eslint-grammar-common`, `eslint-grammar-core` and `eslint-grammar-offset-pop` share the Grammar's minor line (`0.64.x`); the lint packages carry their own patch. A change to the Common lint (`eslint-grammar-common`) is a minor of the family; a family entry (`core`, `offset-pop`) only selects a family over Common and adds no rule. The line-sharing spec in `eslint-grammar-common/src/index.spec.ts` enforces this release contract, and `eslint-grammar-core` and `eslint-grammar-offset-pop` hold the same line and their peer on Common in their own specs. A patch releases the family alone: the canon pins give it a same-minor range (`range: ~x.y.z` beside `version` in `hfs/runtime/knowledge/hfs/canon-pins.yaml`), which R15 and the release's sibling judgement accept, so `@starci/hfs`, the canons and the CLI do not move; a minor raises that range and releases the whole family. Which one a change is, and the release check that refuses a patch carrying a minor's change, is [contexts/grammars/contributing.md](../contexts/grammars/contributing.md) "Patch or minor".

## Build convention

Every package is TypeScript source built to JavaScript in `dist/`; no package ships hand-written JavaScript or a hand-written `.d.ts`.

- **Source.** Code lives in `src/` as `.ts` and imports a sibling file by its `.ts` name (`./scope.ts`); the build rewrites the specifier to `./scope.js`: tsc does it in the JavaScript, and a package whose source imports `.ts` follows `tsc` with the declaration step that does it in `dist/**/*.d.ts` (ai-router's `build` is the reference; it uses `\x22`, never `$1` or `\"`, so sh and cmd read it alike). CI refuses a built declaration that still names a `.ts` file. Data that is input, never compiled (lint fixtures, CSS fixtures, app templates, YAML, the bundled `runtime/` copies), stays outside `src/` and is shipped or copied as it is. An untyped module the code imports (a `runtime/` copy, a sibling not yet converted) is typed by one ambient declaration file in `src/`, never by `any` or a suppression.
- **tsconfig.** `tsconfig.json` extends `@starci/tsconfig/package-esm.json` (ES modules) or `@starci/tsconfig/package-cjs.json` (a package jest or prettier loads with `require`: `jest-preset`, `prettier-config`), sets `noEmit` and includes `src` with its specs; it is the `typecheck`. `tsconfig.build.json` extends it, turns emit on and excludes the specs. The presets hold every strictness flag and anchor `rootDir` at `src/` and `outDir` at `dist/`, so a package config restates neither, except a CommonJS package, whose `tsconfig.json` sets `rootDir: "."` to typecheck `test/` beside `src/` and whose `tsconfig.build.json` sets it back to `src`. `@starci/tsconfig` is a `file:../tsconfig` dev dependency.
- **Build.** `npm run build` removes `dist/` and runs `tsc -p tsconfig.build.json` (then generates or copies the package's data, if it has any). `prepack` runs `build`, so `npm pack` and `npm publish` always ship a fresh `dist/`.
- **Manifest.** `main`, `types`, `exports` and `bin` point into `dist/`, every public specifier unchanged, and `files` ships `dist/` plus the generated or bundled data the code reads, nothing from `src/`.
- **Specs.** The Grammar keeps none ([contexts/ui/proof.md](../contexts/ui/proof.md) GRAMMAR-NO-TESTS): its `npm test` is typecheck, static checks, lint and build. Elsewhere a spec is `*.spec.ts` and `npm test` runs `typecheck` first. An ES-module package keeps its specs beside their subjects in `src/` and runs them on the source: Node strips the types, which is why the source holds only erasable syntax (`verbatimModuleSyntax`, `erasableSyntaxOnly`). A CommonJS package compiles `export =` and `import` to `require`, which Node cannot run from source, so its `test` builds first and its specs (in `test/`, an ES-module folder) load the built `dist/` the way jest or prettier does. A package with nothing to build (`tsconfig`) keeps its spec at its root.
- **Paths.** A file found through `import.meta.url` or `__dirname` is resolved from the package root, which sits one level above both `src/` and `dist/` at the same depth, so one relative path works from the source and from the build.
- **CI.** `.github/workflows/ci.yml` tests each package a change affects in its own job, after installing and building the siblings it needs (`starci release affected`), and refuses a built declaration that names a `.ts` file.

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
| [`@starci/eslint-grammar-common`](eslint-grammar-common/README.md) | lint of the Common layer, the base of every Grammar lint |
| [`@starci/eslint-grammar-core`](eslint-grammar-core/README.md) | lint entry of the `core` family |
| [`@starci/eslint-grammar-offset-pop`](eslint-grammar-offset-pop/README.md) | lint entry of the `offset-pop` family |
| [`@starci/hfs`](hfs/README.md) | the implementation behind `starci app`: scaffold, check, stack, db |
| [`@starci/gallery`](gallery/README.md) | the screenshot gallery of an app, with the canvas frames beside the real shots |
| [`@starci/heroicons`](heroicons/README.md) | the icons `@heroicons/react` lacks, in its style |
| [`@starci/next-data`](next-data/README.md) | data helpers of a front end over SWR |
| [`@starci/next-i18n`](next-i18n/README.md) | the next-intl stack of a front end |
| [`@starci/event-stream`](event-stream/README.md) | Server-Sent Events client |
| [`@starci/visual-effects`](visual-effects/README.md) | visual effects on an overlay canvas, confetti first |
| [`@starci/nest-kit`](nest-kit/README.md) | back-end building blocks no capability owns: module definitions, failure classes |
| [`@starci/auth`](auth/README.md) | sign-in: server module, OIDC, front-end clients and test doubles |
| [`@starci/bus`](bus/README.md) | event bus with outbox, inbox and EventEmitter or NATS transports |
| [`@starci/object-storage`](object-storage/README.md) | S3-compatible object storage |
| [`@starci/mail`](mail/README.md) | outgoing mail over SMTP |
| [`@starci/swarm`](swarm/README.md) | Docker Swarm jobs, secrets and services |
| [`@starci/kubernetes`](kubernetes/README.md) | Kubernetes jobs, secrets, workloads and RBAC |
| [`@starci/seed`](seed/README.md) | the data standard: standard seed and backup seed |
| [`@starci/test-world`](test-world/README.md) | the shared e2e world of a back end |
| [`@starci/ai-router`](ai-router/README.md) | router and gateway for chat and embeddings across providers |
