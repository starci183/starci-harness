/**
 * The files a rule of this canon reads that ESLint's own import graph does not carry.
 *
 * The result cache of `starci app check --gate lint` (contexts/work/lane.md) re-lints a file when it or a file it reaches through imports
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

/** Every disk read of this canon's rules beyond the import graph. */
const ROOT_PAGE_INPUTS = ["**/src/app/**/*.{ts,tsx}", "**/src/features/**/*.{ts,tsx}", "**/src/components/{blocks,frames,composites,branches,leaves}/**/*.{ts,tsx}", "packages/*/package.json", "packages/*/src/**/*.{ts,tsx}"] as const
const ROOT_PAGE_DEPENDANTS = ["**/src/components/blocks/**/*.{ts,tsx}"] as const

export const crossFileInputs: readonly CrossFileInput[] = [
  ...["tier-children", "base-props-atom"].flatMap((rule): CrossFileInput[] => [
    { rule, kind: "content", relativeTo: "side", globs: ROOT_PAGE_INPUTS, appliesTo: ROOT_PAGE_DEPENDANTS, reader: "lib/owner-source.ts" },
    { rule, kind: "content", relativeTo: "side", globs: ROOT_PAGE_INPUTS, appliesTo: ROOT_PAGE_DEPENDANTS, reader: "lib/root-page.ts" },
    { rule, kind: "exists", relativeTo: "side", globs: ["**/src/app", "**/src/app/**"], appliesTo: ROOT_PAGE_DEPENDANTS, reader: "lib/root-page.ts" },
  ]),
  // the manifest name of the package that owns the linted file (the nearest package.json upward)
  { rule: "no-grammar-shim", kind: "content", relativeTo: "side", globs: ["**/package.json", "../package.json"], appliesTo: ["**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}"], reader: "ui/grammar-shim.ts" },
  // an operation import is told from a workspace package by that package's manifest and entry
  { rule: "operations-only-in-swr-hooks", kind: "content", relativeTo: "side", globs: ["packages/*/package.json", "packages/*/src/**/*.{ts,tsx}"], appliesTo: ["**/*.{ts,tsx}"], reader: "data/swr-family.ts" },
  { rule: "subscription-refetches-snapshot", kind: "content", relativeTo: "side", globs: ["packages/*/package.json", "packages/*/src/**/*.{ts,tsx}"], appliesTo: ["**/*.{ts,tsx}"], reader: "data/swr-family.ts" },
  // an over-budget file is compared with its size at the merge-base with the base branch
  // a version after a vendor's name passes when the app declares that vendor's mark (`statics/vendors/` beside hfs.json, from the side or the root)
  { rule: "no-version-in-name", kind: "exists", relativeTo: "side", globs: ["statics/vendors", "statics/vendors/*", "../statics/vendors", "../statics/vendors/*"], appliesTo: ["**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}"], reader: "lib/version-name.ts" },
  { rule: "file-size-growth", kind: "git", relativeTo: "side", globs: [], minLines: HISTORY_MIN_LINES, appliesTo: ["**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}"], reader: "code/size-growth.ts" },
]
