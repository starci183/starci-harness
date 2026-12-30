/** Preloaded into every spec process of this canon (see `npm test`): runs each rule of the canon under the file-system recorder of the shared back-end fixtures. */
import { createRequire } from "node:module"
import { RuleTester } from "eslint"
import ts from "typescript"
import { installFsAudit, packageRootOf } from "../../eslint-canon-be/fixtures/fs-audit.ts"
import { crossFileInputs } from "../src/lib/cross-file-inputs.ts"

// A spec that never uses RuleTester has no dependency on the registry or its project graph.
const load = createRequire(import.meta.url)

/** `@/x` is `<app>/src/x` for the file that imports it: the alias every app's tsconfig declares and a fixture's does not. */
const alias = (specifier: string, file: string): string | null => {
  const at = file.replaceAll("\\", "/").lastIndexOf("/src/")
  return specifier.startsWith("@/") && at >= 0 ? `${file.replaceAll("\\", "/").slice(0, at)}/src/${specifier.slice(2)}` : null
}

installFsAudit({
    name: "@starci/eslint-canon-fe",
    get rules() { return (load("../src/index.ts") as typeof import("../src/index.ts")).rules },
    get exempt() { return Object.keys((load("../src/boundary/project-graph/project-graph.ts") as typeof import("../src/boundary/project-graph/project-graph.ts")).rules) },
    inputs: crossFileInputs, packageRoot: packageRootOf(import.meta.url), RuleTester, ts, alias,
})
