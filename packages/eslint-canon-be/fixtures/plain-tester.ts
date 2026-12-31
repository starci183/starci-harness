/**
 * The rule tester of this canon: the parser without a TypeScript program, and `settings.starci.hfs` from an in-memory hfs.json. A case's `filename`
 * is `at("src/modules/domain/order/order.service.ts")`: the file need not exist, for a rule reads its text and its path alone.
 */
import { join } from "node:path"
import { tmpdir } from "node:os"
import tsParser from "@typescript-eslint/parser"
import type { HfsView } from "../src/lib/hfs-view.ts"
import { hfsFromDeclaration } from "../src/lib/hfs.ts"
import { appDeclaration, type SideDeclaration } from "./app.ts"
import { canonRuleTester } from "./rule-tester.ts"
import type { CanonRuleTester } from "./typed/tester.ts"

/** The root the fixture files lie under; nothing is written there. */
export const PLAIN_ROOT: string = join(tmpdir(), "starci-be-plain")

/** The default be side of the fixture app (hfs.json sides.be). */
export const BE_DECLARATION: SideDeclaration = Object.freeze({
    apps: [{ name: "api", kind: "api" }, { name: "cli", kind: "cli" }],
    connections: [{ name: "core", envPrefix: "CORE_DB", owner: "api", isolation: "database" }],
})

/** The absolute filename of a side-relative path. */
export const at = (rel: string): string => join(PLAIN_ROOT, rel)

/** The HFS view of the fixture be side. */
export const plainHfs = (declaration: SideDeclaration = BE_DECLARATION): HfsView => hfsFromDeclaration(appDeclaration("be", declaration), PLAIN_ROOT)

/** A RuleTester that hands a rule one file and its slot, and no types. */
export const plainTester = (declaration?: SideDeclaration): CanonRuleTester => canonRuleTester({
    languageOptions: { parser: tsParser, ecmaVersion: 2022, sourceType: "module" },
    settings: { starci: { hfs: plainHfs(declaration) } },
})
