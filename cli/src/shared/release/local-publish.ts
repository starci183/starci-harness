import { asToolRun, run as runHeavy } from "../heavy/index.js"
import { Refusal } from "../errors.js"
import { captureNpm } from "../exec.js"
import { affectedBy } from "./affected.js"
import { LOCAL_TAG, registryFlags, registryUrl } from "../../core/deps/local-registry.js"
import { tail } from "../../core/deps/packages.js"
import { CLI_DIR } from "../../core/deps/pack-loads.js"

/**
 * Every dependency before its dependent, as CI builds them (`release affected` with no base: the build order of each package, a
 * sibling it installs or builds against first), then the CLI.
 */
export const globalOrder = async (root: string): Promise<string[]> => {
    const plan = await affectedBy(root, undefined, undefined)
    return [...new Set([...plan.packages.flatMap((one) => one.build), CLI_DIR])]
}

export const stepFailed = (what: string, run: { readonly stdout: string; readonly stderr: string }): Refusal => new Refusal("PUBLISH_LOCAL_FAILED", `${what} failed:\n${tail(run.stdout, run.stderr)}`)

/**
 * The one publish of a packed tarball to the local registry, under the `local` tag, read back before it counts: both
 * `starci npm publish-local` (publishOne) and the dev line (publish-dev.ts) publish through it, so the command and its confirmation live once.
 */
export const publishLocalTarball = async (given: { readonly tarball: string; readonly dir: string; readonly name: string; readonly version: string; readonly port: number; readonly npmrc: string; readonly scratch: string }): Promise<void> => {
    const { tarball, dir, name, version, port, npmrc, scratch } = given
    const published = asToolRun(await runHeavy({ kind: "build", label: `npm publish ${name}@${version}`, cwd: scratch, workloadDir: dir, argv: ["npm", "publish", tarball, "--tag", LOCAL_TAG, "--provenance=false", "--userconfig", npmrc, ...registryFlags(port)], restartable: false }))
    if (published.exitCode !== 0) throw stepFailed(`npm publish of ${name}@${version} to ${registryUrl(port)}`, published)
    const view = await captureNpm(["view", `${name}@${version}`, "version", ...registryFlags(port)], scratch)
    if (view.exitCode !== 0 || view.stdout.trim() !== version) throw new Refusal("PUBLISH_NOT_CONFIRMED", `${name}@${version} is not readable from ${registryUrl(port)} after publishing`)
}
