import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { parse, stringify } from "yaml"

/** A catalog and a slot list as one yaml text each; a spec states them whole and gets the folder form of packages/hfs/catalog. */
export interface HfsFixture {
    readonly rules?: string
    readonly slots?: string
}

const truth = (ask: string, data: unknown, answer?: unknown): string => stringify({ ask, ...(answer === undefined ? {} : { answer }), data })

/** Writes `packages/hfs/catalog/` under `root`: one file a rule and a slot, the other top keys in the head folders. */
export const putHfs = (root: string, { rules = "enforcerKinds: {}\nrules: []\n", slots = "slots: []\n" }: HfsFixture = {}): void => {
    const hfs = join(root, "contexts", "hfs")
    for (const folder of ["rule/repo", "slot/app", "rule-catalog", "manifest", "params"]) mkdirSync(join(hfs, folder), { recursive: true })
    for (const folder of ["", "rule", "rule/repo", "slot", "slot/app", "rule-catalog", "manifest", "params"]) writeFileSync(join(hfs, folder, "about.yaml"), `holds: the ${folder || "hfs"} fixture\n${folder === "" ? "type: law\n" : ""}`)
    const { rules: ruleList = [], ...catalog } = parse(rules) as { rules?: { id: string; law?: string }[] } & Record<string, unknown>
    writeFileSync(join(hfs, "rule-catalog", "head.yaml"), truth("Which head does the catalog carry?", catalog))
    for (const { id, law, ...data } of ruleList) writeFileSync(join(hfs, "rule", "repo", `${id}.yaml`), truth(`What does ${id} require?`, data, law))
    const { slots: slotList = [], ...manifest } = parse(slots) as { slots?: { id: string }[] } & Record<string, unknown>
    writeFileSync(join(hfs, "manifest", "head.yaml"), truth("Which head does the manifest carry?", manifest))
    for (const [at, { id, ...data }] of slotList.entries()) writeFileSync(join(hfs, "slot", "app", `${id}.yaml`), truth(`What does slot ${id} hold?`, { order: at + 1, ...data }))
}
