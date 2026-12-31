import { createRequire } from "node:module"
import { join } from "node:path"
import { parse } from "yaml"
import { runtimeRoot } from "./state/ledger.js"

/** A rule or a slot as its file states it; each reader validates the fields it reads. */
export type HfsDocument = Readonly<Record<string, unknown>>

interface Assembler {
    readonly readSlotSource: (dir: string, parseYaml: (text: string) => unknown) => HfsDocument
    readonly readRuleSource: (dir: string, parseYaml: (text: string) => unknown) => HfsDocument
    readonly readHarnessSource: (dir: string, parseYaml: (text: string) => unknown) => HfsDocument
}

/** The reader of packages/hfs/catalog, which @starci/hfs owns: the one of the checkout, or packaged CLI, that runs. */
const assembler = (): Assembler => createRequire(import.meta.url)(join(runtimeRoot(), "packages", "hfs", "runtime", "engine", "hfs-source.mjs")) as Assembler

const readYaml = (text: string): unknown => parse(text)

/** The catalog folder of the harness at `root`: a checkout, or the packaged CLI. */
export const catalogDir = (root: string): string => join(root, "packages", "hfs", "catalog")

/** The slot manifest of the harness at `root`: manifest/, params/ and slot/ of the catalog. */
export const readHfsSlots = (root: string): HfsDocument => assembler().readSlotSource(catalogDir(root), readYaml)

/** The rule catalog of the harness at `root`: rule-catalog/ and rule/ of the catalog. */
export const readHfsRules = (root: string): HfsDocument => assembler().readRuleSource(catalogDir(root), readYaml)

/** The shape of the harness repository at `root`: harness-manifest/ and harness-slot/ of the catalog. */
export const readHarnessShape = (root: string): HfsDocument => assembler().readHarnessSource(catalogDir(root), readYaml)
