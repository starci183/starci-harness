import assert from "node:assert/strict"
import { execFile, spawn } from "node:child_process"
import type { ChildProcess } from "node:child_process"
import { once } from "node:events"
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises"
import { createServer } from "node:net"
import type { AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { after, before, describe, it } from "node:test"
import { fileURLToPath } from "node:url"
import { promisify } from "node:util"
import { gzipSync } from "node:zlib"
import { openTab } from "./chrome.ts"
import type { Tab } from "./chrome.ts"
import { sweep, until } from "./containers.ts"
import { PAGE_APP } from "./page.app.ts"
import { startShop } from "./shop.ts"
import type { Shop } from "./shop.ts"
import { startTracker } from "./tracker.ts"
import type { StoredEvent, Tracker } from "./tracker.ts"

const run = promisify(execFile)
const PACKAGE = fileURLToPath(new URL("..", import.meta.url))
const NPM = join(dirname(process.execPath), "node_modules", "npm", "bin", "npm-cli.js")

let tracker: Tracker
let shop: Shop
let tab: Tab
let next: ChildProcess
let folder = ""
let site = ""
let metrics = ""

const freePort = async (): Promise<number> => {
    const server = createServer().listen(0, "127.0.0.1")
    await once(server, "listening")
    const { port } = server.address() as AddressInfo
    server.close()
    await once(server, "close")
    return port
}

const npm = (cwd: string, ...args: readonly string[]): Promise<{ readonly stdout: string }> => run(process.execPath, [NPM, ...args], { cwd, maxBuffer: 64 * 1024 * 1024 })

const NEXT = join("node_modules", "next", "dist", "bin", "next")

before(async () => {
    await sweep()
    tracker = await startTracker()
    const port = await freePort()
    metrics = `http://127.0.0.1:${String(port)}/metrics`
    shop = await startShop({ METRICS_PORT: String(port), SHOP_VITALS: "web" })
    folder = await mkdtemp(join(tmpdir(), "monitor-page-"))
    const { stdout } = await npm(PACKAGE, "pack", "--json", "--pack-destination", folder)
    const [packed] = JSON.parse(stdout.slice(stdout.lastIndexOf("\n[") + 1)) as readonly { readonly filename: string }[]
    for (const [path, text] of Object.entries(PAGE_APP)) {
        await mkdir(dirname(join(folder, path)), { recursive: true })
        await writeFile(join(folder, path), text)
    }
    await writeFile(join(folder, "package.json"), JSON.stringify({ private: true, dependencies: { "@starci/monitor": `file:${packed?.filename ?? ""}`, next: "16.4.5", react: "19.2.3", "react-dom": "19.2.3" } }))
    await npm(folder, "install", "--no-audit", "--no-fund")
    const env = { ...process.env, NEXT_PUBLIC_DSN: tracker.dsn, NEXT_PUBLIC_VITALS: `${shop.url}/monitor/vitals`, NEXT_TELEMETRY_DISABLED: "1", NODE_ENV: "production" as const }
    await run(process.execPath, [NEXT, "build"], { cwd: folder, env, maxBuffer: 64 * 1024 * 1024 })
    const sitePort = String(await freePort())
    next = spawn(process.execPath, [NEXT, "start", "--port", sitePort, "--hostname", "127.0.0.1"], { cwd: folder, env, stdio: "ignore" })
    site = `http://127.0.0.1:${sitePort}`
    await until("the Next app", () => fetch(site).then(({ ok }) => ok, () => false))
    tab = await openTab()
}, { timeout: 900_000 })

after(async () => {
    await tab.close()
    const end = once(next, "exit")
    next.kill()
    await end
    await shop.stop()
    await sweep(process.pid)
    await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
})

const arrived = async (title: string): Promise<StoredEvent> => {
    const find = async (): Promise<readonly StoredEvent[]> => (await tracker.events()).filter((event) => event.title.startsWith(title))
    await until(`${title} in GlitchTip`, async () => (await find()).length > 0)
    const [event, ...more] = await find()
    assert.ok(event)
    assert.equal(more.length, 0)
    return event
}

describe("a built Next app", () => {
    it("sends an error nobody caught, once, with its page and release and nothing of the visitor", async () => {
        await tab.open(`${site}/orders/7781?email=query.person@example.com`)
        await tab.run("document.getElementById('throw').click()")
        const event = await arrived("TypeError: the button failed for [email]")
        assert.equal(event.release, "shop@1.2.3")
        assert.equal(event.transaction, "/orders/[id]")
        for (const [name, value] of Object.entries({ source: "browser", web: "web", page: "/orders/[id]", commit: "abc1234" })) assert.equal(event.tags[name], value, name)
        assert.match(JSON.stringify(event.data), /app:\/\/\/_next\/static\//u)
    })

    it("sends an error of a screen through its error.js, once", async () => {
        await tab.run("document.getElementById('break').click()")
        const event = await arrived("RangeError: the order did not render for [email]")
        assert.equal(event.tags.event, "orders.page-failed")
    })

    it("sends an error of the server from the server alone", async () => {
        await tab.open(`${site}/server/9917?email=query.person@example.com`)
        const event = await arrived("URIError: the server page failed for [email]")
        assert.equal(event.tags.source, "next")
        assert.equal(event.tags.route, "/server/[id]")
    })

    it("brings the vitals to the metrics of the back end, under the template of the page", async () => {
        await tab.open(`${site}/orders/7781`)
        await tab.run("new Promise((resolve) => setTimeout(resolve, 1500))")
        await tab.open("about:blank")
        const line = /^\S*lcp\S*_count\{[^}]*page="\/orders\/\[id\]"[^}]*\} [1-9]/mu
        await until("the vitals", async () => line.test(await (await fetch(metrics)).text()), 15_000)
        const text = await (await fetch(metrics)).text()
        assert.ok(!text.includes("7781"))
    })

    it("left nothing of the visitor at the tracker", async (context) => {
        const dump = await tracker.dump()
        for (const secret of ["query.person", "click.person", "render.person", "server.person", "7781", "9917", "HeadlessChrome", "Mozilla"]) assert.ok(!dump.includes(secret), `${secret} arrived`)
        const chunks = join(folder, ".next", "static", "chunks")
        const files = await Promise.all((await readdir(chunks, { recursive: true })).filter((name) => name.endsWith(".js")).map(async (name) => ({ name, text: await readFile(join(chunks, name), "utf8") })))
        const sizeOf = (mark: string): string => files.filter(({ text }) => text.includes(mark)).map(({ name, text }) => `${name} ${String(gzipSync(text).length)} B`).join(", ")
        // what every page carries: the entry as it is published, before the build of the app makes it smaller
        const entry = gzipSync(await readFile(join(folder, "node_modules", "@starci", "monitor", "dist", "browser", "index.js"))).length
        context.diagnostic(`the entry (gzip): ${String(entry)} B`)
        assert.ok(entry < 2048)
        context.diagnostic(`files with the sender (gzip): ${sizeOf("sentry_key")}`)
        context.diagnostic(`files with the vitals (gzip): ${sizeOf("largest-contentful-paint")}`)
    })
})
