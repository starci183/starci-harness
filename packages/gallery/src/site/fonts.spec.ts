// The faces of `next/font/google`: read from the sources, fetched once, served from the folder.
import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { test } from "node:test"
import { facesOf, fontClasses, fontsOf, fontStub } from "./fonts.ts"

const SOURCE = `import { Inter, JetBrains_Mono } from "next/font/google"
export const sans = Inter({ subsets: ["latin", "vietnamese"], variable: "--font-sans" })
export const mono = JetBrains_Mono({ weight: "400" })`

const CSS = `/* cyrillic */
@font-face { font-family: 'Inter'; src: url(https://fonts.gstatic.com/a.woff2) format('woff2'); }
/* latin */
@font-face { font-family: 'Inter'; src: url(https://fonts.gstatic.com/b.woff2) format('woff2'); }
`

test("the calls name each face, its subsets and its variable", () => {
    const faces = facesOf([SOURCE])
    assert.deepEqual(faces, [{ name: "Inter", variable: "--font-sans", subsets: ["latin", "vietnamese"] }, { name: "JetBrains_Mono", variable: null, subsets: ["latin"] }])
    assert.equal(fontClasses(faces), "gallery-font-inter gallery-var-inter gallery-var-jetbrains-mono")
    assert.match(fontStub(faces), /export const JetBrains_Mono = /u)
})

test("a face is fetched once, only the subsets asked for, and its files are served from the folder", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "starci-fonts-"))
    const asked: string[] = []
    const fetcher = (url: string): Promise<Response> => {
        asked.push(url)
        return Promise.resolve(new Response(url.includes("css2") ? CSS : "font"))
    }
    const faces = facesOf([SOURCE]).slice(0, 1)
    const css = await fontsOf(faces, path.join(root, "cache"), path.join(root, "out"), fetcher)
    await fontsOf(faces, path.join(root, "cache"), path.join(root, "out"), fetcher)
    assert.equal(asked.length, 2)
    assert.match(css, /url\(\/font\/inter-0\.woff2\)/u)
    assert.match(css, /\.gallery-var-inter\{--font-sans:'Inter'\}/u)
    assert.doesNotMatch(css, /gstatic/u)
    assert.deepEqual(fs.readdirSync(path.join(root, "out", "font")), ["inter-0.woff2"])
    fs.rmSync(root, { recursive: true, force: true })
})
