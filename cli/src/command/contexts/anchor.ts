import { isAbsolute, resolve } from "node:path"
import { judgePages, pageLine } from "../../shared/contexts/pages.js"
import type { PageReport } from "../../shared/contexts/pages.js"
import { runtimeRoot } from "../../shared/state/ledger.js"
import { EVERYONE, defineVerb } from "../../shared/verb.js"

const SHOWN = 40

/** The tree the check reads: `--cwd` against the caller's directory, else the harness's runtime root. */
const pagesRoot = (cwd: string, flag: string | undefined): string => {
    if (flag === undefined || flag === "") return runtimeRoot()
    return isAbsolute(flag) ? flag : resolve(cwd, flag)
}

interface AnchorData {
    readonly root: string
    readonly report: PageReport
}

/** `starci contexts anchor`: judges the pages of contexts/ and the links and commands they and the documents round them give. */
export const contextsAnchorVerb = defineVerb({
    path: ["contexts", "anchor"],
    summary: "judge the pages of contexts/: only those the table of AGENTS.md names, each within its length, every relative link alive and every starci command one this CLI has (exit 1 otherwise)",
    effect: "read",
    judges: true,
    roles: EVERYONE,
    schema: "starci/contexts-anchor",
    flags: {
        cwd: { kind: "string", summary: "the tree to judge instead of the harness's own" },
    },
    run: (context, flags) => {
        const root = pagesRoot(context.cwd, flags.cwd)
        const report = judgePages(root, context.verbs)
        const red = report.findings.length
        const data: AnchorData = { root, report }
        const message = red === 0
            ? `green: ${String(report.pages)} pages under ${root}`
            : [`red: ${String(red)} finding(s) in the ${String(report.pages)} pages under ${root}`, ...report.findings.slice(0, SHOWN).map(pageLine)].join("\n")
        return Promise.resolve({ data, message, exitCode: red === 0 ? 0 : 1 })
    },
})
