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

import { themeFiles } from "../surface/tokens.ts"
import type { HfsView } from "../shared/hfs.ts"

/** One input of a rule that the import graph does not carry. */
export interface CrossFileInput {
  /** The published rule name (without the plugin prefix). */
  readonly rule: string
  readonly kind: "content" | "exists" | "git"
  readonly relativeTo: "file" | "side"
  readonly globs: readonly string[]
  /** Exact side-relative candidates for this source, including absent files. */
  readonly targets?: (file: string, hfs: HfsView) => readonly string[]
  /** One of these substrings must be present for the rule to consult this input. */
  readonly mentions?: readonly string[]
  /** For `git`: the line count above which the rule reads history; a file of fewer lines does not depend on it. */
  readonly minLines?: number
  /** The linted files (side-root globs) whose result depends on the input. */
  readonly appliesTo: readonly string[]
  /** The source file of this package (relative to `src/`) that performs the read; the audit checks it exists and that no reader is missing. */
  readonly reader: string
}

/** Every disk read of this canon's rules beyond the import graph. */
export const crossFileInputs: readonly CrossFileInput[] = [
  // the header or block a page owner imports is followed into the workspace packages by their manifests and entries
  { rule: "route-page-is-one-page", kind: "content", relativeTo: "side", globs: ["packages/*/package.json", "packages/*/src/**/*.{ts,tsx}"], appliesTo: ["**/*.{ts,tsx}"], reader: "lib/app-shell-owner-source.ts" },
  // a page owner is judged by the route files of its app that mount it and the layouts above them
  { rule: "page-tabs-in-header", kind: "content", relativeTo: "side", globs: ["**/src/app/**/*.{ts,tsx,js,jsx,mjs,cjs,mts,cts}"], appliesTo: ["**/src/features/pages/**/*.{ts,tsx}"], reader: "lib/page-frame.ts" },
  { rule: "page-tabs-in-header", kind: "exists", relativeTo: "side", globs: ["**/src/app", "**/src/app/**"], appliesTo: ["**/src/features/pages/**/*.{ts,tsx}"], reader: "lib/page-frame.ts" },
  { rule: "route-page-is-one-page", kind: "exists", relativeTo: "side", globs: ["**/src/app", "**/src/app/**"], appliesTo: ["**/src/features/pages/**/*.{ts,tsx}"], reader: "lib/page-frame.ts" },
  { rule: "route-page-is-one-page", kind: "content", relativeTo: "side", globs: ["**/src/app/**/*.{ts,tsx,js,jsx,mjs,cjs,mts,cts}"], appliesTo: ["**/src/features/pages/**/*.{ts,tsx}"], reader: "lib/page-frame.ts" },
  // a console page is told from an auth page by the route files that mount its owner and the route group above them
  { rule: "page-breadcrumbs", kind: "exists", relativeTo: "side", globs: ["**/src/app", "**/src/app/**"], appliesTo: ["**/src/features/pages/**/*.{ts,tsx}"], reader: "lib/page-frame.ts" },
  { rule: "page-breadcrumbs", kind: "content", relativeTo: "side", globs: ["**/src/app/**/*.{ts,tsx,js,jsx,mjs,cjs,mts,cts}"], appliesTo: ["**/src/features/pages/**/*.{ts,tsx}"], reader: "lib/page-frame.ts" },
  // the page owner is judged by the blocks it renders as its root (a block that draws the Page, its own sub-blocks and the feature files it imports): a changed block re-judges the owner
  { rule: "route-page-is-one-page", kind: "content", relativeTo: "side", globs: ["**/src/components/{blocks,frames,composites,branches,leaves}/**/*.{ts,tsx}", "**/src/features/**/*.{ts,tsx}"], appliesTo: ["**/src/features/pages/**/*.{ts,tsx}", "**/src/app/**/*.{ts,tsx}"], reader: "lib/page-frame.ts" },
  // the theme an app defines its tokens in: the route slot's globals.css and the brand slot's brand.css
  { rule: "no-unresolved-token-class", kind: "content", relativeTo: "side", globs: ["**/globals.css", "**/brand.css"], appliesTo: ["**/*.{ts,tsx}"], reader: "surface/tokens.ts",
    // Static literals, templates and JSX can spell a prefix directly, through an escape, or through an entity.
    targets: themeFiles, mentions: ["max-w-app-", "max-h-", "min-h-", "\\", "&"],
  },
]
