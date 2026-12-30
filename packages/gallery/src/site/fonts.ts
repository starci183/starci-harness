// The faces the app takes through `next/font/google`: fetched once from the same place Next takes them, kept in the gallery's cache, served from the built folder.
import fs from "node:fs"
import path from "node:path"

export interface Face {
    /** The name `next/font/google` exports: `Inter`, `JetBrains_Mono`. */
    readonly name: string
    readonly variable: string | null
    readonly subsets: readonly string[]
}

/** The `next/font/google` calls of the sources. */
export function facesOf(sources: readonly string[]): Face[] {
    const found = new Map<string, Face>()
    for (const source of sources) {
        const names = [...source.matchAll(/import\s*\{([^}]*)\}\s*from\s*["']next\/font\/google["']/gu)].flatMap((one) => (one[1] ?? "").split(",").map((name) => name.trim()).filter((name) => /^[A-Z]\w*$/u.test(name)))
        for (const name of names) {
            const call = new RegExp(`\\b${name}\\s*\\(\\s*\\{([^}]*)\\}`, "u").exec(source)?.[1] ?? ""
            const subsets = [...(/subsets\s*:\s*\[([^\]]*)\]/u.exec(call)?.[1] ?? "").matchAll(/["']([\w-]+)["']/gu)].map((one) => one[1] ?? "")
            found.set(name, { name, variable: /variable\s*:\s*["'](--[\w-]+)["']/u.exec(call)?.[1] ?? null, subsets: subsets.length === 0 ? ["latin"] : subsets })
        }
    }
    return [...found.values()]
}

const familyOf = (face: Face): string => face.name.replaceAll("_", " ")
const slug = (face: Face): string => face.name.toLowerCase().replaceAll("_", "-")

/** The classes a frame's body takes: the face itself, and the custom property the stylesheet reads it by. */
export const fontClasses = (faces: readonly Face[]): string => faces.map((face, index) => `${index === 0 ? `gallery-font-${slug(face)} ` : ""}gallery-var-${slug(face)}`).join(" ")

/** The source of `next/font/google` in a frame. */
export const fontStub = (faces: readonly Face[]): string =>
    faces.map((face) => `export const ${face.name} = () => ({ className: "gallery-font-${slug(face)}", variable: "gallery-var-${slug(face)}", style: { fontFamily: "'${familyOf(face)}'" } })\n`).join("")

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>

const CSS_API = "https://fonts.googleapis.com/css2"
// the stylesheet names woff2 files only to a browser that takes them
const BROWSER = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36"

/** Fetches one face into `<cache>/<face>/`: `faces.css` naming the files beside it, and those files. */
async function fetchFace(face: Face, folder: string, fetcher: Fetch): Promise<void> {
    const url = `${CSS_API}?family=${encodeURIComponent(familyOf(face))}:wght@100..900&display=block`
    const answer = await fetcher(url, { headers: { "user-agent": BROWSER } })
    const css = answer.ok ? await answer.text() : await (await fetcher(`${CSS_API}?family=${encodeURIComponent(familyOf(face))}&display=block`, { headers: { "user-agent": BROWSER } })).text()
    const blocks = [...css.matchAll(/\/\*\s*([\w-]+)\s*\*\/\s*(@font-face\s*\{[^}]*\})/gu)].filter((one) => face.subsets.includes(one[1] ?? ""))
    if (blocks.length === 0) throw new Error(`no face of ${familyOf(face)} could be fetched`)
    fs.mkdirSync(folder, { recursive: true })
    const kept: string[] = []
    for (const [index, block] of blocks.entries()) {
        let text = block[2] ?? ""
        const file = /url\((https:[^)]+\.woff2)\)/u.exec(text)?.[1]
        if (file !== undefined) {
            const name = `${slug(face)}-${String(index)}.woff2`
            fs.writeFileSync(path.join(folder, name), Buffer.from(await (await fetcher(file)).arrayBuffer()))
            text = text.replace(file, name)
        }
        kept.push(text)
    }
    fs.writeFileSync(path.join(folder, "faces.css"), `${kept.join("\n")}\n`)
}

/** The stylesheet of the faces, their files copied into `<out>/font/`. */
export async function fontsOf(faces: readonly Face[], cache: string, out: string, fetcher: Fetch = fetch): Promise<string> {
    const parts: string[] = []
    for (const face of faces) {
        const folder = path.join(cache, slug(face))
        if (!fs.existsSync(path.join(folder, "faces.css"))) await fetchFace(face, folder, fetcher)
        fs.mkdirSync(path.join(out, "font"), { recursive: true })
        for (const file of fs.readdirSync(folder)) if (file.endsWith(".woff2")) fs.copyFileSync(path.join(folder, file), path.join(out, "font", file))
        parts.push(fs.readFileSync(path.join(folder, "faces.css"), "utf8").replaceAll(/url\((?!\/|https:)([^)]+)\)/gu, "url(/font/$1)"))
        parts.push(`.gallery-font-${slug(face)}{font-family:'${familyOf(face)}',sans-serif}${face.variable === null ? "" : `.gallery-var-${slug(face)}{${face.variable}:'${familyOf(face)}'}`}`)
    }
    return parts.join("\n")
}
