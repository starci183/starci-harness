/** `grammar-scale.generated.ts` equals what the Grammar declares; run `npm run grammar-scale` when it does not. */
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import test from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"
import { renderGrammarScale } from "./render-grammar-scale.ts"

const here = path.dirname(fileURLToPath(import.meta.url))
const common = (file: string): string => pathToFileURL(path.resolve(here, "../../../grammar/src/common", file)).href

test("the copy of the Grammar's scale and roles is fresh", async () => {
  const fresh = await renderGrammarScale(common("spacing.ts"), common("typeRoles.ts"))
  assert.equal(fs.readFileSync(path.join(here, "grammar-scale.generated.ts"), "utf8").replaceAll("\r\n", "\n"), fresh)
})
