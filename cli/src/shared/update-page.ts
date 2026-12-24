import { existsSync, readFileSync } from "node:fs"
import { basename, dirname, join, relative, resolve } from "node:path"

/** The page of contexts/update an edit belongs to (contexts/update/README.md): the hook of `host guard` names it before the file is written. */

const TABLE = "contexts/update/README.md"
const GRAMMAR = "contexts/update/grammar/README.md"
const TAKE_VERSION = "contexts/update/app/take-version.md"
const TAKE_GRAMMAR = "contexts/update/app/take-grammar-version.md"

/** A pin of the harness or of a `@starci/*` package, and one of the packages whose new version changes a look. */
const PIN = /starci-harness|@starci\//
const GRAMMAR_PIN = /@starci\/(?:grammar|eslint-grammar|stylelint-canon)\b/

/** The nearest tree at or above the folder of `file` that declares itself in hfs.json, and whether it is the harness. */
const treeOf = (file: string): { readonly root: string; readonly runtime: boolean } | undefined => {
    for (let at = dirname(file); ; at = dirname(at)) {
        const declaration = join(at, "hfs.json")
        if (existsSync(declaration)) return { root: at, runtime: /"kind"\s*:\s*"runtime"/.test(readFileSync(declaration, "utf8")) }
        if (dirname(at) === at) return undefined
    }
}

const harnessPages = (path: string): readonly string[] => {
    if (/^(?:packages\/(?:grammar|eslint-grammar[^/]*)|contexts\/grammars)\//.test(path)) return [GRAMMAR]
    return /^(?:cli|contexts)\//.test(path) ? [TABLE] : []
}

const appPages = (path: string, text: string): readonly string[] => {
    if (!["package.json", "package-lock.json"].includes(basename(path)) || !PIN.test(text)) return []
    return GRAMMAR_PIN.test(text) ? [TAKE_VERSION, TAKE_GRAMMAR] : [TAKE_VERSION]
}

/**
 * The pages to read before `file` gets `text`, as absolute paths: of the harness tree the file lies in, and for an app's pin of the harness at `runtime`.
 * A file of no declared tree has none.
 */
export const updatePagesOf = (file: string, text: string, runtime: string): readonly string[] => {
    const at = resolve(file)
    const tree = treeOf(at)
    if (tree === undefined) return []
    const path = relative(tree.root, at).replaceAll("\\", "/")
    const root = tree.runtime ? tree.root : runtime
    return (tree.runtime ? harnessPages(path) : appPages(path, text)).map((page) => join(root, page).replaceAll("\\", "/"))
}
