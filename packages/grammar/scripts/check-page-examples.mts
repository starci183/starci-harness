/**
 * Keeps the model pages of contexts/grammar/<family>/page true to the files in src/stories/pages/<family>, which an agent opens and copies from. It fails
 * when a page file stands in no `code`, a `code` or a picture has no file, a picture is named nowhere, a page has no story, or a page imports something an
 * app cannot: `node scripts/check-page-examples.mts [family]`. How an import reads in an app is contexts/grammar/rule/map/map.example-import.yaml.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"

const PACKAGE = join(import.meta.dirname, "..")
const ROOT = join(PACKAGE, "..", "..")
const STORIES = join(PACKAGE, "src", "stories")
const EXAMPLES = join(STORIES, "pages")
const read = (path: string): string => readFileSync(path, "utf8").replaceAll("\r\n", "\n")
const { exports: published } = JSON.parse(read(join(PACKAGE, "package.json"))) as { readonly exports: Readonly<Record<string, unknown>> }
const { parseYaml } = (await import(pathToFileURL(join(ROOT, "packages/hfs/runtime/engine/yaml.mjs")).href)) as { readonly parseYaml: (text: string) => unknown }
const stories = readdirSync(STORIES).filter((file) => /^PageExamples.*\.stories\.tsx$/u.test(file)).map((file) => read(join(STORIES, file))).join("\n")
const wanted = process.argv.slice(2)

const problems: string[] = []

interface ModelPage {
    readonly code?: readonly string[]
    readonly pictures?: readonly Readonly<Record<string, string>>[]
}

/** Whether an app can write this import of a page file: react, a page beside it, a Tabler icon, or a published entry of the package. */
const isOpenToApps = (from: string, family: string): boolean => {
    if (from === "react" || from.startsWith("./") || from.endsWith("/core/leaf/Icon/tabler.js")) return true
    const path = from === "../../../common/index.js" ? family : /^(?:\.\.\/){3}(.+)\/index\.js$/u.exec(from)?.[1]
    return path !== undefined && `./${path}` in published
}

/** The two sides of what must match: what the pages name, and what is there. */
const compare = (named: ReadonlySet<string>, there: readonly string[], where: string): void => {
    for (const name of named) if (!there.includes(name)) problems.push(`${where} names ${name}, which does not exist`)
    for (const name of there) if (!named.has(name)) problems.push(`${where} does not name ${name}`)
}

for (const family of readdirSync(EXAMPLES).filter((name) => wanted.length === 0 || wanted.includes(name))) {
    const docs = join(ROOT, "contexts", "grammar", family)
    const where = `contexts/grammar/${family}/page/`
    const pages = readdirSync(join(docs, "page")).filter((file) => file.endsWith(".yaml")).map((file) => (parseYaml(read(join(docs, "page", file))) as { readonly data?: ModelPage }).data ?? {})
    const files = readdirSync(join(EXAMPLES, family)).filter((file) => file.endsWith(".tsx"))
    compare(new Set(pages.flatMap((page) => page.code ?? [])), files.map((file) => `packages/grammar/src/stories/pages/${family}/${file}`), where)

    const pictures = join(docs, "pages")
    const shown = pages.flatMap((page) => page.pictures ?? []).flatMap(({ says: _says, ...widths }) => Object.values(widths))
    compare(new Set(shown), existsSync(pictures) ? readdirSync(pictures) : [], where)

    for (const [, page] of read(join(EXAMPLES, family, "index.ts")).matchAll(/\b(\w+Page)\b/gu)) if (!stories.includes(`<${String(page)} `)) problems.push(`${String(page)} of pages/${family} has no story in PageExamples*.stories.tsx`)

    for (const file of files) for (const [, from] of read(join(EXAMPLES, family, file)).matchAll(/ from '([^']+)'/gu)) if (!isOpenToApps(String(from), family)) problems.push(`pages/${family}/${file} imports ${String(from)}, which an app cannot`)
}

for (const problem of problems) process.stderr.write(`${problem}\n`)
if (problems.length > 0) process.exitCode = 1
