/**
 * Keeps contexts/grammars/<family>/layout.md true to the whole pages in src/stories/pages/<family>, which an agent opens and copies from. It fails when a page has no link,
 * a link or a picture has no file, a picture is not named, a page has no story, or a page imports something an app cannot. Between `<!-- imports -->` and
 * `<!-- /imports -->` it writes how each import of the pages reads in an app: `node scripts/sync-page-examples.mts [family]` writes, `--check` fails when it differs.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { basename, join } from "node:path"

const PACKAGE = join(import.meta.dirname, "..")
const STORIES = join(PACKAGE, "src", "stories")
const EXAMPLES = join(STORIES, "pages")
const DOCS = join(PACKAGE, "..", "..", "contexts", "grammars")
const read = (path: string): string => readFileSync(path, "utf8").replaceAll("\r\n", "\n")
const { exports: published } = JSON.parse(read(join(PACKAGE, "package.json"))) as { readonly exports: Readonly<Record<string, unknown>> }
const stories = readdirSync(STORIES).filter((file) => /^PageExamples.*\.stories\.tsx$/u.test(file)).map((file) => read(join(STORIES, file))).join("\n")
const isCheck = process.argv.includes("--check")
const wanted = process.argv.slice(2).filter((argument) => !argument.startsWith("--"))

const problems: string[] = []

/** What an app writes for an import of a page file; undefined when the app needs no other words (react, a page beside it), null when it has no way to get it. */
const appImport = (from: string, family: string): readonly [string, string] | null | undefined => {
    if (from === "react" || from.startsWith("./")) return undefined
    if (from.endsWith("/core/leaf/Icon/tabler.js")) return [`TablerX as IconX from '${from}'`, "IconX from '@tabler/icons-react'"]
    const path = from === "../../../common/index.js" ? family : /^(?:\.\.\/){3}(.+)\/index\.js$/u.exec(from)?.[1]
    return path !== undefined && `./${path}` in published ? [`'${from}'`, `'@starci/grammar/${path}'`] : null
}

for (const family of readdirSync(EXAMPLES).filter((name) => wanted.length === 0 || wanted.includes(name))) {
    const folder = join(EXAMPLES, family)
    const doc = join(DOCS, family, "layout.md")
    const name = `contexts/grammars/${family}/layout.md`
    const before = read(doc)
    const files = readdirSync(folder).filter((file) => file.endsWith(".tsx"))

    const linked = new Set([...before.matchAll(/\]\(((?:\.\.\/)+packages\/grammar\/src\/stories\/pages\/[^)#]+)\)/gu)].map((match) => String(match[1])))
    for (const link of linked) if (!existsSync(join(DOCS, family, link))) problems.push(`${name} links ${link}, which does not exist`)
    for (const file of files) if (!linked.has(`../../../packages/grammar/src/stories/pages/${family}/${file}`)) problems.push(`${name} does not link ${file}`)

    const shown = new Set([...before.matchAll(/\]\((pages\/[^)#]+)\)/gu)].map((match) => String(match[1])))
    const pictures = join(DOCS, family, "pages")
    for (const picture of shown) if (!existsSync(join(DOCS, family, picture))) problems.push(`${name} shows ${picture}, which does not exist`)
    for (const picture of existsSync(pictures) ? readdirSync(pictures) : []) if (!shown.has(`pages/${picture}`)) problems.push(`${name} does not name pages/${picture}`)

    for (const [, page] of read(join(folder, "index.ts")).matchAll(/\b(\w+Page)\b/gu)) if (!stories.includes(`<${String(page)} `)) problems.push(`${String(page)} of pages/${family} has no story in PageExamples*.stories.tsx`)

    const rows = new Map<string, string>()
    for (const file of files) for (const [, from] of read(join(folder, file)).matchAll(/ from '([^']+)'/gu)) {
        const row = appImport(String(from), family)
        if (row === null) problems.push(`pages/${family}/${file} imports ${String(from)}, which an app cannot`)
        else if (row !== undefined) rows.set(...row)
    }
    const table = ["| In the file | In an app |", "| --- | --- |", ...[...rows].sort(([a], [b]) => a.localeCompare(b, "en")).map(([from, to]) => `| \`${from}\` | \`${to}\` |`)].join("\n")
    const block = /<!-- imports -->\n[\s\S]*?<!-- \/imports -->/u
    if (!block.test(before)) problems.push(`${name} has no <!-- imports --> block`)
    const after = before.replace(block, () => `<!-- imports -->\n${table}\n<!-- /imports -->`)
    if (after === before) continue
    if (isCheck) problems.push(`the import table of ${name} is out of date: run \`node scripts/${basename(import.meta.filename)}\``)
    else writeFileSync(doc, after)
}

for (const problem of problems) process.stderr.write(`${problem}\n`)
if (problems.length > 0) process.exitCode = 1
