// What the frames of an app are built from: the app's own copies, wherever the importing file lies.
import assert from "node:assert/strict"
import fs from "node:fs"
import { createRequire } from "node:module"
import os from "node:os"
import path from "node:path"
import { test } from "node:test"
import { build, createServer } from "vite"
import { framesOf, fromSource } from "./bundle.ts"
import { projectOf } from "./project.ts"

const fixture = (): string => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "starci-bundle-")))
    const grammar = (folder: string, look: string): Record<string, string> => ({
        [`${folder}/node_modules/@starci/grammar/package.json`]: JSON.stringify({ name: "@starci/grammar", version: look, type: "module", exports: { "./core": "./core.js" } }),
        [`${folder}/node_modules/@starci/grammar/core.js`]: `export const look = "the look ${look}"\n`,
    })
    const files: Record<string, string> = {
        "package.json": "{}",
        "fe/apps/web/package.json": "{}",
        "fe/apps/web/src/app/page.tsx": 'import { look } from "@starci/grammar/core"\nexport default () => look\n',
        "fe/apps/web/src/modules/i18n/messages/vi.json": "{}",
        "fe/gallery/providers.tsx": 'import { look } from "@starci/grammar/core"\nexport const Providers = (props) => [look, props.children]\n',
        ...grammar(".", "of-the-app"),
        ...grammar("fe/gallery", "of-the-gallery"),
    }
    for (const [file, text] of Object.entries(files)) {
        fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
        fs.writeFileSync(path.join(root, file), text)
    }
    const own = createRequire(import.meta.url)
    for (const name of ["react", "react-dom"]) fs.symlinkSync(path.dirname(own.resolve(`${name}/package.json`)), path.join(root, "node_modules", name), "junction")
    return root
}

test("the frames draw with the Grammar the app's code resolves, not with the copy the gallery's install brought", async () => {
    const root = fixture()
    const project = projectOf(path.join(root, "fe", "gallery"))
    const frames = await framesOf(project, "web", { title: "Demo", locale: "vi", apps: { web: { providers: "./providers.tsx" } } }, `${project.gallery}/node_modules/.cache`, `${root}/out`, () => ({ pages: new Set(["page.tsx"]), layouts: new Set() }))
    await build({ ...frames.vite, logLevel: "silent", build: { outDir: `${root}/out`, minify: false, rollupOptions: { input: `${frames.work}/shape.html` } } })
    const built = (fs.readdirSync(`${root}/out`, { recursive: true }) as string[]).filter((file) => file.endsWith(".js")).map((file) => fs.readFileSync(path.join(root, "out", file), "utf8")).join("\n")
    assert.equal(built.split("the look of-the-app").length - 1, 1, "one copy")
    assert.doesNotMatch(built, /of-the-gallery/u)

    const server = await createServer({ ...frames.vite, logLevel: "silent", appType: "custom", server: { middlewareMode: true, hmr: false, watch: null, fs: { allow: [root] } }, optimizeDeps: { noDiscovery: true, include: [] } })
    try {
        const served = (await server.transformRequest(`/@fs/${project.gallery}/providers.tsx`))?.code ?? ""
        assert.match(served, /node_modules\/@starci\/grammar\/core\.js/u)
        assert.doesNotMatch(served, /gallery\/node_modules/u, "and so does the server that follows the code")
    } finally {
        await server.close()
    }
    fs.rmSync(root, { recursive: true, force: true })
})

test("a stylesheet of a workspace package is read from its source, any other import stays", () => {
    const aliases = [{ find: /^@a\/brand\/brand\.css$/u, replacement: "C:/app/fe/packages/brand/src/brand.css" }]
    const css = '@import "tailwindcss";\n@import "@a/brand/brand.css" layer(base);\n@import "./own.css";'
    assert.equal(fromSource(css, "C:/app/fe/apps/web/src/app/globals.css", aliases), '@import "tailwindcss";\n@import "../../../../packages/brand/src/brand.css" layer(base);\n@import "./own.css";')
})
