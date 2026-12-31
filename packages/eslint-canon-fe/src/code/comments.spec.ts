/**
 * Twin tests for the comment rules.
 *
 *   node --test src/code/comments.spec.ts
 *
 * The export documentation rule and the language rule, which walks every place prose hides. Vietnamese
 * letters in these cases are written as \u escapes, so this file itself stays English-only ASCII.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { at, contextAt, fixtureHfs, plainTester } from "../../fixtures/tester.ts"
import { isContentFile } from "../lib/scope.ts"
import { noNonAsciiSource, requireExportJsdoc, rules } from "./comments.ts"

const tester = plainTester()

const SRC = at("apps/web/src/components/leaves/Text/index.tsx")
const SPEC = at("apps/web/src/components/leaves/Text/index.spec.tsx")

test("every rule this law declares is exported under its published name", () => {
  for (const [name, rule] of Object.entries(rules)) {
    assert.ok(rule && rule.meta && rule.create, `${name} is not a rule`)
  }
})

test("contexts/code/be.md: an export opens with a documentation block", () => {
  assert.doesNotThrow(() => {
  tester.run("require-export-jsdoc", requireExportJsdoc, {
    valid: [
      "/** What this is for. */\nexport const X = 1",
      "/** A shape. */\nexport interface Y { a: string }",
      // internal helpers are not exports, and requiring a block on each makes a file of ceremony
      "const helper = () => 1\n/** The export. */\nexport const X = helper",
      // a re-export has no declaration to document
      "const X = 1\nexport { X }",
    ],
    invalid: [
      { code: "export const X = 1", errors: [{ messageId: "jsdoc" }] },
      { code: "export type Y = { a: string }", errors: [{ messageId: "jsdoc" }] },
      // a line comment is not a documentation block
      { code: "// what this is\nexport const X = 1", errors: [{ messageId: "jsdoc" }] },
    ],
  })

  })
})

test("contexts/code/be.md: no emoji in source", () => {
  assert.doesNotThrow(() => {
  tester.run("no-non-ascii-source", noNonAsciiSource, {
    valid: [
      { filename: SRC, code: "// a plain comment\nconst x = 1" },
      // a typed mark in rendered text is `starci-grammar/no-typed-arrow`'s one finding
      { filename: at("apps/web/src/components/leaves/Text/index.tsx"), code: "const E = () => <span>✔</span>" },
    ],
    invalid: [
      { filename: SRC, code: "// shipped 🎉\nconst x = 1", errors: [{ messageId: "emoji" }] },
      { filename: SRC, code: "const s = \"🎉\"", errors: [{ messageId: "emoji" }] },
      // a folder named fixtures inside a component owner is authoring, not content
      { filename: at("apps/web/src/components/leaves/Text/fixtures/copy.ts"), code: "const s = \"🎉\"", errors: [{ messageId: "emoji" }] },
      // a flag is a regional-indicator PAIR, which a single pictograph test misses
      { filename: SRC, code: "const s = \"🇻🇳\"", errors: [{ messageId: "emoji" }] },
    ],
  })

  })
})

/** "han cuoi da qua" spelled with Vietnamese letters, precomposed (NFC), written as escapes so this file stays ASCII. */
const VI_NFC = "h\u1ea1n cu\u1ed1i \u0111\u00e3 qua"
/** The same text decomposed (NFD): base letters followed by combining marks. */
const VI_NFD = VI_NFC.normalize("NFD")

test("contexts/code/be.md: no Vietnamese in source, test titles included; a spec may quote what a customer reads", () => {
  assert.notEqual(VI_NFC, VI_NFD)
  tester.run("no-non-ascii-source", noNonAsciiSource, {
    valid: [
      // copy written into a component is `no-hardcoded-copy`'s one finding
      { filename: SRC, code: `const E = () => <p>${VI_NFC}</p>` },
      { filename: SRC, code: "// a plain English comment\nconst deadline = \"passed\"" },
      // a loanword with no Vietnamese letter is not a hit (structural detection, not a word list)
      { filename: SRC, code: "const naive = \"facade Muller\"" },
      // a spec proves the very sentence a customer reads
      { filename: SPEC, code: `it("shows it", () => { expect(screen.getByText("${VI_NFC}")).toBeVisible() })` },
      { filename: SPEC, code: `it("shows it", () => { expect(text).toMatch(/${VI_NFC}/u); expect(text).toBe(\`${VI_NFC}\`) })` },
    ],
    invalid: [
      { filename: SRC, code: `const message = "${VI_NFC}"`, errors: [{ messageId: "vietnamese" }] },
      // decomposed spelling is caught exactly like the precomposed one
      { filename: SRC, code: `const message = "${VI_NFD}"`, errors: [{ messageId: "vietnamese" }] },
      { filename: SRC, code: `const message = \`${VI_NFC} \${x}\``, errors: [{ messageId: "vietnamese" }] },
      { filename: SRC, code: `// ${VI_NFC}\nconst x = 1`, errors: [{ messageId: "vietnamese" }] },
      { filename: SRC, code: `const ${"h\u1ea1n"} = 1`, errors: [{ messageId: "vietnamese" }] },
      // a spec is authoring: its test titles are English too
      { filename: SPEC, code: `it("${VI_NFC}", () => {})`, errors: [{ messageId: "vietnamese" }] },
      { filename: SPEC, code: `describe.each([1])("${VI_NFC}", () => {})`, errors: [{ messageId: "vietnamese" }] },
      // its comments and names too
      { filename: SPEC, code: `// ${VI_NFC}\nconst x = 1`, errors: [{ messageId: "vietnamese" }] },
      { filename: SPEC, code: `const ${"h\u1ea1n"} = 1`, errors: [{ messageId: "vietnamese" }] },
      // a fixtures folder outside the i18n slot is not exempt
      { filename: at("e2e/fixtures/copy.ts"), code: `export const SAMPLE = "${VI_NFC}"`, errors: [{ messageId: "vietnamese" }] },
      // a pragma excuses nothing
      { filename: SRC, code: `// server text\nconst s = "${VI_NFC}"`, errors: [{ messageId: "vietnamese" }] },
    ],
  })
})

test("there is no copy-module exemption: a resources folder is authoring, and the dictionaries are content", () => {
  const settings = { starci: { hfs: fixtureHfs() } }
  const content = (rel: string) => isContentFile(contextAt(at(rel), settings.starci.hfs))
  assert.equal(content("apps/web/src/modules/resources/copy.ts"), false)
  assert.equal(content("apps/web/src/modules/i18n/messages/vi.json"), true)
  assert.equal(content("packages/app-i18n/messages/vi.json"), true)
  // code of the i18n module is authoring: only its dictionaries are content
  assert.equal(content("apps/web/src/modules/i18n/request.ts"), false)
  assert.equal(content("apps/web/src/components/leaves/Text/fixtures/copy.ts"), false)
  assert.equal(Reflect.get(rules, "no-second-language-in-source"), undefined)
})

test("public documentation requires a final adjacent description, not tags, headers or punctuation", () => {
  assert.doesNotThrow(() => {
  tester.run("require-export-jsdoc", requireExportJsdoc, {
    valid: [
      "/** Returns the rows visible to the authenticated caller.\n * @returns Authorized rows.\n */\nexport const readRows = () => []",
      "/** Contains the authenticated caller's stable identifier. */\nexport type Viewer = { id: string }",
      "/** Stable member identity accepted by account operations. */\nexport interface Member { id: string }",
      "/** @file Rows module. */\n/** Returns caller-visible rows. */\nexport const readRows = () => []",
      "const text = '/** Not a source comment. */'\n/** Reads caller-visible rows. */\nexport const readRows = () => text",
    ],
    invalid: [
      ...["/** */", "/**\n *\n */", "/** @returns Authorized rows. */", "/** @param input - Accepted account id. */", "/** ... --- */", "/** @file Rows module. */", "/** @fileoverview Rows module. */", "/** Rows module.\n * @fileoverview Shared file header.\n */", "/* Returns caller-visible rows. */"].map((doc) => ({ code: doc + "\nexport const readRows = () => []", errors: [{ messageId: "jsdoc" }] })),
      { code: "/** Returns caller-visible rows. */\n// module banner\nexport const readRows = () => []", errors: [{ messageId: "jsdoc" }] },
      { code: "/** Returns caller-visible rows. */\nconst unrelated = 1\nexport const readRows = () => unrelated", errors: [{ messageId: "jsdoc" }] },
      { code: "const text = '/** Returns caller-visible rows. */'\nexport const readRows = () => text", errors: [{ messageId: "jsdoc" }] },
      { code: "const text = \u0060/** Returns caller-visible rows. */\u0060\nexport const readRows = () => text", errors: [{ messageId: "jsdoc" }] },
      { code: "/** @returns Account identifier. */\nexport interface Member { id: string }", errors: [{ messageId: "jsdoc" }] },
    ],
  })

  })
})
