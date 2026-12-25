// The packages of this checkout the CLI is installed on (contexts/harness/publish/order.yaml), one line each, a package after every one it needs: "<pack|build> packages/<dir>".
// Packed and laid over the copy from npm: the siblings the CLI requires and, transitively, those they require at run time, since npm may not serve the version yet.
// Built before them: every sibling one of those installs as a `file:../<name>` copy, because npm copies the folder as it is, its built dist included.
// Read by .github/actions/cli-install and by the CLI itself (cli/src/shared/packages/packages.ts), so CI and a developer's machine install it in one order. Run at the checkout's root.
import { existsSync, readdirSync, readFileSync } from "node:fs"

interface Manifest {
    name: string
    dependencies?: Record<string, string>
    peerDependencies?: Record<string, string>
    devDependencies?: Record<string, string>
}

const read = (file: string): Manifest => JSON.parse(readFileSync(file, "utf8")) as Manifest

const siblings = new Map<string, { readonly dir: string; readonly manifest: Manifest }>()
for (const name of readdirSync("packages")) {
    const dir = `packages/${name}`
    if (!existsSync(`${dir}/package.json`)) continue
    const manifest = read(`${dir}/package.json`)
    siblings.set(manifest.name, { dir, manifest })
}

const atRuntime = (manifest: Manifest): string[] => Object.keys({ ...manifest.dependencies, ...manifest.peerDependencies }).filter((name) => siblings.has(name))
const asCopies = (manifest: Manifest): string[] => Object.entries(manifest.devDependencies ?? {}).filter(([name, spec]) => siblings.has(name) && spec.startsWith("file:")).map(([name]) => name)

const packed = new Set<string>()
const pack = (name: string): void => {
    const sibling = siblings.get(name)
    if (sibling === undefined || packed.has(name)) return
    packed.add(name)
    atRuntime(sibling.manifest).forEach(pack)
}
atRuntime(read("cli/package.json")).forEach(pack)

const seen = new Set<string>()
const visit = (name: string): void => {
    const sibling = siblings.get(name)
    if (sibling === undefined || seen.has(name)) return
    seen.add(name)
    for (const needed of [...atRuntime(sibling.manifest), ...asCopies(sibling.manifest)]) visit(needed)
    console.log(`${packed.has(name) ? "pack" : "build"} ${sibling.dir}`)
}
packed.forEach((name) => { visit(name) })
