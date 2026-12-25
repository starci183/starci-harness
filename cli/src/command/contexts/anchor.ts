import { isAbsolute, resolve } from "node:path"
import { runtimeRoot } from "../../shared/state/ledger.js"
import { EVERYONE, defineVerb } from "../../shared/verb.js"
import { checkAnchors, loadAnchors } from "../../shared/contexts/anchors.js"
import type { AnchorReport } from "../../shared/contexts/anchors.js"

const SHOWN = 20

/** The corpus root the check reads: `--cwd` against the caller's directory, else the harness's runtime root. */
const corpusRoot = (cwd: string, flag: string | undefined): string => {
    if (flag === undefined || flag === "") return runtimeRoot()
    return isAbsolute(flag) ? flag : resolve(cwd, flag)
}

interface AnchorData {
    readonly root: string
    readonly report: AnchorReport
}

const reportLines = (report: AnchorReport): string[] => [
    ...report.duplicates.slice(0, SHOWN).map((item) => `ANCHOR_DUPLICATE ${item.id}: ${item.places.join(", ")}`),
    ...report.dangling.slice(0, SHOWN).map((item) => `ANCHOR_DANGLING ${item.ref} (named at ${item.from}:${String(item.line)})`),
]

/** `starci contexts anchor`: judges the ids and links of the corpus: one place per id and no link naming nothing, exit 1 otherwise. */
export const contextsAnchorVerb = defineVerb({
    path: ["contexts", "anchor"],
    summary: "judge the ids and links of contexts/, infra/, the skills and the harness documents: exit 1 when an id names two places or a link names none",
    effect: "read",
    judges: true,
    roles: EVERYONE,
    schema: "starci/contexts-anchor",
    flags: {
        cwd: { kind: "string", summary: "the tree to judge instead of the harness's own (contexts/, infra/, skills/, docs)" },
    },
    run: (context, flags) => {
        const root = corpusRoot(context.cwd, flags.cwd)
        const report = checkAnchors(loadAnchors(root))
        const red = report.duplicates.length + report.dangling.length
        const data: AnchorData = { root, report }
        const head = `${String(report.anchors)} anchors, ${String(report.ids)} ids under ${root}`
        const message = red === 0 ? `green: ${head}, each naming one place` : [`red: ${head}; ${String(report.duplicates.length)} duplicate(s), ${String(report.dangling.length)} dangling`, ...reportLines(report)].join("\n")
        return Promise.resolve({ data, message, exitCode: red === 0 ? 0 : 1 })
    },
})
