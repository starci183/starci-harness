// spec-temp.mts - loaded ahead of a spec run of this repository (`node --import <this file> --test ...`): the run and every process it starts get one
// temporary folder of their own, removed when the run ends, green or red. A spec then leaves nothing in the machine's temporary folder, and neither does
// the code it runs. It loads spec-end.mts too, which turns a spec file red that did not come to its end. A run that was killed cannot remove its folder: the next run removes it, by the process id in its name.
import "./spec-end.mts"
import { mkdtempSync, readdirSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, join } from "node:path"

const PREFIX = "starci-spec-"

const remove = (folder: string): void => {
    try {
        rmSync(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 })
    } catch (error) {
        process.stderr.write(`spec-temp: ${folder} stays: ${error instanceof Error ? error.message : String(error)}\n`)
    }
}

const isRunning = (pid: number): boolean => {
    try {
        process.kill(pid, 0)
        return true
    } catch (error) {
        return error instanceof Error && "code" in error && error.code === "EPERM"
    }
}

// The spec processes of the run inherit the folder and make none of their own.
if (!basename(tmpdir()).startsWith(PREFIX)) {
    const root = tmpdir()
    for (const name of readdirSync(root)) {
        const pid = /^starci-spec-(\d+)-/u.exec(name)?.[1]
        if (pid !== undefined && !isRunning(Number(pid))) remove(join(root, name))
    }
    const folder = mkdtempSync(join(root, `${PREFIX}${String(process.pid)}-`))
    for (const name of ["TEMP", "TMP", "TMPDIR"]) process.env[name] = folder
    process.on("exit", () => { remove(folder) })
}
