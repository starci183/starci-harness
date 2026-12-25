import { repositoryRoot } from "../../shared/git.js"
import { EVERYONE, defineVerb } from "../../shared/verb.js"
import { listPackages } from "../../shared/workspace.js"
import { shapeFindings } from "../../shared/release/publish-shape.js"

/**
 * `starci check publish-shape`: no publishable package of the repository requires (`dependencies`, `peerDependencies`) a `file:`, `link:` or `workspace:` specifier or a private
 * sibling. Red names each package and the fix (RELEASE_PUBLISH_SHAPE); runs in every gate, so a landing cannot carry what the registry would 404 or refuse to install.
 */
export const checkPublishShapeVerb = defineVerb({
    path: ["check", "publish-shape"],
    summary: "judge the shape every publishable package ships in: no file:/link:/workspace: specifier in dependencies or peerDependencies (a link belongs in devDependencies beside a real range) and no requirement on a private sibling; red names each package",
    effect: "read",
    judges: true,
    roles: EVERYONE,
    schema: "starci/check-publish-shape",
    flags: {},
    run: async (context) => {
        const root = await repositoryRoot(context.cwd)
        const findings = shapeFindings(listPackages(root))
        if (findings.length === 0) return { data: { findings, verdict: "green" }, message: "every publishable package ships a registry-installable shape\nverdict: green", exitCode: 0 }
        return { data: { findings, verdict: "red" }, message: [...findings.map((line) => `RELEASE_PUBLISH_SHAPE ${line}`), "verdict: red"].join("\n"), exitCode: 1 }
    },
})
