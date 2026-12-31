import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"
import { componentsOf, familiesOf, findGrammar, lineOfDoc } from "../../shared/grammar-components.js"
import { contextsComponentsVerb } from "./components.js"

const put = (root: string, files: Readonly<Record<string, string>>): void => {
    for (const [file, text] of Object.entries(files)) {
        mkdirSync(dirname(join(root, file)), { recursive: true })
        writeFileSync(join(root, file), text)
    }
}

const MANIFEST = JSON.stringify({ name: "@starci/grammar", exports: { "./common": { types: "./dist/common/index.d.ts" }, "./core": { types: "./dist/core/index.d.ts" }, "./core/ext/chat": { types: "./dist/core/ext/chat/index.d.ts" }, "./core.css": "./dist/core/styles.css" } })

/** An app with the Grammar installed. */
const app = (t: { after: (fn: () => void) => void }): string => {
    const root = mkdtempSync(join(tmpdir(), "components-"))
    t.after(() => { rmSync(root, { recursive: true, force: true }) })
    const at = "node_modules/@starci/grammar"
    put(root, {
        [`${at}/package.json`]: MANIFEST,
        [`${at}/dist/common/index.d.ts`]: '/** A box.\n * Use when nothing else fits; not when a card does: `Card`.\n */\nexport declare const Box: () => null;\n',
        [`${at}/dist/core/index.d.ts`]: 'export * from "../common/index.js";\nexport * from "./Button.js";\nexport { Stub } from "./absent.js";\nexport declare const DNA_TOKENS: string;\nexport type { Props } from "./Button.js";\n',
        [`${at}/dist/core/Button.d.ts`]: "/** A press that runs a command. */\nexport declare const Button: () => null;\nexport interface Props {}\n",
        [`${at}/dist/core/absent.d.ts`]: "export declare const Stub: NotInOffsetPop;\n",
        [`${at}/dist/core/ext/chat/index.d.ts`]: "declare const Chat: () => null;\nexport { Chat };\n",
    })
    return root
}

void test("the components of a family are what its entries export, with the line that says when to use each", (t) => {
    const place = findGrammar(join(app(t), "fe"))
    assert.ok(place !== undefined && !place.source)
    assert.deepEqual(familiesOf(place), ["core"])
    assert.deepEqual(componentsOf(place, "core").map(({ name, line, from }) => [name, line, from]), [
        ["Box", "Use when nothing else fits; not when a card does: `Card`.", "@starci/grammar/core"],
        ["Button", "A press that runs a command.", "@starci/grammar/core"],
        ["Chat", "", "@starci/grammar/core/ext/chat"],
    ])
    assert.throws(() => componentsOf(place, "paper"), /exports core/)
})

void test("the command keeps the components a word names, one line each with its import", async (t) => {
    const context = { cwd: app(t), tree: "none" as const, treeRoot: undefined, verbs: [], json: false, progress: (): void => undefined, call: () => () => Promise.reject(new Error("this spec calls no command")) }
    const result = await contextsComponentsVerb.run(context, { word: "command", family: undefined })
    assert.equal(result.message, "core:\n  Button - A press that runs a command.  [@starci/grammar/core]")
    assert.match((await contextsComponentsVerb.run(context, { word: "nothing-like-it", family: "core" })).message, /^no component/)
})

void test("a JSDoc gives its `Use when` line, else its first", () => {
    assert.equal(lineOfDoc("/**\n * First.\n * Use when x; not when y.\n */"), "Use when x; not when y.")
    assert.equal(lineOfDoc("/** Only. */"), "Only.")
    assert.equal(lineOfDoc(""), "")
})
