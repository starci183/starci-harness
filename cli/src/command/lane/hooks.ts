import { repositoryRoot } from "../../shared/git.js"
import { EVERYONE, defineVerb } from "../../shared/verb.js"
import { healWorktreeHooks, requiredHooksPath } from "../../shared/worktree/worktree.js"

/**
 * `starci lane hooks`: writes the generated hooks folder of a worktree. `git worktree add` leaves out what git ignores, so a new lane lacks the folder
 * `core.hooksPath` names (husky's `.husky/_`), and git then skips every hook without a word. It runs before any install: husky of the main checkout writes it.
 */
export const laneHooksVerb = defineVerb({
    path: ["lane", "hooks"],
    summary: "write the generated hooks folder (core.hooksPath, husky's .husky/_) this worktree lacks, so git runs the repository's hooks here again; run it right after git worktree add; refused WORKTREE_HOOKS_MISSING when it cannot be written",
    effect: "local-write",
    roles: EVERYONE,
    schema: "starci/lane-hooks",
    flags: { cwd: { kind: "string", summary: "a folder of the worktree (default: the current directory)" } },
    run: async (context, flags) => {
        const root = await repositoryRoot(flags.cwd ?? context.cwd)
        const hooks = await requiredHooksPath(root)
        if (hooks !== undefined) await healWorktreeHooks(root, root)
        return { data: { root, hooks: hooks ?? null }, message: hooks === undefined ? `${root} declares no hooks folder` : `${hooks} is in place: git runs the hooks of ${root}` }
    },
})
