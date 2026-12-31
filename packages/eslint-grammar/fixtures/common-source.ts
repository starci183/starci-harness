/**
 * Resolves `@starci/eslint-grammar` to this package's source for every spec process, and for the sibling canon's source the specs load.
 *
 * Why: `.npmrc` sets `install-links=true`, so `npm install` copies `file:` packages into `node_modules` as they stood when installed, before `dist/`
 * is built (it is untracked). The canon's `lib/*.mjs` re-exports of this package's shared readers would then point at files that are not there.
 * Reading this package's source makes the specs run from any worktree with no build and no relink, and tests what the branch holds.
 *
 * It also keeps one compile cache for the spec processes of a run: each of them loads TypeScript, ESLint and the canons' sources again, and the
 * cache lets all but the first ones skip compiling them. It lies in the run's temporary folder (spec-temp.mts) and goes with it. The parent of the
 * run keeps none: it would write it after that folder is removed.
 */
import { enableCompileCache, register } from "node:module"

if (process.env["NODE_TEST_CONTEXT"] !== undefined) enableCompileCache()
register("./common-source-hooks.ts", import.meta.url)
