/** The rules the machine judges by mold reach the editor under their own ids, also in the graph scoped to one app. */
// proves: FE_ENV_OWNER, FE_TRANSPORT_OWNER
import test from "node:test"
import { projectFixture } from "../../../../eslint-canon-be/fixtures/project/tester.ts"
import { canonTester } from "../../../fixtures/typed/tester.ts"
import { rules } from "./project-graph.ts"

const FILE = "apps/web/src/components/blocks/Feed/index.tsx"
const CODE = 'export const url = process.env.API_URL\nexport const read = () => fetch("/x")\n'
const TSCONFIG = JSON.stringify({ compilerOptions: { module: "ESNext", moduleResolution: "Bundler", jsx: "preserve", noEmit: true, types: [], lib: ["ES2022", "DOM"] }, include: ["src/**/*"] })

test("a mold finding of an app file is reported by its own rule alone, in the graph of the app and of the side", (t) => {
  for (const files of [{ [FILE]: CODE, "apps/web/tsconfig.json": TSCONFIG }, { [FILE]: CODE }]) {
    const f = projectFixture({ profile: "fe", files })
    t.after(f.cleanup)
    const entry = { filename: f.at(FILE), code: CODE }
    for (const [name, line] of [["no-env-outside-config", 1], ["fetch-only-in-api-client", 2]] as const) {
      canonTester(f.tester).run(name, rules[name] as never, { valid: [], invalid: [{ ...entry, errors: [{ messageId: "finding", line }] }] })
    }
    // The transport check reads the same fetch for the repository and says it once; the call rule's finding is not said again here.
    canonTester(f.tester).run("transport-owner", rules["transport-owner"] as never, { valid: [], invalid: [{ ...entry, errors: [{ messageId: "finding", line: 2 }] }] })
  }
})
