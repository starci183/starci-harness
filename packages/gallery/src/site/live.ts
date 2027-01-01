// The server that follows the code: the book and each app's frames are Vite dev servers, the jobs are made from the records as they stand. It reads files of this
// computer, so it binds the loopback only and names no other host.
import fs from "node:fs"
import http from "node:http"
import { createServer } from "vite"
import type { ViteDevServer } from "vite"
import { bookVite } from "./book.ts"
import { framesOf } from "./bundle.ts"
import type { Frames } from "./bundle.ts"
import { cacheOf, configOf } from "./build.ts"
import { brokenOf, contentOf, isPublicFile, publicNames } from "./content.ts"
import type { Content } from "./content.ts"
import { projectOf } from "./project.ts"
import { isAllowed, send } from "./serve.ts"

const DATA = /^\/data\/([^/]+)\/([^/]+)\.json$/u

/** The libraries are bundled before the first frame: one found later is a second copy of React, and nothing reloads a frame here. */
const depsOf = (app: string): { entries: string[]; include: string[] } => ({
    entries: [`${app}/src/**/*.{ts,tsx}`, "!**/*.{spec,test,stories}.{ts,tsx}"],
    include: ["react", "react-dom", "react-dom/client", "react/jsx-runtime", "react/jsx-dev-runtime"],
})

export async function live(gallery: string, port: number, say: (line: string) => void): Promise<http.Server> {
    const project = projectOf(gallery)
    const config = await configOf(project.gallery)
    const cache = cacheOf(project.gallery)
    const site = `${cache}/live`
    fs.rmSync(site, { recursive: true, force: true })
    fs.mkdirSync(site, { recursive: true })
    for (const [name, file] of publicNames(project)) fs.cpSync(file, `${site}/${name}`, { recursive: true, filter: isPublicFile })

    let content: Content = contentOf(project, config)
    for (const line of brokenOf(content)) say(line)
    const frames = new Map<string, { readonly built: Frames; readonly vite: ViteDevServer; css: Promise<string> | null }>()
    const server = http.createServer()
    const dev = { middlewareMode: true, host: "127.0.0.1", watch: { ignored: ["**/node_modules/**", "**/dist/**"] } }
    for (const app of content.apps.keys()) {
        const built = await framesOf(project, app, config, cache, site, () => content.apps.get(app) ?? { pages: new Set(), layouts: new Set() })
        const vite = await createServer({ ...built.vite, appType: "custom", server: { ...dev, hmr: false, fs: { allow: [project.root, cache] } }, optimizeDeps: depsOf(built.files.dir) })
        frames.set(app, { built, vite, css: null })
    }
    const book = bookVite(cache, config, () => content.things, false)
    const front = await createServer({ ...book, appType: "spa", server: { ...book.server, ...dev, hmr: { server } } })

    // the records, their data and the contract are read again when they change; code is Vite's own to follow
    let again: ReturnType<typeof setTimeout> | null = null
    const read = (): void => {
        try {
            content = contentOf(project, config)
        } catch (error) {
            say(error instanceof Error ? error.message : String(error))
            return
        }
        for (const one of [front, ...[...frames.values()].map((each) => each.vite)]) one.moduleGraph.invalidateAll()
        for (const each of frames.values()) each.css = null
        front.ws.send({ type: "full-reload" })
    }
    front.watcher.add([project.fe, `${project.root}/be/contracts`])
    front.watcher.on("all", (_event, file) => {
        if (/(?:^|[\\/])(?:node_modules|dist|\.next)(?:[\\/]|$)/u.test(file)) return
        if (!/shape\.(?:yaml|json)$|[\\/]gallery[\\/]shared[\\/]|\.graphql$|\.[jt]sx?$|\.css$/u.test(file)) return
        if (again !== null) clearTimeout(again)
        again = setTimeout(read, 300)
    })

    const answer = async (request: http.IncomingMessage, response: http.ServerResponse): Promise<void> => {
        const url = (request.url ?? "/").split("?")[0] ?? "/"
        const data = DATA.exec(url)
        const app = data === null ? null : content.apps.get(data[1] ?? "")
        if (data !== null && app) {
            const name = decodeURIComponent(data[2] ?? "")
            const body = name === "answers" ? app.defaults : app.jobs.get(name)
            response.writeHead(body === undefined ? 404 : 200, { "content-type": "application/json", "cache-control": "no-store" })
            response.end(JSON.stringify(body ?? { error: app.broken.get(name) ?? `no shape named "${name}"; the shapes of ${data[1] ?? ""} are: ${[...app.jobs.keys()].sort().join(", ")}` }))
            return
        }
        const inFrames = /^\/frames\/([^/]+)\/(.*)$/u.exec(url)
        const own = inFrames === null ? undefined : frames.get(inFrames[1] ?? "")
        if (inFrames !== null && own !== undefined) {
            // the dev server writes the base before a link that already has it
            if (inFrames[2]?.endsWith("app.css") === true) {
                own.css ??= own.built.css()
                response.writeHead(200, { "content-type": "text/css; charset=utf-8", "cache-control": "no-store" })
                response.end(await own.css)
            } else if (inFrames[2] === "shape.html") {
                const page = await own.vite.transformIndexHtml(request.url ?? url, fs.readFileSync(`${own.built.work}/shape.html`, "utf8"))
                response.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" })
                response.end(page)
            } else own.vite.middlewares(request, response)
            return
        }
        if (url !== "/" && send(site, request, response)) return
        front.middlewares(request, response)
    }
    server.on("request", (request: http.IncomingMessage, response: http.ServerResponse) => {
        if (!isAllowed(request.headers.host, [])) {
            response.writeHead(403)
            response.end("the live gallery answers this computer only")
            return
        }
        answer(request, response).catch((error: unknown) => {
            say(error instanceof Error ? error.message : String(error))
            response.writeHead(500)
            response.end("the gallery could not answer")
        })
    })
    await new Promise<void>((done, fail) => {
        server.once("error", fail)
        server.listen(port, "127.0.0.1", done)
    })
    return server
}
