import { loadPolicy, resolveProfile } from "../../shared/config/policy.js"
import { Refusal } from "../../shared/errors.js"
import { branchBase, changedFiles, refExists, repositoryRoot } from "../../shared/git.js"
import { EVERYONE, defineVerb } from "../../shared/verb.js"
import { describeSecrets, scanSecrets } from "../../shared/check/secrets-scan.js"
import type { SecretReport } from "../../shared/check/secrets-scan.js"
import { treeFiles } from "../../shared/check/tree-files.js"

interface SecretsData extends SecretReport {
    readonly base: string | null
    readonly profile: string
}

/** `starci check secrets`: the secret scan of the changed files as they stand (the whole tree with --all), per contexts/lane/data/security.yaml. */
export const checkSecretsVerb = defineVerb({
    path: ["check", "secrets"],
    summary: "scan the changed files (every file with --all) for secrets per contexts/lane/data/security.yaml; red with file:line and rule, never the value",
    effect: "read",
    judges: true,
    roles: EVERYONE,
    schema: "starci/check-secrets",
    flags: {
        base: { kind: "string", summary: "compare against this ref (default the branch base: origin/main on main, else the fork point from main or origin/main)" },
        all: { kind: "boolean", summary: "scan every file of the tree" },
    },
    run: async (context, flags) => {
        const root = await repositoryRoot(context.cwd)
        const policy = loadPolicy(root)
        const choice = resolveProfile(policy, context.treeRoot)
        let base: string | null = null
        let files: string[]
        if (flags.all) files = await treeFiles(root)
        else {
            base = flags.base ?? (await branchBase(root))
            if (!(await refExists(root, base))) throw new Refusal("CHECK_BASE_UNKNOWN", `the base ${base} does not exist here`)
            files = await changedFiles(root, base)
        }
        const report = scanSecrets(root, files, policy, choice.name, flags.all)
        const data: SecretsData = { ...report, base, profile: choice.name }
        return { data, message: describeSecrets(report).join("\n"), exitCode: report.verdict === "red" ? 1 : 0 }
    },
})
