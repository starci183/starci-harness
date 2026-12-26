/**
 * The files a rule of this canon reads that ESLint's own import graph does not carry.
 *
 * The result cache of `starci app check --gate lint` (contexts/lane/cache/edit-reach.yaml) re-lints a file when it or a file it reaches through imports
 * changed. A rule that reads another file by path, with `fs` (a sibling, a directory listing, a manifest, a module file it follows by hand),
 * has an input the import graph cannot see, so the rule declares it here and the cache dirties the files that depend on it:
 *
 * - `content`: the rule reads the bytes of the files the globs match; a changed, added or removed match dirties the dependants.
 * - `exists`: the rule only asks whether a file is there or lists a folder; an added or removed match dirties the dependants.
 * - `git`: the rule compares the file with git history (the merge-base with the base branch), which no file holds; a change of the merge-base
 *   dirties every dependant of more than `minLines` lines (the rule reads history only for a file over its size budget). `globs` is empty.
 *
 * `globs` are relative to the linted file's folder (`relativeTo: "file"`) or to the side root, the folder of the side's `eslint.config.mjs`
 * (`relativeTo: "side"`); they use `*`, `**`, `?` and `{a,b}`, posix separators. `appliesTo` are side-root globs of the linted files that
 * depend on the input. A declaration may be wider than the read, never narrower: a too wide one costs a lint, a too narrow one a wrong answer.
 * `cross-file-inputs.spec.ts` proves the list complete: every source file that reads the disk is named here or accounted for, and a recorder of
 * file reads checks each rule's real reads against these declarations and the import graph.
 */

/** One input of a rule that the import graph does not carry. */
export interface CrossFileInput {
    /** The published rule name (without the plugin prefix). */
    readonly rule: string
    readonly kind: "content" | "exists" | "git"
    readonly relativeTo: "file" | "side"
    readonly globs: readonly string[]
    /** For `git`: the line count above which the rule reads history; a file of fewer lines does not depend on it. */
    readonly minLines?: number
    /** The linted files (side-root globs) whose result depends on the input. */
    readonly appliesTo: readonly string[]
    /** The source file of this package (relative to `src/`) that performs the read; the audit checks it exists and that no reader is missing. */
    readonly reader: string
}

/** The line count above which `file-size-growth` reads history: the soft budget of the shipped manifest (2000) is never lower than this. */
export const HISTORY_MIN_LINES = 400

const SOURCE = "{ts,tsx,mts,cts,js,jsx,mjs,cjs}"

/** Every disk read of this canon's rules beyond the import graph. */
export const crossFileInputs: readonly CrossFileInput[] = [
    // readiness: follows the module files of the controller's folders up to the side root, and the local imports of those by hand
    { rule: "ready-real", kind: "content", relativeTo: "side", globs: ["**/*.ts"], appliesTo: ["**/transport/http/**/*.ts"], reader: "health-ready.ts" },
    { rule: "ready-real", kind: "exists", relativeTo: "side", globs: ["**/*"], appliesTo: ["**/transport/http/**/*.ts"], reader: "health-ready.ts" },
    { rule: "health-signals", kind: "content", relativeTo: "side", globs: ["**/*.ts"], appliesTo: ["**/main.ts"], reader: "health-ready.ts" },
    { rule: "health-signals", kind: "exists", relativeTo: "side", globs: ["**/*"], appliesTo: ["**/main.ts"], reader: "health-ready.ts" },
    // a unit spec reads its sibling subject (value schema, value-object classes)
    { rule: "spec-builds-with-testing-module", kind: "content", relativeTo: "file", globs: ["*.ts"], appliesTo: ["**/*.spec.ts"], reader: "lib/schema-values.ts" },
    { rule: "spec-builds-with-testing-module", kind: "content", relativeTo: "file", globs: ["*.ts"], appliesTo: ["**/*.spec.ts"], reader: "lib/subject-values.ts" },
    { rule: "spec-no-new-subject", kind: "content", relativeTo: "file", globs: ["*.ts"], appliesTo: ["**/*.spec.ts"], reader: "lib/subject-values.ts" },
    // a spec and its subject must sit side by side
    { rule: "unit-test-colocated", kind: "exists", relativeTo: "file", globs: ["*.ts"], appliesTo: ["**/*.ts"], reader: "testing.ts" },
    // a module has a sibling definition and options file
    { rule: "module-definition-required", kind: "exists", relativeTo: "file", globs: ["*.module-definition.ts", "*.options.ts"], appliesTo: ["**/*.module.ts"], reader: "module-shape.ts" },
    // the dependency manifest (the app's, one level above be/); the SDK imports of every integration owner are read only to judge an integration file
    { rule: "third-party-import-owner", kind: "content", relativeTo: "side", globs: ["package.json", "../package.json"], appliesTo: [`**/*.${SOURCE}`], reader: "third-party-owner.ts" },
    { rule: "third-party-import-owner", kind: "content", relativeTo: "side", globs: [`**/*.${SOURCE}`], appliesTo: [`**/modules/integrations/**/*.${SOURCE}`], reader: "third-party-owner.ts" },
    // the app's own workspace packages (the folders its `workspaces` name, packages/* and the like) are first-party, not third-party: their names are read from their manifests
    { rule: "third-party-import-owner", kind: "content", relativeTo: "side", globs: ["../*/package.json", "../*/*/package.json"], appliesTo: [`**/*.${SOURCE}`], reader: "third-party-owner.ts" },
    { rule: "third-party-import-owner", kind: "exists", relativeTo: "side", globs: ["hfs.json", "../*", "../*/*", "../*/*/package.json"], appliesTo: [`**/*.${SOURCE}`], reader: "third-party-owner.ts" },
    // a job with `progress` needs the one job-progress door (asked of the disk), and the door needs such a job among the queue declarations
    { rule: "job-progress-shape", kind: "exists", relativeTo: "side", globs: ["src/features/realtime/job-progress/transport/sse/job-progress.controller.ts"], appliesTo: ["src/modules/queues/**/*.ts"], reader: "jobs.ts" },
    { rule: "job-progress-shape", kind: "content", relativeTo: "side", globs: ["src/modules/queues/**/*.ts"], appliesTo: ["src/features/realtime/job-progress/transport/sse/*.ts"], reader: "jobs.ts" },
    // the door also needs a registered guard that asks for access: the guard and its APP_GUARD entry, in the modules and the apps
    { rule: "job-progress-shape", kind: "content", relativeTo: "side", globs: ["src/**/*.ts", "apps/**/*.ts"], appliesTo: ["src/features/realtime/job-progress/transport/sse/*.ts"], reader: "jobs.ts" },
    // an over-budget file is compared with its size at the merge-base with the base branch
    { rule: "file-size-growth", kind: "git", relativeTo: "side", globs: [], minLines: HISTORY_MIN_LINES, appliesTo: [`**/*.${SOURCE}`], reader: "size-budget.ts" },
]
