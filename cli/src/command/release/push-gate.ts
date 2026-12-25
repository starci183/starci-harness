import { Refusal } from "../../shared/errors.js"
import { listPackages } from "../../shared/workspace.js"
import { checkAnchors, loadAnchors } from "../../shared/contexts/anchors.js"
import { judgePlan, planTable } from "./publish.js"

/**
 * What `release promote` judges in the harness repository before it pushes, the light gates CI refuses a push on: the publish
 * plan of publish.yml's judge step (RELEASE_VERSION_NOT_BUMPED, RELEASE_DEPENDENCY_SKEW,
 * RELEASE_DEPENDENCY_UNPUBLISHED) and the contexts anchors (no duplicate, no dangling link: PUSH_ANCHORS_RED).
 */
export const judgeHarnessPush = async (root: string): Promise<string> => {
    const plan = await judgePlan(root, listPackages(root))
    const report = checkAnchors(loadAnchors(root))
    const red = [...report.duplicates.map((item) => `ANCHOR_DUPLICATE ${item.id}: ${item.places.join(", ")}`), ...report.dangling.map((item) => `ANCHOR_DANGLING ${item.ref} (named at ${item.from}:${String(item.line)})`)]
    if (red.length > 0) {
        const redSuffix = red.length > 10 ? `; and ${String(red.length - 10)} more` : ""
        throw new Refusal("PUSH_ANCHORS_RED", `contexts anchors are red, CI's gate would refuse: ${red.slice(0, 10).join("; ")}${redSuffix}`)
    }
    return `publish plan judged; anchors green\n${planTable(plan)}`
}
