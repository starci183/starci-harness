import { readFileSync } from "node:fs"
import { join } from "node:path"
import { captureGitSync } from "../../shared/git.js"
import { Refusal } from "../../shared/errors.js"
import { defineVerb, EVERYONE } from "../../shared/verb.js"
import { isPinFile, judgePins, pinsOf, registryAsk } from "../../shared/infra/image-pins.js"
import type { ImagePin, PinVerdict } from "../../shared/infra/image-pins.js"

/**
 * `starci app images verify`: asks the registry of every image pinned by digest in the tracked files of this checkout for the manifest only (no
 * layer is downloaded). A digest the registry no longer holds refuses with IMAGES_PIN_GONE: whoever installs from this tree cannot pull it. A tag
 * that was rebuilt since the pin, and a registry that does not answer, limits or refuses the question, are warnings and never refuse.
 */

const PATHSPECS = ["*.yaml", "*.yml", "*.json", "Dockerfile*", "**/Dockerfile*", "*.Dockerfile"] as const

/** Every pin of the tracked files under `cwd`, with the files that hold it. */
export const trackedPins = (cwd: string): readonly ImagePin[] => {
    const listed = captureGitSync(["ls-files", "-z", "--", ...PATHSPECS], cwd)
    if (listed.exitCode !== 0) throw new Refusal("IMAGES_NO_REPOSITORY", "app images verify reads the tracked files of a git checkout")
    const files = listed.stdout.split("\0").filter(isPinFile)
    return pinsOf(files.map((file) => ({ file, text: readFileSync(join(cwd, file), "utf8") })))
}

const where = (verdict: PinVerdict): string => `${verdict.pin.image} (${verdict.pin.files.join(", ")})`

/** The warning lines of a run; inside GitHub Actions each one is an annotation. */
export const warningLines = (verdicts: readonly PinVerdict[], actions: boolean): readonly string[] =>
    verdicts
        .filter((verdict) => verdict.state === "rebuilt" || verdict.state === "unanswered")
        .map((verdict) => {
            const text = verdict.state === "rebuilt"
                ? `the tag was rebuilt since the pin, the pinned digest still pulls: ${where(verdict)}`
                : `not judged, ${verdict.why ?? "the registry did not answer"}: ${where(verdict)}`
            return actions ? `::warning::${text}` : `warning: ${text}`
        })

export const appImagesVerifyVerb = defineVerb({
    path: ["app", "images", "verify"],
    summary: "ask the registry of every image pinned by digest in the tracked files for its manifest only: a digest that is gone refuses (IMAGES_PIN_GONE); a tag rebuilt since the pin, or a registry that does not answer or limits the question, is a warning",
    effect: "read",
    judges: true,
    roles: EVERYONE,
    schema: "starci/app-images-verify",
    flags: {},
    run: async (context) => {
        const verdicts = await judgePins(trackedPins(context.cwd), registryAsk(fetch))
        for (const line of warningLines(verdicts, process.env.GITHUB_ACTIONS === "true")) context.progress(line)
        const count = (state: PinVerdict["state"]): number => verdicts.filter((verdict) => verdict.state === state).length
        const gone = verdicts.filter((verdict) => verdict.state === "gone")
        if (gone.length > 0) {
            throw new Refusal("IMAGES_PIN_GONE", `${String(gone.length)} pinned image(s) are no longer in their registry; pin the digest the registry holds now:\n${gone.map((verdict) => `  ${where(verdict)}`).join("\n")}`)
        }
        return {
            data: { pins: verdicts.map((verdict) => ({ image: verdict.pin.image, files: verdict.pin.files, state: verdict.state, why: verdict.why ?? null })) },
            message: `${String(verdicts.length)} pinned image(s): ${String(count("ok"))} found, ${String(count("rebuilt"))} with a rebuilt tag, ${String(count("unanswered"))} not judged, none gone`,
        }
    },
})
