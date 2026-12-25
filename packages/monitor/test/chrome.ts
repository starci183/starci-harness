import { spawn } from "node:child_process"
import { once } from "node:events"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

/** One tab of a headless Chrome with a profile of its own. */
export interface Tab {
    /** Goes to an address and waits until it has loaded. */
    open(url: string): Promise<void>
    /** Runs an expression in the page. */
    run(expression: string): Promise<unknown>
    close(): Promise<void>
}

const { CHROME_PATH = "C:/Program Files/Google/Chrome/Application/chrome.exe" } = process.env

interface Answer { readonly id?: number; readonly method?: string; readonly result?: Readonly<Record<string, unknown>> }

/** Starts Chrome and speaks its own protocol with it: no library drives the page. */
export const openTab = async (): Promise<Tab> => {
    const profile = await mkdtemp(join(tmpdir(), "monitor-chrome-"))
    const chrome = spawn(CHROME_PATH, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] })
    const port = await new Promise<string>((resolve, reject) => {
        let text = ""
        chrome.stderr.setEncoding("utf8").on("data", (chunk: string) => {
            text += chunk
            const found = /ws:\/\/127\.0\.0\.1:(\d+)\//u.exec(text)?.[1]
            if (found !== undefined) resolve(found)
        })
        chrome.once("exit", () => { reject(new Error(`Chrome ended: ${text}`)) })
    })
    const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json() as readonly { readonly type: string; readonly webSocketDebuggerUrl: string }[]
    const socket = new WebSocket(pages.find(({ type }) => type === "page")?.webSocketDebuggerUrl ?? "")
    await once(socket, "open")
    const answers = new Map<number, (answer: Answer) => void>()
    let loaded: () => void = () => undefined
    socket.addEventListener("message", ({ data }) => {
        const answer = JSON.parse(String(data)) as Answer
        if (answer.id !== undefined) answers.get(answer.id)?.(answer)
        if (answer.method === "Page.loadEventFired") loaded()
    })
    let last = 0
    const call = (method: string, params: Readonly<Record<string, unknown>> = {}): Promise<Answer> => new Promise((resolve) => {
        last += 1
        answers.set(last, resolve)
        socket.send(JSON.stringify({ id: last, method, params }))
    })
    await call("Page.enable")
    return {
        open: async (url) => {
            const load = new Promise<void>((resolve) => { loaded = resolve })
            await call("Page.navigate", { url })
            await load
        },
        run: async (expression) => {
            const { result } = await call("Runtime.evaluate", { expression, awaitPromise: true, userGesture: true, returnByValue: true })
            return (result?.result as { readonly value?: unknown } | undefined)?.value
        },
        close: async () => {
            const end = once(chrome, "exit")
            void call("Browser.close")
            await end
            await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
        },
    }
}
