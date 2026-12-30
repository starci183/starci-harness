/** What the sibling readers keep is held by the state of the sibling: a process that stays answers from the file as it stands now. */
import assert from "node:assert/strict"
import { mkdtempSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import type { HfsView } from "./hfs.ts"
import { siblingIsValueSchema } from "./schema-values.ts"
import { valueObjectsOfSibling } from "./subject-values.ts"
import type { Context } from "./rule.ts"

/** Writes `text` and puts the modification time back, so that only the rest of the file's state tells the writes apart. */
const rewrite = (file: string, text: string): void => {
    const { atime, mtime } = statSync(file)
    writeFileSync(file, text)
    utimesSync(file, atime, mtime)
}

const folder = (t: { after: (done: () => void) => void }): string => {
    const root = mkdtempSync(join(tmpdir(), "starci-sibling-"))
    t.after(() => rmSync(root, { recursive: true, force: true }))
    return root
}

test("a sibling schema is judged again when the file moves, in both directions", (t) => {
    const root = folder(t)
    const sibling = join(root, "plan.schema.ts")
    const spec = join(root, "plan.schema.spec.ts")
    const hfs = { tierOf: () => "domain" } as unknown as HfsView
    const value = 'import { z } from "zod"\nexport const plan = z.string()\n'
    assert.equal(siblingIsValueSchema(hfs, spec), false)
    writeFileSync(sibling, value)
    assert.equal(siblingIsValueSchema(hfs, spec), true)
    rewrite(sibling, `${value}export class Plan {}\n`)
    assert.equal(siblingIsValueSchema(hfs, spec), false)
    rewrite(sibling, value)
    assert.equal(siblingIsValueSchema(hfs, spec), true)
    rmSync(sibling)
    assert.equal(siblingIsValueSchema(hfs, spec), false)
})

test("the value objects of a sibling are read again when the file moves, in both directions", (t) => {
    const root = folder(t)
    const sibling = join(root, "money.ts")
    const context = { filename: join(root, "money.spec.ts") } as unknown as Context
    const value = "export class Money {\n    constructor(readonly amount: number) {}\n}\n"
    assert.deepEqual(valueObjectsOfSibling(context), [])
    writeFileSync(sibling, value)
    assert.deepEqual(valueObjectsOfSibling(context), ["Money"])
    rewrite(sibling, `@Injectable()\n${value}`)
    assert.deepEqual(valueObjectsOfSibling(context), [])
    rewrite(sibling, value)
    assert.deepEqual(valueObjectsOfSibling(context), ["Money"])
})
