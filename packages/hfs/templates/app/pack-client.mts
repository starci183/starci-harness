// Build the private client download in the server image. Nothing goes to a registry.
import { runSync } from "@starci/execa"
import { createHash } from "node:crypto"
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const {
    client: CLIENT,
    name: NAME,
    bin: BIN,
} = {
    client: "{{client}}",
    name: "{{package}}",
    bin: "{{bin}}",
}
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const APP = resolve(ROOT, "be/apps", CLIENT)
const OUT = resolve(ROOT, "be", CLIENT + "-download")
const ENTRY = "dist/apps/" + CLIENT + "/src/main.js"
const ALLOWED = ["README.md", ENTRY, "package.json"]

interface Packed {
    name: string
    version: string
    integrity: string
    filename: string
    files: Array<{ path: string }>
}

const manifest = JSON.parse(readFileSync(resolve(APP, "package.json"), "utf8")) as {
    name: string
    version: string
    private: boolean
    bin: Record<string, string>
}
if (manifest.private !== true || manifest.name !== NAME || manifest.bin[BIN] !== ENTRY)
    throw new Error("Expected the declared private CLI and entry point")
if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u.test(manifest.version)) throw new Error("Expected a versioned CLI")

rmSync(OUT, { recursive: true, force: true })
mkdirSync(OUT, { recursive: true })
const run = runSync("npm", ["pack", "--json", "--pack-destination", "../../" + CLIENT + "-download"], { cwd: APP })
if (run.failed) throw new Error(["npm pack failed", run.shortMessage, run.stdout, run.stderr].filter(Boolean).join("\n"))
const start = run.stdout.search(/^\[\r?$/mu)
if (start < 0) throw new Error("npm pack returned no file list")
const results = JSON.parse(run.stdout.slice(start)) as Array<Packed>
const packed = results[0]
if (results.length !== 1 || !packed || packed.name !== manifest.name || packed.version !== manifest.version)
    throw new Error("Unexpected CLI package or version")
if (packed.files.length !== ALLOWED.length || !ALLOWED.every((path) => packed.files.some((file) => file.path === path)))
    throw new Error("Expected exactly the manifest, README and CLI entry")
if (!/^[a-zA-Z0-9._-]+\.tgz$/u.test(packed.filename)) throw new Error("Unexpected CLI archive path")
const source = resolve(OUT, packed.filename)
const archive = readFileSync(source)
if (packed.integrity !== "sha512-" + createHash("sha512").update(archive).digest("base64"))
    throw new Error("CLI archive differs from npm pack")

const main = resolve(APP, ENTRY)
if (readFileSync(main, "utf8").includes("sourceMappingURL")) throw new Error("CLI bundle points to a source map")
const version = runSync(process.execPath, [main, "--version"], { cwd: APP })
if (version.exitCode !== 0 || version.stdout.trim() !== packed.version || version.stderr.includes(packed.version))
    throw new Error("CLI version differs from package")
const help = runSync(process.execPath, [main, "--help"], { cwd: APP })
if (help.exitCode !== 0 || !help.stdout.includes("Usage:") || help.stderr.includes("(outputHelp)"))
    throw new Error("CLI help unavailable")

const file = resolve(OUT, BIN + ".tgz")
const checksum = createHash("sha256").update(archive).digest("hex") + "  " + BIN + "-" + packed.version + ".tgz\n"
renameSync(source, file)
writeFileSync(file + ".sha256", checksum)
writeFileSync(resolve(OUT, BIN + ".version"), packed.version + "\n")
if (
    createHash("sha256").update(readFileSync(file)).digest("hex") !== checksum.slice(0, 64) ||
    readFileSync(file + ".sha256", "utf8") !== checksum
)
    throw new Error("CLI download checksum mismatch")
if (readFileSync(resolve(OUT, BIN + ".version"), "utf8").trim() !== packed.version)
    throw new Error("CLI download version mismatch")
console.log("Packed", BIN, packed.version)
