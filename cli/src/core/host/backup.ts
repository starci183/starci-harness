import { existsSync } from "node:fs"
import { parse as parsePath } from "node:path"
import { ownerStore, requireKey } from "../infra/sealed.js"
import { promptHidden } from "../infra/local.js"
import { BACKUP_SERVICE, backupSettings, backupStatus, credentialKey, dumpTags, runPull, startWatching, statusLines } from "../services/backup-pull.js"
import type { BackupSettings } from "../services/backup-pull.js"
import { machineScope } from "../services/host-machine.js"
import type { MachineScope } from "../services/host-machine.js"
import { placementOf, serviceSettings } from "../services/host-roles.js"
import { jobState } from "../services/host-schedule.js"
import type { JobState } from "../services/host-schedule.js"
import { LOCAL, machineSealedFile } from "../services/machines.js"
import { Refusal, UsageError } from "../../shared/errors.js"
import { captureTool } from "../../shared/exec.js"
import { defineVerb } from "../../shared/verb.js"
import type { VerbResult } from "../../shared/verb.js"

/**
 * `starci host backup status|run|login` and what `host up --host local` needs of the service `backup.pull` (contexts/harness/managed-vps.md
 * "Backup copies"). The registry password of each app is sealed to the owner key in this machine's sealed file and opened in memory only.
 */

/** The settings of a machine's `backup.pull`, validated. */
export const backupSettingsOf = (scope: Pick<MachineScope, "catalog" | "machine">): BackupSettings => backupSettings(serviceSettings(scope.catalog, scope.machine, BACKUP_SERVICE))

/** The sealed registry password of an app; a missing one is refused naming the command that seals it. */
const sealedPassword = async (app: string): Promise<string> => {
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

const TOAST = [
    "$null = [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]",
    "$null = [Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime]",
    "$x = New-Object Windows.Data.Xml.Dom.XmlDocument",
    "$t = [Security.SecurityElement]::Escape($env:STARCI_WARNING)",
    "$x.LoadXml(\"<toast scenario='reminder'><visual><binding template='ToastGeneric'><text>StarCi backup</text><text>$t</text></binding></visual><actions><action content='OK' arguments='ok'/></actions></toast>\")",
    "[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe').Show((New-Object Windows.UI.Notifications.ToastNotification $x))",
].join("; ")

/** Shows a warning on the desktop: a notification that stays until it is dismissed. One that cannot be shown leaves the note in the copy folder. */
const notify = async (warning: string, cwd: string): Promise<void> => {
    try {
        if (process.platform === "win32") await captureTool("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", TOAST], cwd, { timeoutMs: 60_000, env: { STARCI_WARNING: warning } })
        else await captureTool("notify-send", ["--urgency=critical", "StarCi backup", warning], cwd, { timeoutMs: 60_000 })
    } catch {
        // No desktop to show it on: WARNING_FILE, `vps show` and `host doctor` still say it.
    }
}

type BackupResult = Promise<VerbResult<unknown>>

const status = async (scope: MachineScope, settings: BackupSettings, cwd: string): BackupResult => {
    const placement = placementOf(scope.catalog, BACKUP_SERVICE, "local")
    const job: JobState = placement?.via === "host-schedule" ? await jobState(BACKUP_SERVICE, placement, cwd) : { state: "absent", evidence: "the catalog gives it no job" }
    const apps = backupStatus(settings)
    const red = job.state !== "installed" || apps.some((app) => app.warning !== null)
    return { data: { job, to: settings.to, keep: settings.keep, apps }, message: [`job ${job.state}: ${job.evidence}`, `copies in ${settings.to}, the newest ${String(settings.keep)} kept`, ...statusLines(apps).map((line) => `  ${line}`)].join("\n"), ...(red ? { exitCode: 1 } : {}) }
}

const run = async (settings: BackupSettings, options: { readonly only: string | undefined; readonly due: boolean; readonly execute: boolean }, cwd: string): BackupResult => {
    if (!options.execute) {
        const lines = settings.apps.filter((app) => options.only === undefined || app.name === options.only).map((app) => `  ${app.name}: the newest dump of ${app.registry}/${app.repository} to ${settings.to}, the newest ${String(settings.keep)} kept`)
        return { data: { executed: false, apps: settings.apps }, message: ["host backup run: dry run (add --execute to pull)", ...lines].join("\n") }
    }
    let done
    try {
        done = await runPull(settings, { dueOnly: options.due, only: options.only }, { password: sealedPassword, notify: async (warning) => notify(warning, cwd) })
    } catch (error: unknown) {
        const reason = `the copies in ${settings.to} cannot be kept: ${error instanceof Error ? error.message : String(error)}`
        await notify(reason, cwd)
        throw new Refusal("BACKUP_FOLDER", reason)
    }
    const lines = [...done.outcomes.map((one) => `${one.app}: ${one.ok ? "ok" : "FAILED"} ${one.detail}`), ...done.warnings.map((warning) => `WARNING: ${warning}`)]
    const red = done.outcomes.some((one) => !one.ok) || done.warnings.length > 0
    return { data: { executed: true, ...done }, message: lines.length === 0 ? "nothing is due" : lines.join("\n"), ...(red ? { exitCode: 1 } : {}) }
}

const login = async (settings: BackupSettings, execute: boolean): BackupResult => {
    const file = machineSealedFile(LOCAL)
    const [app] = settings.apps
    if (app === undefined || settings.apps.length !== 1) throw new UsageError("host backup login takes --app <name>: one password at a time")
    if (!execute) return { data: { executed: false, app: app.name, login: app.login, file }, message: `host backup login: dry run (add --execute): reads the password of ${app.login} at a masked prompt (or on stdin), tries it on ${app.registry}/${app.repository} and seals it in ${file}` }
    const password = (await promptHidden(`registry password of ${app.login}`, false)).trim()
    if (password === "") throw new Refusal("BACKUP_LOGIN_EMPTY", "no password was given; nothing was sealed")
    let tried: string
    try {
        tried = `the registry accepts it (${String((await dumpTags(app, password)).length)} dumps)`
    } catch (error: unknown) {
        const reason = error instanceof Error ? error.message : String(error)
        if (reason.includes("refused the login")) throw new Refusal("BACKUP_LOGIN_REFUSED", `${reason}; nothing was sealed`)
        tried = `it could not be tried: ${reason}`
    }
    ;(await ownerStore()).write(file, { [credentialKey(app.name)]: password })
    return { data: { executed: true, app: app.name, login: app.login, file, tried }, message: `sealed the password of ${app.login} in ${file}; ${tried}` }
}

/** `starci host backup status|run|login`: the encrypted database copies this machine keeps under its role `backup`. */
export const hostBackupVerb = defineVerb({
    path: ["host", "backup"],
    summary: "the encrypted database copies this machine keeps under its role backup (service backup.pull): `status` (the default) prints the job and per app the date of the last good copy, reading only this machine; `run` pulls now the newest dump of each app (or --app), verifies its digest and keeps the newest ones, a dry run until --execute; `login --app <name>` takes the app's registry password at a masked prompt or on stdin and seals it to the owner key, a dry run until --execute. The copies stay encrypted: this machine is never given the key that opens them. The job is installed and removed by `host up --host local --execute`",
    effect: "host",
    roles: ["owner"],
    schema: "starci/host-backup",
    flags: {
        action: { kind: "string", summary: "status, run or login (default status)", positional: true },
        app: { kind: "string", summary: "one app of the setting backup.pull.from (default every one)" },
        due: { kind: "boolean", summary: "with run: only an app with no good copy since Sunday (what the job runs every hour)" },
        execute: { kind: "boolean", summary: "with run or login: do it (default: a dry run)" },
    },
    run: async (context, flags): Promise<VerbResult<unknown>> => {
        const action = flags.action ?? "status"
        if (!["status", "run", "login"].includes(action)) throw new UsageError(`host backup takes status, run or login, not ${action}`)
        const scope = machineScope(LOCAL)
        if (!scope.services.includes(BACKUP_SERVICE)) throw new Refusal("BACKUP_ROLE_OFF", `this machine does not hold the role backup: starci vps set local --roles +backup`)
        const all = backupSettingsOf(scope)
        const apps = flags.app === undefined ? all.apps : all.apps.filter((app) => app.name === flags.app)
        if (apps.length === 0) throw new Refusal("BACKUP_APP_UNKNOWN", `${flags.app ?? ""} is not in ${BACKUP_SERVICE}.from (${all.apps.map((app) => app.name).join(", ")})`)
        const settings = { ...all, apps }
        if (action === "run") return run(all, { only: flags.app, due: flags.due, execute: flags.execute }, context.cwd)
        if (action === "login") return login(settings, flags.execute)
        return status(scope, settings, context.cwd)
    },
})
