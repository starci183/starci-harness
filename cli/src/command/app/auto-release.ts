import { Refusal } from "../../shared/errors.js"
import { mainCheckout, repositoryRoot } from "../../shared/git.js"
import { defineVerb } from "../../shared/verb.js"
import { lanesDir } from "../../shared/lane/lane-state.js"
import { isHarnessCheckout } from "../../shared/harness-checkout.js"
import { autoRelease, realAutoReleaseDeps } from "../../shared/lane/auto-release.js"

/** `starci app auto-release`: the automatic release of an app, as the dev CI watcher runs it after a green dev; dry until --execute. */
export const appAutoReleaseVerb = defineVerb({
    path: ["app", "auto-release"],
    summary: "the automatic release of an app (the dev CI watcher runs it once the dev CI of a landing is green): when dev's tip is --sha and its package.json version has no release tag, a worktree at it runs starci app check --release --execute and starci app release push --execute (main and the tag, never forced), one release of an app at a time; a red step is recorded for the owner's channel and pushes nothing past itself; dry until --execute",
    effect: "remote",
    roles: ["owner", "release", "coordinator", "lead", "debug"],
    schema: "starci/app-auto-release",
    flags: {
        dir: { kind: "string", summary: "the lanes folder (default: STARCI_LANES_DIR, else lanes.root)" },
        sha: { kind: "string", summary: "the dev commit whose CI is green; a dev that moved past it releases nothing (the CI of its newer tip does)" },
        execute: { kind: "boolean", summary: "release for real (default: say what would be released)" },
    },
    run: async (context, flags) => {
        const root = await repositoryRoot(context.cwd)
        if (isHarnessCheckout(root)) throw new Refusal("APP_RELEASE_AUTO_HARNESS", "the harness releases through promote.yml (starci release promote), not app auto-release")
        const data = await autoRelease({ repo: await mainCheckout(root), lanes: lanesDir(flags.dir), sha: flags.sha, execute: flags.execute, say: context.progress }, realAutoReleaseDeps)
        return { data, message: data.lines.join("\n") }
    },
})
