import { captureNpm } from "../../shared/exec.js"
import { repositoryRoot } from "../../shared/git.js"
import { EVERYONE, defineVerb } from "../../shared/verb.js"
import { listPackages } from "../../shared/workspace.js"
import { STACK_PINS, cliPinSkews, describeSkews } from "../../shared/check/cli-pins.js"
import type { PinSkew } from "../../shared/check/cli-pins.js"

/**
 * Whether a skew only waits on npm: its pin names the version this repository's package folder holds, and npm answers that
 * version with a 404, so the publication of this commit (publish.yml) is what brings it. The CLI cannot require a version
 * npm does not serve, so between the two phases of a release its requirement trails the pin by design; `release publish` still
 * holds the CLI on the skew (assertCliPins). A registry that cannot be asked is not a 404: the skew stays red.
 */
const awaitsPublication = async (skew: PinSkew, due: ReadonlyMap<string, string>, root: string): Promise<boolean> => {
    if (skew.expected === undefined || due.get(skew.package) !== skew.expected) return false
    const view = await captureNpm(["view", `${skew.package}@${skew.expected}`, "version"], root)
    return view.exitCode !== 0 && /\bE404\b|404 Not Found/u.test(`${view.stdout}${view.stderr}`)
}

/** The flag of the cache's nightly verify (check.ts `verifyLightGates`). */
export const OWN_VERSION_NOTE = "note-own-version"

/** True when the pin names the version this repository's own package folder holds: all that stands between it and green is the publication. */
const pinsOwnVersion = (skew: PinSkew, due: ReadonlyMap<string, string>): boolean => skew.expected !== undefined && due.get(skew.package) === skew.expected

/**
 * What the skews come to. `waits[i]` says npm does not serve the pin of `skews[i]` yet. With `noteOwn`, a skew that pins this repository's own version is a note and
 * npm is not looked at: the same commit reads the same before and after its publication. Every other skew is red unless it waits.
 */
export const judgeSkews = (skews: readonly PinSkew[], waits: readonly boolean[], due: ReadonlyMap<string, string>, noteOwn: boolean): { readonly notes: PinSkew[]; readonly pending: PinSkew[]; readonly red: PinSkew[] } => {
    const notes = noteOwn ? skews.filter((skew) => pinsOwnVersion(skew, due)) : []
    const rest = skews.map((skew, index) => ({ skew, waiting: waits[index] === true })).filter(({ skew }) => !notes.includes(skew))
    return { notes, pending: rest.filter((each) => each.waiting).map((each) => each.skew), red: rest.filter((each) => !each.waiting).map((each) => each.skew) }
}

/**
 * `starci check pins`: the CLI's @starci requirements and locked installs agree with contexts/package/stack/pins.yaml; red names each skew.
 * A skew whose pinned version is this commit's own unpublished package version is pending, not red: the CLI follows once npm serves it.
 */
export const checkPinsVerb = defineVerb({
    path: ["check", "pins"],
    summary: `judge the CLI's own @starci packages against ${STACK_PINS}: every requirement of cli/package.json and every copy cli/package-lock.json resolves is at its pin; red names each CLI_PIN_SKEW with the package, where, the pin and the version found; pending (exit 0) when every skew pins a version of this repository that npm does not serve yet, which the commit's publication brings`,
    effect: "read",
    judges: true,
    roles: EVERYONE,
    schema: "starci/check-pins",
    flags: {
        [OWN_VERSION_NOTE]: { kind: "boolean", summary: "write a skew that pins this repository's own package version as a note, not red, whether npm serves it or not: for the cache's nightly verify, which judges records and not the moment of a release" },
    },
    run: async (context, flags) => {
        const noteOwn = flags[OWN_VERSION_NOTE]
        const root = await repositoryRoot(context.cwd)
        const skews = cliPinSkews(root)
        if (skews.length === 0) {
            return { data: { skews, pending: [], verdict: "green" }, message: [`the CLI takes every @starci package at its ${STACK_PINS} pin`, "verdict: green"].join("\n"), exitCode: 0 }
        }
        const due = new Map(listPackages(root).map((pkg) => [pkg.name, pkg.version]))
        const waits = await Promise.all(skews.map((skew) => (noteOwn && pinsOwnVersion(skew, due) ? Promise.resolve(false) : awaitsPublication(skew, due, root))))
        const { notes, pending, red } = judgeSkews(skews, waits, due, noteOwn)
        const verdict = red.length > 0 ? "red" : pending.length > 0 ? "pending" : "green"
        const noted = describeSkews(notes).map((line) => `note: ${line}`)
        const lines = verdict === "pending"
            ? [...noted, ...describeSkews(pending).map((line) => `pending: ${line}`), `each pinned version is this commit's own package, not on npm yet: the publish run (publish.yml) brings it, then raise the CLI requirement and lockfile to the pin (npm install in cli/)`]
            : [...noted, ...describeSkews(red)]
        return { data: { skews, pending, verdict }, message: [...lines, `verdict: ${verdict}`].join("\n"), exitCode: verdict === "red" ? 1 : 0 }
    },
})
