import { Refusal } from "../../shared/errors.js"
import { listPackages } from "../../shared/workspace.js"
import { judgePages, pageLine } from "../../shared/contexts/pages.js"
import type { KnownVerb } from "../../shared/contexts/pages.js"
import { judgePlan, planTable } from "./publish.js"

/**
 * What `release promote` judges in the harness repository before it pushes, the light gates CI refuses a push on: the publish
 * plan of publish.yml's judge step (RELEASE_VERSION_NOT_BUMPED, RELEASE_DEPENDENCY_SKEW,
 * RELEASE_DEPENDENCY_UNPUBLISHED) and `contexts anchor` over the pages (PUSH_ANCHORS_RED).
 */
export const judgeHarnessPush = async (root: string, verbs: readonly KnownVerb[]): Promise<string> => {
    const plan = await judgePlan(root, listPackages(root))
    const red = judgePages(root, verbs).findings.map(pageLine)
    if (red.length > 0) {
        const redSuffix = red.length > 10 ? `; and ${String(red.length - 10)} more` : ""
        throw new Refusal("PUSH_ANCHORS_RED", `contexts anchor is red, CI's gate would refuse: ${red.slice(0, 10).join("; ")}${redSuffix}`)
    }
    return `publish plan judged; contexts anchor green\n${planTable(plan)}`
}
