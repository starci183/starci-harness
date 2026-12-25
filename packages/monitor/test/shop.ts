import { fork } from "node:child_process"
import type { ChildProcess } from "node:child_process"
import { once } from "node:events"
import { fileURLToPath } from "node:url"

/** The app of the proof in a process of its own. */
export interface Shop {
    readonly url: string
    readonly child: ChildProcess
    /** What it wrote to stderr. */
    readonly stderr: () => string
    /** Ends it as a deploy does, and answers its exit code. */
    stop(): Promise<number | null>
}

/** Starts it with these settings. */
export const startShop = async (settings: Readonly<Record<string, string>>): Promise<Shop> => {
    const child = fork(fileURLToPath(new URL("shop.process.ts", import.meta.url)), [], { env: { ...process.env, ...settings, NODE_TEST_CONTEXT: "" }, stdio: ["ignore", "inherit", "pipe", "ipc"] })
    let errors = ""
    child.stderr?.setEncoding("utf8").on("data", (text: string) => { errors += text })
    const ended = once(child, "exit").then(() => { throw new Error(`the app ended before it listened: ${errors}`) })
    const [message] = await Promise.race([once(child, "message"), ended]) as [{ readonly port: number }]
    ended.catch(() => undefined)
    return {
        url: `http://127.0.0.1:${String(message.port)}`,
        child,
        stderr: () => errors,
        stop: async () => {
            if (child.exitCode === null) {
                const end = once(child, "exit")
                child.send("stop")
                await end
            }
            return child.exitCode
        },
    }
}
