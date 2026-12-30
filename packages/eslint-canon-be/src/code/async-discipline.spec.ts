import assert from "node:assert/strict"
import test from "node:test"
import { TSESLint } from "@typescript-eslint/utils"
import { fixtureHfs, TYPED_ROOT } from "../../fixtures/typed/tester.ts"
import { starciBeConfig } from "../index.ts"

test("an async body receives one error from the rule responsible for its return type", async () => {
    const [, block] = await starciBeConfig({ hfs: fixtureHfs() })
    assert.ok(block?.rules)
    const required = "@typescript-eslint/require-await"
    const emptyBody = "starci-be/async-needs-await"
    const rules = Object.fromEntries(Object.entries(block.rules).filter(([name]) => name === required || name === emptyBody))
    const linter = new TSESLint.Linter({ configType: "flat", cwd: TYPED_ROOT })
    const lint = (code: string) => linter.verify(code, [{ ...block, rules }], { filename: "anchor.ts" })
        .map(({ ruleId, severity }) => [ruleId, severity])
    assert.deepEqual(lint("async function load() { return 1 }"), [[required, 2]])
    assert.deepEqual(lint("const load = async () => 1"), [[required, 2]])
    assert.deepEqual(lint("const load = async () => Promise.resolve(1)"), [])
    assert.deepEqual(lint("const load = async (value: Promise<number>) => value"), [])
    assert.deepEqual(lint("async function load() { return Promise.resolve(1) }"), [])
    assert.deepEqual(lint("async function noop() {}"), [[emptyBody, 2]])
    assert.deepEqual(lint("async function load() { return await Promise.resolve(1) }"), [])
    assert.deepEqual(lint("async function drain(source) { for await (const chunk of source) use(chunk) }"), [])
    assert.deepEqual(lint("async function outer() { const inner = async () => await Promise.resolve(1); return inner }"), [[required, 2]])
    assert.deepEqual(lint("class Handler extends Base { async run() { return Promise.resolve(1) } }"), [])
    assert.deepEqual(lint("class Handler implements Contract { async run() { return Promise.resolve(1) } }"), [])
    assert.deepEqual(lint("class Boot { @OnEvent('x') async onX() { return Promise.resolve(1) } }"), [])
    assert.deepEqual(lint("async function* pages() { yield Promise.resolve(1) }"), [])
})
