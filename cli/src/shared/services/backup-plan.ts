import { existsSync } from "node:fs"
import { parse as parsePath } from "node:path"
import { ownerStore, requireKey } from "../../core/infra/sealed.js"
import { BACKUP_SERVICE, backupSettings, backupStatus, credentialKey, startWatching, statusLines } from "../../core/services/backup-pull.js"
import type { BackupSettings } from "../../core/services/backup-pull.js"
import type { MachineScope } from "../../core/services/host-machine.js"
import { serviceSettings } from "../../core/services/host-roles.js"
import { LOCAL, machineSealedFile } from "../../core/services/machines.js"
import { Refusal } from "../errors.js"

/**
 * `starci host backup status|run|login` and what `vps up local` needs of the service `backup.pull` (contexts/machine/server.yaml
 * "Backup copies"). The registry password of each app is sealed to the owner key in this machine's sealed file and opened in memory only.
 */

/** The settings of a machine's `backup.pull`, validated. */
export const backupSettingsOf = (scope: Pick<MachineScope, "catalog" | "machine">): BackupSettings => backupSettings(serviceSettings(scope.catalog, scope.machine, BACKUP_SERVICE))

/** The sealed registry password of an app; a missing one is refused naming the command that seals it. */
export const sealedPassword = async (app: string): Promise<string> => {
    const file = machineSealedFile(LOCAL)
    const fix = `starci host backup login --app ${app} --execute`
    if (!existsSync(file)) throw new Refusal("BACKUP_LOGIN_MISSING", `no registry password is sealed for ${app}: ${fix}`)
    const held = (await ownerStore()).open(file)
    if ((held[credentialKey(app)] ?? "").trim() === "") throw new Refusal("BACKUP_LOGIN_MISSING", `no registry password is sealed for ${app}: ${fix}`)
    return requireKey(held, credentialKey(app), file)
}

/** What keeps the job from being installed: the settings, the drive of the folder, a sealed password per app. Empty when it can be. */
export const backupBlockers = async (scope: MachineScope): Promise<string[]> => {
    let settings: BackupSettings
    try {
        settings = backupSettingsOf(scope)
    } catch (error: unknown) {
        return [error instanceof Error ? error.message : String(error)]
    }
    const drive = parsePath(settings.to).root
    const blockers = existsSync(drive) ? [] : [`${drive} is not there, so ${settings.to} cannot be written`]
    for (const app of settings.apps) {
        try {
            await sealedPassword(app.name)
        } catch (error: unknown) {
            blockers.push(error instanceof Error ? error.message : String(error))
        }
    }
    return blockers
}

/** Refuses an installation that could not pull, then starts the ten-day count of each app. */
export const prepareBackup = async (scope: MachineScope): Promise<void> => {
    const blockers = await backupBlockers(scope)
    if (blockers.length > 0) throw new Refusal("BACKUP_NOT_READY", `${blockers.join("; ")}; nothing is installed`)
    startWatching(backupSettingsOf(scope))
}

/** The status lines of a machine's copies, or why its settings do not read; touches the copy folder only. */
export const backupSummary = (scope: Pick<MachineScope, "catalog" | "machine">): { readonly lines: string[]; readonly warned: boolean } => {
    try {
        const rows = backupStatus(backupSettingsOf(scope))
        return { lines: statusLines(rows), warned: rows.some((row) => row.warning !== null) }
    } catch (error: unknown) {
        return { lines: [error instanceof Error ? error.message : String(error)], warned: true }
    }
}
