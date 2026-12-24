import { createRequire } from "node:module"
import { join } from "node:path"
import { parse } from "yaml"
import { runtimeRoot } from "./state/ledger.js"

/** A rule or a slot as its file states it; each reader validates the fields it reads. */
export interface HfsDocument {
    readonly [key: string]: unknown
}

interface Assembler {
    readonly readSlotSource: (dir: string, parseYaml: (text: string) => unknown) => HfsDocument
    readonly readRuleSource: (dir: string, parseYaml: (text: string) => unknown) => HfsDocument
    readonly readHarnessSource: (dir: string, parseYaml: (text: string) => unknown) => HfsDocument
}

/** The reader of contexts/hfs, which @starci/hfs owns: the one of the checkout, or packaged CLI, that runs. */
const assembler = (): Assembler => createRequire(import.meta.url)(join(runtimeRoot(), "packages", "hfs", "runtime", "engine", "hfs-source.mjs")) as Assembler

const readYaml = (text: string): unknown => parse(text)

/** The slot manifest of the knowledge folder `knowledge` (contexts/): hfs/manifest/, hfs/params/ and hfs/slot/. */
export const readHfsSlots = (knowledge: string): HfsDocument => assembler().readSlotSource(join(knowledge, "hfs"), readYaml)

/** The rule catalog of `knowledge`: hfs/rule-catalog/ and hfs/rule/. */
export const readHfsRules = (knowledge: string): HfsDocument => assembler().readRuleSource(join(knowledge, "hfs"), readYaml)

/** The shape of the harness repository in `knowledge`: hfs/harness-manifest/ and hfs/harness-slot/. */
export const readHarnessShape = (knowledge: string): HfsDocument => assembler().readHarnessSource(join(knowledge, "hfs"), readYaml)
