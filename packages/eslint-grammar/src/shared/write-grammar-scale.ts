/**
 * Regenerates `grammar-scale.generated.ts`, this package's copy of the Grammar's spacing scale and type roles
 * (`packages/grammar/src/common/{spacing,typeRoles}.ts`): `npm run grammar-scale`. `grammar-scale.spec.ts` fails when the copy is stale.
 */
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { renderGrammarScale } from "./render-grammar-scale.ts"

const here = path.dirname(fileURLToPath(import.meta.url))
const common = path.resolve(here, "../../../grammar/src/common")
const text = await renderGrammarScale(pathToFileURL(path.join(common, "spacing.ts")).href, pathToFileURL(path.join(common, "typeRoles.ts")).href)
fs.writeFileSync(path.join(here, "grammar-scale.generated.ts"), text)
console.log("grammar-scale.generated.ts written")
