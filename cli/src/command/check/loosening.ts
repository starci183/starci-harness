import { loadPolicy } from "../../shared/config/policy.js"
import { repositoryRoot } from "../../shared/git.js"
import { EVERYONE, defineVerb } from "../../shared/verb.js"
import { describeLoosening, scanLoosening } from "./loosening-scan.js"

/** `starci check loosening`: the state-based no-bypass gate over the tree as it stands (contexts/lane/data/loosening.yaml). */
export const checkLooseningVerb = defineVerb({
    path: ["check", "loosening"],
    summary: "scan the tree as it stands for banned loosening markers (contexts/lane/data/loosening.yaml); red with file:line for each",
    effect: "read",
    judges: true,
    roles: EVERYONE,
    schema: "starci/check-loosening",
    flags: {},
    run: async (context) => {
        const root = await repositoryRoot(context.cwd)
        const report = await scanLoosening(root, loadPolicy(root))
        return { data: report, message: describeLoosening(report).join("\n"), exitCode: report.verdict === "red" ? 1 : 0 }
    },
})
