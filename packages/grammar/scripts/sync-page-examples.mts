/**
 * Keeps the code blocks of contexts/grammars/layout/<family>.md equal to src/stories/pages/<family>/<page>.tsx, so the pages an agent copies from are pages that
 * compile. `node scripts/sync-page-examples.mts` writes the documents; `--check` fails when one differs.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const EXAMPLES = join(import.meta.dirname, "..", "src", "stories", "pages")
const DOCS = join(import.meta.dirname, "..", "..", "..", "contexts", "grammars", "layout")
const read = (path: string): string => readFileSync(path, "utf8").replaceAll("\r\n", "\n")

for (const family of readdirSync(EXAMPLES)) {
    const doc = join(DOCS, `${family}.md`)
    const pages = new Map(readdirSync(join(EXAMPLES, family)).filter((file) => file.endsWith(".tsx")).map((file) => [file.slice(0, -4), read(join(EXAMPLES, family, file)).replaceAll("'../../../common/index.js'", `'@starci/grammar/${family}'`).replaceAll(`'../../../${family}/index.js'`, `'@starci/grammar/${family}'`).trimEnd()]))
    const before = read(doc)
    const used = new Set<string>()
    // an example takes its icon from the Grammar's own copy of the set; an app takes it from the icon package
    for (const [name, code] of pages) pages.set(name, code.replace(/import \{ Tabler(\w+) as (Icon\w+) \} from '[^']+tabler\.js';/gu, "import { $2 } from '@tabler/icons-react';"))
    const after = before.replace(/<!-- example:(\S+) -->\n```tsx\n[\s\S]*?```/gu, (_block, name: string) => {
        const code = pages.get(name)
        if (code === undefined) throw new Error(`contexts/grammars/layout/${family}.md asks for the example "${name}", which src/stories/pages/${family} does not have`)
        used.add(name)
        return `<!-- example:${name} -->\n\`\`\`tsx\n${code}\n\`\`\``
    })
    const unused = [...pages.keys()].filter((name) => !used.has(name))
    if (unused.length > 0) throw new Error(`contexts/grammars/layout/${family}.md does not show ${unused.join(", ")}`)
    if (after === before) continue
    if (process.argv.includes("--check")) {
        process.stderr.write(`contexts/grammars/layout/${family}.md differs from src/stories/pages/${family}: run \`node scripts/sync-page-examples.mts\`\n`)
        process.exitCode = 1
    } else writeFileSync(doc, after)
}
