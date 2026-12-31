/**
 * The rule tester of this canon: the parser without a TypeScript program, and `settings.starci.hfs` from an in-memory hfs.json. A case's `filename`
 * is `at("src/modules/domain/order/order.service.ts")`: the file need not exist, for a rule reads its text and its path alone.
 */
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import type { TSESLint } from "@typescript-eslint/utils"
import tsParser from "@typescript-eslint/parser"
import { RuleTester } from "eslint"
import type { HfsView } from "../src/lib/hfs-view.ts"
import { hfsFromDeclaration } from "../src/lib/hfs.ts"
import { appDeclaration, type SideDeclaration } from "./app.ts"

/** A rule as a canon publishes it. */
export type CanonRule = TSESLint.RuleModule<string, unknown[]>

/** The valid and invalid cases of one `run`. */
export interface CanonTests {
    readonly valid: readonly (string | RuleTester.ValidTestCase)[]
    readonly invalid: readonly RuleTester.InvalidTestCase[]
}

/** ESLint's RuleTester, as the canon specs drive it. */
export interface CanonRuleTester {
    run(name: string, rule: CanonRule, tests: CanonTests): void
}

/** The root the fixture files lie under; nothing is written there. */
export const PLAIN_ROOT: string = dirname(fileURLToPath(import.meta.url))

/** The default be side of the fixture app (hfs.json sides.be). */
export const BE_DECLARATION: SideDeclaration = Object.freeze({
    apps: [{ name: "api", kind: "api" }, { name: "cli", kind: "cli" }],
    connections: [{ name: "core", envPrefix: "CORE_DB", owner: "api", isolation: "database" }],
})

/** The HFS view of the fixture be side (`declaration` is the be side of the app). */
export const fixtureHfs = (declaration: SideDeclaration = BE_DECLARATION): HfsView => hfsFromDeclaration(appDeclaration("be", declaration), PLAIN_ROOT)

/** The absolute filename of a fixture-relative path. */
export const at = (rel: string): string => join(PLAIN_ROOT, rel)

/** A RuleTester over the parser alone, with the given view in settings; the front end passes jsx. */
export const ruleTester = ({ hfs, jsx = false }: { hfs: object, jsx?: boolean }): CanonRuleTester => new RuleTester({
    languageOptions: { parser: tsParser, ecmaVersion: 2022, sourceType: "module", ...(jsx ? { parserOptions: { ecmaFeatures: { jsx: true } } } : {}) },
    settings: { starci: { hfs } },
    // ESLint's RuleTester declares ESLint's rule type; the canon's rules are typescript-eslint's, and at run time they are one object.
}) as unknown as CanonRuleTester

/** A RuleTester that hands a rule one file and its slot. */
export const plainTester = ({ declaration }: { declaration?: SideDeclaration } = {}): CanonRuleTester => ruleTester({ hfs: fixtureHfs(declaration) })
