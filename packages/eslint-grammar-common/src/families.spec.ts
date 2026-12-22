/** The family registry is the one list the Fragment region detection and the stylelint canon read; it must match what `@starci/grammar` ships. */
import assert from "node:assert/strict"
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import test from "node:test"
import { GRAMMAR_CLASS_NAMESPACES, GRAMMAR_ENTRIES, GRAMMAR_FAMILIES, GRAMMAR_NAMESPACES, GRAMMAR_STAMP_ATTRIBUTES, GRAMMAR_TOKEN_PREFIXES, isGrammarEntry } from "./families.ts"

const GRAMMAR_SRC = new URL("../../grammar/src/", import.meta.url)
const filesOf = (folder: URL, extension: string): string[] =>
  readdirSync(folder, { withFileTypes: true }).flatMap((entry): string[] => {
    const child = new URL(`${entry.name}${entry.isDirectory() ? "/" : ""}`, folder)
    if (entry.isDirectory()) return entry.name === "node_modules" ? [] : filesOf(child, extension)
    return entry.name.endsWith(extension) ? [readFileSync(child, "utf8")] : []
  })

test("every family folder of @starci/grammar is in the registry, and the registry names no other", () => {
  if (!existsSync(GRAMMAR_SRC)) return
  const folders = readdirSync(GRAMMAR_SRC).filter((name) => statSync(new URL(`${name}/`, GRAMMAR_SRC)).isDirectory() && name !== "stories" && name !== "examples" && name !== "common")
  assert.deepEqual([...GRAMMAR_FAMILIES].sort(), folders.sort())
  assert.deepEqual(GRAMMAR_NAMESPACES.map(({ id }) => id), ["common", ...GRAMMAR_FAMILIES])
})

test("the entries are the package and one per namespace; a module is a Grammar entry only by exact name", () => {
  assert.deepEqual([...GRAMMAR_ENTRIES], ["@starci/grammar", "@starci/grammar/common", "@starci/grammar/core", "@starci/grammar/offset-pop"])
  for (const entry of GRAMMAR_ENTRIES) assert.equal(isGrammarEntry(entry), true, entry)
  for (const other of ["@starci/grammar/core/ext/graph", "@starci/grammar-x", "react", "@starci/grammar/core/"]) assert.equal(isGrammarEntry(other), false, other)
})

test("each namespace's private token prefix is used by the Grammar's own CSS, and every token the Grammar sets belongs to a registered prefix", () => {
  if (!existsSync(GRAMMAR_SRC)) return
  const css = filesOf(GRAMMAR_SRC, ".css").join("\n")
  for (const prefix of GRAMMAR_TOKEN_PREFIXES) assert.ok(css.includes(prefix), `${prefix} appears in no Grammar stylesheet`)
  // a family's class namespace is its id (reserved even before its sheet writes a class under it); the shared ones are written today
  for (const namespace of GRAMMAR_CLASS_NAMESPACES) assert.ok(GRAMMAR_FAMILIES.some((family) => family === namespace) || new RegExp(String.raw`\.${namespace}-`).test(css), `.${namespace}- is no family and appears in no Grammar stylesheet`)
  for (const stem of GRAMMAR_STAMP_ATTRIBUTES) assert.match(stem, /^data-[a-z]+$/)
  assert.ok(css.includes("[data-grammar") || css.includes("[data-slot"), "no Grammar stamp is selected in any Grammar stylesheet")
})
