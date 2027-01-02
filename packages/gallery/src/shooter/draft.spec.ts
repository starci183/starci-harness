import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { after, test } from "node:test"
import ts from "typescript"
import { handMarkup, isSomethingDrawn, runDraftShooter, shapesOf } from "./draft.ts"
import { findFrontEnd, packageFolder, resolveFromFrontEnd, tsAliases } from "./render.ts"

const scratch = mkdtempSync(join(tmpdir(), "draft-spec-"))
after(() => {
    rmSync(scratch, { recursive: true, force: true })
})

const write = (file: string, text: string): string => {
    const path = join(scratch, file)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, text)
    return path
}

const app = (name: string, fe: object): string => {
    write(`${name}/hfs.json`, JSON.stringify({ sides: { fe } }))
    return join(scratch, name)
}

test("the front end is the next app that signs in, else the first, with the family of hfs.json", () => {
    const root = app("one", { grammar: "offset-pop", apps: [{ name: "landing", kind: "next" }, { name: "web", kind: "next", signIn: true }] })
    assert.deepEqual(findFrontEnd(root), { folder: join(root, "fe", "apps", "web"), family: "offset-pop" })
    assert.equal(findFrontEnd(app("two", { grammar: "core", apps: [{ name: "site", kind: "next" }] })).folder, join(scratch, "two", "fe", "apps", "site"))
})

test("no hfs.json, no next app and no family are refused", () => {
    assert.throws(() => findFrontEnd(scratch), /no hfs\.json/u)
    assert.throws(() => findFrontEnd(app("three", { grammar: "core", apps: [] })), /no next app/u)
    assert.throws(() => findFrontEnd(app("four", { apps: [{ name: "web", kind: "next" }] })), /sides\.fe\.grammar/u)
})

test("hand-made markup is named by file and line, Grammar components are not", () => {
    const file = write("draft/bad.tsx", `import { Card } from "@starci/grammar/core"
export default {
    a: <div>x</div>,
    b: <Card className="x" />,
    c: <Card style={{}} />,
    d: <motion.span />,
}
`)
    const found = handMarkup(ts, file)
    assert.deepEqual(found.map((line) => line.slice(file.length + 1).split(":")[0]), ["3", "4", "5", "6"])
    assert.match(found[0] ?? "", /<div> is hand markup/u)
    assert.deepEqual(handMarkup(ts, write("draft/good.tsx", `import { Card, Text } from "@starci/grammar/core"
export default { a: <Card><Text>x</Text></Card>, b: () => <Text>y</Text> }
`)), [])
})

test("the paths of the tsconfig become aliases, exact keys first", () => {
    write("alias/tsconfig.json", JSON.stringify({ compilerOptions: { paths: { "@/*": ["./src/*"], "@x/ui": ["../ui/index.ts"] } } }))
    const aliases = tsAliases(ts, join(scratch, "alias"))
    const resolved = (source: string): string | undefined => {
        const hit = aliases.find((one) => one.find.test(source))
        return hit === undefined ? undefined : source.replace(hit.find, hit.replacement)
    }
    const at = (path: string): string => join(scratch, path).replaceAll("\\", "/")
    assert.equal(resolved("@/components/A"), at("alias/src/components/A"))
    assert.equal(resolved("@x/ui"), at("ui/index.ts"))
    assert.equal(resolved("react"), undefined)
    assert.deepEqual(tsAliases(ts, join(scratch, "nowhere")), [])
})

test("a bare import of a module outside the app resolves from the front end", async () => {
    const root = join(scratch, "one")
    const front = join(root, "fe", "apps", "web")
    const hook = resolveFromFrontEnd(root, front).resolveId
    assert.ok(typeof hook === "function")
    const asked: string[] = []
    const context = {
        resolve: (source: string, importer: string) => {
            asked.push(`${source} ${importer}`)
            return Promise.resolve(null)
        },
    }
    const call = async (source: string, importer: string): Promise<void> => {
        await Reflect.apply(hook, context, [source, importer, {}])
    }
    await call("react", join(scratch, "draft", "good.tsx"))
    await call("./sibling", join(scratch, "draft", "good.tsx"))
    await call("./sibling", join(front, "src", "page.tsx"))
    await call("dayjs", join(front, "src", "page.tsx"))
    await call("react", join(root, "gallery", "node_modules", "x", "index.js"))
    const from = join(front, "package.json").replaceAll("\\", "/")
    assert.deepEqual(asked, [`react ${from}`, `react ${from}`])
})

test("a default export that is unknown or empty is refused in one line", () => {
    const state = { keys: ["a-b"], bad: [], errors: [] }
    assert.deepEqual(shapesOf(state, "d.tsx", []), ["a-b"])
    for (const broken of [null, { ...state, keys: null }, { ...state, keys: [] }, { ...state, keys: ["A b"] }, { ...state, bad: ["a-b"] }]) {
        assert.throws(() => shapesOf(broken, "d.tsx", ["boom"]), (error: Error) => !error.message.includes("\n"))
    }
})

test("an app without the package, a missing module, a bad width and a missing tool are refused before a browser", async () => {
    assert.throws(() => packageFolder("not-a-package", [scratch]), /not-a-package is not installed/u)
    const root = app("five", { grammar: "core", apps: [{ name: "web", kind: "next" }] })
    const module = write("draft/plain.tsx", "export default {}\n")
    const run = (over: object): Promise<unknown> => runDraftShooter({ repoRoot: root, draft: module, out: join(scratch, "pics"), widths: [1440], ...over })
    await assert.rejects(run({ draft: "none.tsx" }), /no draft module/u)
    await assert.rejects(run({ widths: [800] }), /1440 and 390 only/u)
    await assert.rejects(run({}), /typescript is not installed/u)
})

test("a drawer or a dialog over a #root without height is drawn, an empty page and a word for a screen reader alone are not", () => {
    const element = (width: number, height: number, isSeen = true): object => ({ getBoundingClientRect: () => ({ width, height }), checkVisibility: () => isSeen })
    const isDrawnWith = (rootHeight: number, ...beside: readonly object[]): boolean => {
        const root = element(1440, rootHeight)
        Object.assign(globalThis, { document: { getElementById: () => root, body: { querySelectorAll: () => [root, ...beside] } } })
        try {
            return isSomethingDrawn()
        } finally {
            Reflect.deleteProperty(globalThis, "document")
        }
    }
    assert.equal(isDrawnWith(40), true)
    assert.equal(isDrawnWith(0, element(480, 900)), true)
    assert.equal(isDrawnWith(0), false)
    assert.equal(isDrawnWith(0, element(1, 1), element(480, 900, false)), false)
})
