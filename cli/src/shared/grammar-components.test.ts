import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"
import { componentNamesOf, findGrammar } from "./grammar-components.js"

const MANIFEST = JSON.stringify({ name: "@starci/grammar", exports: { "./common": { types: "./dist/common/index.d.ts" }, "./core": { types: "./dist/core/index.d.ts" }, "./core/ext/chat": { types: "./dist/core/ext/chat/index.d.ts" }, "./core.css": "./dist/core/styles.css" } })

/** An app with the Grammar installed. */
const app = (t: { after: (fn: () => void) => void }): string => {
    const root = mkdtempSync(join(tmpdir(), "components-"))
    t.after(() => { rmSync(root, { recursive: true, force: true }) })
    const at = "node_modules/@starci/grammar"
    const files = {
        [`${at}/package.json`]: MANIFEST,
        [`${at}/dist/common/index.d.ts`]: "export declare const Box: () => null;\n",
        [`${at}/dist/core/index.d.ts`]: 'export * from "../common/index.js";\nexport * from "./Button.js";\nexport { Stub } from "./absent.js";\nexport declare const DNA_TOKENS: string;\nexport type { Props } from "./Button.js";\n',
        [`${at}/dist/core/Button.d.ts`]: "export declare const Button: () => null;\nexport interface Props {}\n",
        [`${at}/dist/core/absent.d.ts`]: "export declare const Stub: NotInOffsetPop;\n",
        [`${at}/dist/core/ext/chat/index.d.ts`]: "declare const Chat: () => null;\nexport { Chat };\n",
    }
    for (const [file, text] of Object.entries(files)) {
        mkdirSync(dirname(join(root, file)), { recursive: true })
        writeFileSync(join(root, file), text)
    }
    return root
}

void test("the components of a family are what its entries export; a family the Grammar lacks is refused with those it has", (t) => {
    const place = findGrammar(join(app(t), "fe"))
    assert.ok(place !== undefined && !place.source)
    assert.deepEqual([...componentNamesOf(place, "core")], ["Box", "Button", "Chat"])
    assert.throws(() => componentNamesOf(place, "paper"), /exports core/)
})
