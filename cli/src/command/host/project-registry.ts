import { existsSync } from "node:fs"
import { readCore, textOf } from "../../shared/state/store.js"
/** The repositories the host registry lists that still exist. */
export const registeredRepositories = (): string[] =>
    readCore((db) => db.prepare("SELECT repo_root FROM ledgers WHERE state != 'retired'").all(), [])
        .map((row) => textOf(row.repo_root) ?? "").filter((root) => existsSync(root))
