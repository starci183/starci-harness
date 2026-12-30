/**
 * Twin tests for imports first (`imports-first`): every import of a module comes before its other statements, and the fix only moves imports up.
 *
 *   node --test src/code/imports-first.spec.ts
 */
// proves: HFS_IMPORTS_FIRST
import assert from "node:assert/strict"
import test from "node:test"
import tsParser from "@typescript-eslint/parser"
import { canonRuleTester } from "../../fixtures/rule-tester.ts"
import { importsFirst, recommended } from "./imports-first.ts"
import { recommended as pluginRecommended, rules as pluginRules } from "../index.ts"

const tester = canonRuleTester({ languageOptions: { parser: tsParser, ecmaVersion: 2022, sourceType: "module" } })

test("`imports-first`: the rule is published by the plugin at error", () => {
    assert.equal(pluginRules["imports-first"], importsFirst)
    assert.deepEqual(recommended, { "starci-be/imports-first": "error" })
    assert.equal(pluginRecommended["starci-be/imports-first"], "error")
})

test("`imports-first`: imports first, then code; a const above an import is reported and the import moves up", () => {
    assert.doesNotThrow(() => {
        tester.run("imports-first", importsFirst, {
            valid: [
                'import { SystemClockService } from "./clock"\nimport type { Clock } from "./clock.types"\n\nexport const testClock: Clock = new SystemClockService()\n',
                '"use strict"\nimport { a } from "./a"\nexport const b = a\n',
                '// header\nimport fs = require("node:fs")\nimport { a } from "./a"\nexport const b = [fs, a]\n',
                "export const only = 1\n",
                'import "./side-effect"\n',
                'import { a } from "./a"\nexport const f = async () => import("./lazy")\nexport { a }\n',
            ],
            invalid: [
                {
                    code: 'const testClock = new SystemClockService()\nimport { SystemClockService } from "./clock"\nexport { testClock }\n',
                    output: 'import { SystemClockService } from "./clock"\n\nconst testClock = new SystemClockService()\nexport { testClock }\n',
                    errors: [{ messageId: "first", data: { line: "1" } }],
                },
                {
                    code: '/**\n * The file.\n */\n\nimport { a } from "./a"\n\n/** The clock. */\nexport const clock = a\nimport { b } from "./b"\nexport const c = b\n',
                    output: '/**\n * The file.\n */\n\nimport { a } from "./a"\nimport { b } from "./b"\n\n/** The clock. */\nexport const clock = a\nexport const c = b\n',
                    errors: [{ messageId: "first", data: { line: "8" } }],
                },
                {
                    code: '"use strict"\nexport type Id = string\nimport fs = require("node:fs")\nexport const read = fs.readFileSync\n',
                    output: '"use strict"\nimport fs = require("node:fs")\nexport type Id = string\nexport const read = fs.readFileSync\n',
                    errors: [{ messageId: "first", data: { line: "2" } }],
                },
                {
                    code: 'const a = 1\nimport { b } from "./b"\nconst c = 2\nimport { d } from "./d"\nexport { a, b, c, d }\n',
                    output: 'import { b } from "./b"\nimport { d } from "./d"\n\nconst a = 1\nconst c = 2\nexport { a, b, c, d }\n',
                    errors: [{ messageId: "first", data: { line: "1" } }, { messageId: "first", data: { line: "1" } }],
                },
                {
                    code: 'import { a } from "./a"\n\nexport { a }\n\nimport { b } from "./b"\n\nexport const c = b\n',
                    output: 'import { a } from "./a"\nimport { b } from "./b"\n\nexport { a }\n\nexport const c = b\n',
                    errors: [{ messageId: "first", data: { line: "3" } }],
                },
            ],
        })
    })
})
