import { existsSync } from "node:fs"
import { readCore, textOf } from "../../shared/state/store.js"
/** The repositories whose ledgers the host registry lists and that exist. */
export const registeredRepositories = (): string[] =>
    readCore((db) => db.prepare("SELECT repo_root, file FROM ledgers WHERE state != 'retired'").all(), [])
        .filter((row) => existsSync(textOf(row.file) ?? "") && existsSync(textOf(row.repo_root) ?? ""))
        .map((row) => textOf(row.repo_root) ?? "")
