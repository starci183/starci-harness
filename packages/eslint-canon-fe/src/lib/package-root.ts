/**
 * The package's own root, the same from the TypeScript source (`src/lib`) and from the build (`dist/lib`): both sit two
 * levels below it, so every file the package reads beside its code (the bundled `runtime/`, the fixtures) resolves here.
 */
import { fileURLToPath } from "node:url"
import { RUNTIME_ROOT } from "@starci/eslint-grammar/lib/runtime-root.mjs"

/** The folder holding this package's package.json. */
export const PACKAGE_ROOT = fileURLToPath(new URL("../..", import.meta.url))

/** The runtime of the installed @starci/hfs, read at run time (one definition, in the Grammar lint beside the shared readers). */
export { RUNTIME_ROOT }
