import { existsSync } from "node:fs"
import { join } from "node:path"
import { Refusal } from "../../shared/errors.js"
import { appStore } from "../../shared/hfs/hfs.js"
import { inLevel } from "../../shared/stack-units.js"
import { CUSTODY_KEY_MISSING, CUSTODY_UNREADABLE } from "./custody.js"

/** A sealed account asked for outside a dev unit: a machine signs in with a seeded account of the dev stack only. */
export const ACCOUNT_DEV_ONLY = "ACCOUNT_DEV_ONLY"

/** Where the password of the seeded account is sealed: key `key` of `.starcistacks/<env>/<stack>/secrets/<member>.enc.yaml` (look.json of the gallery, signIn.password). */
export interface SealedPassword {
    readonly member: string
    readonly key: string
}

/** Opens a sealed member as its keys and values (shared/hfs/hfs.ts appStore). */
export type OpenMember = (root: string, file: string) => Promise<Readonly<Record<string, string>>>

const openMember: OpenMember = async (root, file) => (await appStore(root)).open(file)

/**
 * The password of the seeded account of a dev unit, the one door by which `test look` and `test uat` open it. Refused outside dev before anything is opened;
 * every refusal names the file and the key, never a value.
 */
export const openPassword = async (root: string, unit: string, { member, key }: SealedPassword, open: OpenMember = openMember): Promise<string> => {
    if (!inLevel(unit, "dev")) throw new Refusal(ACCOUNT_DEV_ONLY, `${key} of ${unit} stays sealed: the test account is opened for a dev unit only; name one as --env dev/<stack>`)
    const file = join(root, ".starcistacks", unit, "secrets", `${member}.enc.yaml`)
    if (!existsSync(file)) throw new Refusal(CUSTODY_KEY_MISSING, `${file} is not there: the test account signs in with ${key} of it; seal it (starci app secret set --env ${unit})`)
    let password: string | undefined
    try {
        password = (await open(root, file))[key]?.trim()
    } catch (error: unknown) {
        throw new Refusal(CUSTODY_UNREADABLE, `${file} does not open on this machine: ${error instanceof Error ? (error.message.split("\n")[0] ?? "") : "sops refused"}`)
    }
    if (password === undefined || password === "") throw new Refusal(CUSTODY_KEY_MISSING, `${file} holds no ${key}, or an empty one; seal it (starci app secret set --env ${unit})`)
    return password
}
