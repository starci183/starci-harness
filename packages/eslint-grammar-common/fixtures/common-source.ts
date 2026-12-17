/**
 * Resolves `@starci/eslint-grammar-common` to this package's source for every spec process, and for the sibling canon's source the specs load.
 *
 * Why: `.npmrc` sets `install-links=true`, so `npm install` copies `file:` packages into `node_modules` as they stood when installed, before `dist/`
 * is built (it is untracked). The canon's `lib/*.mjs` re-exports of this package's shared readers would then point at files that are not there.
 * Reading this package's source makes the specs run from any worktree with no build and no relink, and tests what the branch holds.
 */
import { register } from "node:module"

register("./common-source-hooks.ts", import.meta.url)
