import { uptime } from "node:os"
import { join } from "node:path"
import { captureToolSync } from "./exec.js"

/** When this process started, as the OS would report it (epoch ms): now less its uptime. Free, unlike asking the OS for another pid's start. */
export const selfStartMs = (): number => Math.round(Date.now() - process.uptime() * 1000)

/**
 * The host's boot time, epoch ms rounded to the second: now less the uptime. It names the boot session, whose processes are all gone
 * once the host boots again. A suspend that pauses the uptime clock moves the reading, so a boot difference never outweighs a pid
 * proven alive with its recorded start (`judgeHolder`).
 */
export const bootMs = (): number => Math.round((Date.now() - uptime() * 1000) / 1000) * 1000

/** When process `pid` started, epoch ms, read from the OS; null when it is not running or the host does not say. */
export const processStartMs = (pid: number): number | null => {
    if (process.platform === "win32") {
        const shell = join(process.env.SystemRoot ?? String.raw`C:\Windows`, "System32", "WindowsPowerShell", "v1.0", "powershell.exe")
        const script = `$p = Get-Process -Id ${String(pid)} -ErrorAction SilentlyContinue; if ($p -and $p.StartTime) { [Console]::Out.Write([long]($p.StartTime.ToUniversalTime() - [datetime]'1970-01-01').TotalMilliseconds) }`
        const run = captureToolSync(shell, ["-NoProfile", "-NonInteractive", "-Command", script], process.cwd(), 15_000)
        const ms = Number(run.stdout)
        return run.exitCode === 0 && run.stdout !== "" && Number.isFinite(ms) ? ms : null
    }
    const run = captureToolSync("ps", ["-o", "lstart=", "-p", String(pid)], process.cwd(), 15_000)
    const ms = Date.parse(run.stdout)
    return run.exitCode === 0 && Number.isFinite(ms) ? ms : null
}
