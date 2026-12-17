/**
 * Resolves `@starci/eslint-grammar-common` to the sibling package's source for every spec process of this package.
 *
 * Why: `.npmrc` sets `install-links=true`, so `npm install` copies `file:../eslint-grammar-common` into `node_modules` as it stood when installed, before
 * its `dist/` is built (it is untracked), so the `lib/*.mjs` exports the canon's readers re-export from it point at files that are not there. Reading the
 * sibling source makes the specs run from any worktree with no build and no relink, and tests what the branch holds.
 */
import { register } from "node:module"

register("./common-source-hooks.ts", import.meta.url)
