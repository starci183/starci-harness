/** Preloaded into every spec process of this canon (see `npm test`): runs each rule of the canon under the file-system recorder of ./fs-audit.ts. */
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { RuleTester } from "eslint"
import ts from "typescript"
import { crossFileInputs } from "../src/lib/cross-file-inputs.ts"
import { noted } from "../src/lib/foreign.ts"
import { installFsAudit, packageRootOf } from "./fs-audit.ts"

// The registry and its project graph load only when a rule read a file its own name does not account for: the spec of one rule depends on that rule, not on all.
const load = createRequire(import.meta.url)

// Every spec file is a process of its own that compiles TypeScript and ESLint again: the processes the run starts after this line keep V8's bytecode in the run's
// temporary folder (spec-temp.mts removes it with the run).
process.env["NODE_COMPILE_CACHE"] ??= join(tmpdir(), "compile-cache")

installFsAudit({
    name: "@starci/eslint-canon-be",
    get rules() { return (load("../src/index.ts") as typeof import("../src/index.ts")).rules },
    get exempt() { return Object.values((load("../src/architecture/project-graph/project-graph.ts") as typeof import("../src/architecture/project-graph/project-graph.ts")).rules) },
    publish: (rule) => { noted({ rule }) },
    inputs: crossFileInputs, packageRoot: packageRootOf(import.meta.url), RuleTester, ts,
})
