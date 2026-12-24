import { existsSync, readFileSync, statSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { Refusal } from "../../shared/errors.js"
import { loadPolicy, locateContexts } from "./policy.js"

/**
 * The host secret file of a harness root: `.config/secret.env`, beside settings.yaml in the root's private, git-ignored `.config/`
 * (contexts/harness/host.md "Host settings"). The one place; no other path is read. `.config.example/secret.env.example` names its keys.
 */
export const secretEnvIn = (root: string): string => join(root, ".config", "secret.env")

/** The root this CLI runs from: the checkout or the installed package, the folder that holds contexts/. */
const cliRoot = (): string => dirname(locateContexts())

/** The host secret file of this CLI: secretEnvIn of its root `root`. */
export const secretEnvPath = (root: string = cliRoot()): string => secretEnvIn(root)

/** Where a secret was found: the process environment wins over secret.env. */
export type SecretSource = "environment" | "secret.env"

/** One secret by its key: the value goes only to the caller that asked, never into output, errors or evidence. */
export interface Secret {
    readonly value: string
    readonly source: SecretSource
}

const unquote = (raw: string): string => {
    const quote = raw[0]
    if ((quote === '"' || quote === "'") && raw.length >= 2 && raw.endsWith(quote)) {
        const inner = raw.slice(1, -1)
        return quote === '"' ? inner.replaceAll(/\\([nrt"\\])/g, (_, escaped: string) => ({ n: "\n", r: "\r", t: "\t" })[escaped] ?? escaped) : inner
    }
    const comment = raw.search(/\s#/)
    return (comment === -1 ? raw : raw.slice(0, comment)).trim()
}

/** The value of `key` in dotenv text (KEY=VALUE, an optional `export `, quotes, # comments; the last line wins); no other key is kept. */
const valueIn = (text: string, key: string): string | undefined => {
    let found: string | undefined
    for (const line of text.split(/\r?\n/)) {
        const entry = /^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=(.*)$/.exec(line)
        if (entry?.[1] === key) found = unquote((entry[2] ?? "").trim())
    }
    return found
}

const fileValue = (key: string, file: string = secretEnvPath()): string | undefined => {
    let text: string
    try {
        text = readFileSync(file, "utf8")
    } catch (error: unknown) {
        const code = error instanceof Error && "code" in error ? String(error.code) : "unknown"
        if (code === "ENOENT") return undefined
        throw new Refusal("SECRET_ENV_UNREADABLE", `${file} is not readable (${code})`)
    }
    return valueIn(text, key)
}

/**
 * The one reader of host secrets: `key` from the process environment, else from the first secret.env of secretEnvFiles(cwd) that
 * sets it (this CLI's own, then the harness home's of the working folder, so an installed CLI run from D:/.claude reads
 * D:/.claude/.config/secret.env as SOPS_AGE_KEY is found), or undefined when
 * neither sets it (an empty value is unset). Only the keys contexts/checks/security.yaml `secretKeys` lists are read; any other is
 * refused SECRET_KEY_UNLISTED before a file is opened. No other key of the file is kept, and no message carries a value.
 */
export const lookupSecret = (key: string, root: string = cliRoot()): Secret | undefined => {
    const listed = loadPolicy().security.secretKeys
    if (!listed.includes(key)) throw new Refusal("SECRET_KEY_UNLISTED", `${key} is not a secret key the harness reads; contexts/checks/security.yaml secretKeys lists ${listed.join(", ")}`)
    const fromEnv = (process.env[key] ?? "").trim()
    if (fromEnv !== "") return { value: fromEnv, source: "environment" }
    for (const file of secretEnvFiles(process.cwd(), root)) {
        const fromFile = (fileValue(key, file) ?? "").trim()
        if (fromFile !== "") return { value: fromFile, source: "secret.env" }
    }
    return undefined
}

/** Where the owner sets `key`, for a refusal or a status line. */
export const secretHome = (key: string): string => `set ${key} in the harness .config/secret.env (see .config.example/secret.env.example) or in the environment`

/** The host key that holds the age identity apps' sealed members open with. */
const AGE_IDENTITY_KEY = "SOPS_AGE_KEY"

/** True when `dir` is a harness checkout: the folder that holds cli/, ops/checks.yaml and contexts/checks/quality.yaml. */
const isHarnessCheckout = (dir: string): boolean =>
    existsSync(join(dir, "cli")) && existsSync(join(dir, "ops", "checks.yaml")) && existsSync(join(dir, "policy", "quality.yaml"))

/**
 * The harness home of a folder: the nearest ancestor of `from` (itself included) that is a harness checkout, or whose `.claude`
 * folder is one (an app under `D:/apps/x` finds `D:/.claude`, the checkout every agent started below it inherits), else
 * undefined. A CLI an app installs (`<app>/node_modules/starci-harness`) is its own runtime root and carries no .config/secret.env,
 * so this is where the host's secret file is found for it.
 */
export const harnessHomeOf = (from: string): string | undefined => {
    let dir = resolve(from)
    for (;;) {
        if (isHarnessCheckout(dir)) return dir
        if (isHarnessCheckout(join(dir, ".claude"))) return join(dir, ".claude")
        const parent = dirname(dir)
        if (parent === dir) return undefined
        dir = parent
    }
}

/** Two paths name the same file, case folded on Windows. */
const samePath = (left: string, right: string): boolean => {
    const fold = (path: string): string => (process.platform === "win32" ? resolve(path).toLowerCase() : resolve(path))
    return fold(left) === fold(right)
}

/**
 * The main checkout of the git repository a worktree belongs to, read from the files git keeps (no git process): a linked worktree's
 * `.git` is a file `gitdir: <common>/worktrees/<name>` and that folder's `commondir` names the common git dir, whose parent is the main
 * checkout. Undefined for a main checkout (its `.git` is a folder), a folder outside git or a layout it does not know.
 */
export const mainCheckoutOf = (worktree: string): string | undefined => {
    try {
        const dotGit = join(worktree, ".git")
        if (!statSync(dotGit).isFile()) return undefined
        const pointer = /^gitdir:\s*(.+?)\s*$/m.exec(readFileSync(dotGit, "utf8"))?.[1]
        if (pointer === undefined) return undefined
        const gitDir = resolve(worktree, pointer)
        const common = resolve(gitDir, readFileSync(join(gitDir, "commondir"), "utf8").trim())
        return dirname(common)
    } catch {
        return undefined
    }
}

/**
 * The secret.env files every host secret is looked for in, in order: this CLI's own (secretEnvPath), then the harness home's of
 * `cwd` (harnessHomeOf) and the main checkout of the repository this CLI is a worktree of (mainCheckoutOf: a lane-built CLI in
 * `<lanes>/<lane>` finds the owner's `<harness>/.config/secret.env`), each only when it is a harness checkout and another file than one
 * already listed. Only paths are resolved; no file is opened.
 */
export const secretEnvFiles = (cwd: string, root: string = cliRoot()): string[] => {
    const own = secretEnvPath(root)
    const main = mainCheckoutOf(root)
    const homes = [harnessHomeOf(cwd), main !== undefined && isHarnessCheckout(main) ? main : undefined]
    const files = [own]
    for (const home of homes) {
        const file = home === undefined ? undefined : secretEnvIn(home)
        if (file !== undefined && !files.some((known) => samePath(known, file))) files.push(file)
    }
    return files
}

/**
 * The host's SOPS_AGE_KEY as @starci/hfs's last age identity source (after the environment and the app's own `.claude/secret.env`):
 * the process environment, else the first of secretEnvFiles(`cwd`) that sets it. Its label names the files it looks in, and once
 * read the one that held the key; the value is read only when nothing before it selects an identity, is never put in a label,
 * and is handed to the sops child alone. SOPS_AGE_KEY is listed in contexts/checks/security.yaml `secretKeys` (lookupSecret's guard).
 */
export const hostAgeIdentity = (cwd: string = process.cwd(), root: string = cliRoot()): { readonly label: string; readonly read: () => string | undefined } => {
    const files = secretEnvFiles(cwd, root)
    let holder: string | undefined
    return {
        get label() {
            return holder ?? files.join(", then ")
        },
        read: () => {
            const fromEnv = lookupSecret(AGE_IDENTITY_KEY, root)
            if (fromEnv?.source === "environment") {
                holder = "the environment"
                return fromEnv.value
            }
            for (const file of files) {
                const value = (fileValue(AGE_IDENTITY_KEY, file) ?? "").trim()
                if (value !== "") {
                    holder = file
                    return value
                }
            }
            return undefined
        },
    }
}
