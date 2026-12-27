import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import type { Server } from "node:net"
import { createServer } from "node:net"
import { join } from "node:path"
import { STEPS_ERROR_CODES, StepsError, systemCodeOf } from "../errors.ts"
import type { LockHolder } from "../journal.ts"
import type { ReleaseLock, RunLock } from "../ports.ts"

/** The name in the system's own table of names, which is no file: the system gives it to one program and takes it back the moment that program is gone. */
const addressOf = (name: string): string => {
    if (process.platform === "linux") return `\0${name}`
    if (process.platform === "win32") return `\\\\.\\pipe\\${name}`
    throw new StepsError({ code: STEPS_ERROR_CODES.SystemUnsupported, params: { system: process.platform } })
}

const isTaken = (error: Error): boolean => "code" in error && (error.code === "EADDRINUSE" || error.code === "EACCES")

const isHolder = (value: unknown): value is LockHolder =>
    typeof value === "object" && value !== null && "self" in value && typeof value.self === "object" && "children" in value && Array.isArray(value.children)

/**
 * The lock of a machine as a name the system hands out, so there is no dead holder to judge and no moment in which two programs both take over from one. Who holds
 * it stands beside it in `holder.json`, for the person who is refused and for the programs a killed run left behind.
 */
export class SocketLock implements RunLock {
    private readonly folder: string
    private readonly name: string

    /** Programs with the same `name` keep out of each other's way; `folder` holds the word about the holder. */
    constructor(folder: string, name: string) {
        this.folder = folder
        this.name = name
    }

    take(): Promise<ReleaseLock | null> {
        const address = addressOf(this.name)
        return new Promise((resolve, reject) => {
            const server: Server = createServer((socket) => {
                socket.destroy()
            })
            server.once("error", (error) => {
                if (isTaken(error)) resolve(null)
                else reject(error)
            })
            server.listen({ path: address, exclusive: true }, () => {
                // the name is held as long as the program lives, and does not keep it alive
                server.unref()
                resolve(
                    () =>
                        new Promise((done) => {
                            server.close(() => {
                                done()
                            })
                        }),
                )
            })
        })
    }

    holder(): LockHolder | null {
        try {
            const value: unknown = JSON.parse(readFileSync(this.path(), "utf8"))
            return isHolder(value) ? value : null
        } catch {
            // nobody has held it yet; a word that cannot be read names no program to wait for
            return null
        }
    }

    describe(holder: LockHolder): void {
        const path = this.path()
        try {
            mkdirSync(this.folder, { recursive: true, mode: 0o700 })
            chmodSync(this.folder, 0o700)
            writeFileSync(`${path}.next`, JSON.stringify(holder), { mode: 0o600 })
            renameSync(`${path}.next`, path)
        } catch (cause) {
            const reason = systemCodeOf(cause) ?? String(cause)
            throw new StepsError({ code: STEPS_ERROR_CODES.JournalUnwritable, params: { path, reason }, cause })
        }
    }

    private path(): string {
        return join(this.folder, "holder.json")
    }
}
