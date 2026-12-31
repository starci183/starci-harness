import { Refusal } from "../../shared/errors.js"
import { mainCheckout, repositoryRoot } from "../../shared/git.js"
import { defineVerb } from "../../shared/verb.js"
import { lanesDir } from "../../shared/lane/lane-state.js"
import { isHarnessCheckout } from "../../shared/harness-checkout.js"
import { autoRelease, realAutoReleaseDeps } from "../../shared/lane/auto-release.js"
import { prepareMain } from "./prepare-main.js"

/** `starci app auto-release`: the release of an app, as the dev CI watcher runs it after a green dev, or with --prepare-main when somebody asks for it; dry until --execute. */
export const appAutoReleaseVerb = defineVerb({
    path: ["app", "auto-release"],
    summary: "the automatic release of an app (the dev CI watcher runs it once the dev CI of a landing is green): when dev's tip is --sha and its package.json version has no release tag, a worktree at it runs starci app check --release --execute and starci app release push --execute (main and the tag, never forced), one release of an app at a time; a red step is recorded for the owner's channel and pushes nothing past itself. With --prepare-main, the way of an app whose landings start no CI (land.unchecked): start ci.yml on dev's tip or follow its run, and, green, run the full check a landing still owes (app check --env prod, judged as main, settled by a commit on dev), then release; a dev that moves meanwhile is refused APP_RELEASE_AUTO_MOVED, one prepare-main of an app runs at a time, and dry it says what is owed, how the ci run stands, whether one would be started and what would be released; dry until --execute",
    effect: "remote",
    roles: ["owner", "release", "coordinator", "lead", "debug"],
    schema: "starci/app-auto-release",
    flags: {
        dir: { kind: "string", summary: "the lanes folder (default: STARCI_LANES_DIR, else lanes.root)" },
        sha: { kind: "string", summary: "the dev commit whose CI is green; a dev that moved past it releases nothing (the CI of its newer tip does)" },
        execute: { kind: "boolean", summary: "release for real (default: say what would be released)" },
        "prepare-main": { kind: "boolean", summary: "start or follow the CI of dev's tip first, then run the full check dev owes, then release" },
    },
    run: async (context, flags) => {
        const root = await repositoryRoot(context.cwd)
        if (isHarnessCheckout(root)) throw new Refusal("APP_RELEASE_AUTO_HARNESS", "the harness releases through promote.yml (starci release promote), not app auto-release")
        const given = { repo: await mainCheckout(root), lanes: lanesDir(flags.dir), execute: flags.execute, say: context.progress }
        if (flags["prepare-main"] && flags.sha !== undefined) throw new Refusal("CLI_USAGE", "--prepare-main takes dev's tip itself: drop --sha")
        const data = flags["prepare-main"] ? await prepareMain(given) : await autoRelease({ ...given, sha: flags.sha }, realAutoReleaseDeps)
        return { data, message: data.lines.join("\n") }
    },
})
