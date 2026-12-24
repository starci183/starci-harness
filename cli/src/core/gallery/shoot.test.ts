import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"
import { buildShootArgv, galleryShootVerb, resolveShooterCli } from "./shoot.js"

const write = (root: string, rel: string, text: string): void => {
    const file = join(root, ...rel.split("/"))
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, text, "utf8")
}

void test("gallery shoot verb declares optional command and shooter forwarding flags", () => {
    assert.deepEqual(galleryShootVerb.path, ["gallery", "shoot"])
    assert.equal("required" in galleryShootVerb.flags.command, false)
    for (const flag of ["screens", "shapes", "skeletons", "member", "widths", "local-web", "out", "port", "ready-url"]) {
        assert.ok(flag in galleryShootVerb.flags, flag)
    }
})

void test("buildShootArgv preserves explicit -- <command...> with {port} and {url} replacement", () => {
    const root = mkdtempSync(join(tmpdir(), "starci-shoot-cmd-"))
    try {
        const argv = buildShootArgv(root, {
            command: ["node", "scripts/integration/gallery-capture.mjs", "--url", "{url}", "--port", "{port}"],
            port: 3560,
        })
        assert.deepEqual(argv, ["node", "scripts/integration/gallery-capture.mjs", "--url", "http://localhost:3560", "--port", "3560"])
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})

void test("buildShootArgv resolves @starci/gallery/shooter-cli from gallery/node_modules or root node_modules when gallery/shoot.json exists", () => {
    const root = mkdtempSync(join(tmpdir(), "starci-shoot-auto-"))
    try {
        assert.throws(() => buildShootArgv(root, { command: [] }), /no capture command passed|gallery\/shoot\.json/u)

        write(root, "gallery/shoot.json", JSON.stringify({ schema: "starci/gallery-shoot-config", base: "http://localhost:3000" }))
        assert.equal(resolveShooterCli(root), null)
        assert.throws(() => buildShootArgv(root, { command: [] }), /@starci\/gallery\/shooter-cli was not found/u)

        const rootCli = join(root, "node_modules", "@starci", "gallery", "dist", "shooter", "cli.js")
        write(root, "node_modules/@starci/gallery/dist/shooter/cli.js", "// cli\n")
        assert.equal(resolveShooterCli(root), rootCli)

        const galleryCli = join(root, "gallery", "node_modules", "@starci", "gallery", "dist", "shooter", "cli.js")
        write(root, "gallery/node_modules/@starci/gallery/dist/shooter/cli.js", "// cli\n")
        assert.equal(resolveShooterCli(root), galleryCli)

        const argv = buildShootArgv(root, {
            command: [],
            screens: "agents/list,site/landing",
            member: "owner",
            widths: "1440,390",
            localWeb: "http://localhost:3560",
            out: "shots.json",
        })
        assert.deepEqual(argv, [
            process.execPath,
            galleryCli,
            "--screens",
            "agents/list,site/landing",
            "--member",
            "owner",
            "--widths",
            "1440,390",
            "--local-web",
            "http://localhost:3560",
            "--json",
            "shots.json",
        ])
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})

void test("buildShootArgv shoots the shapes of a gallery: every one, or those the filters name, and their skeletons on request", () => {
    const root = mkdtempSync(join(tmpdir(), "starci-shoot-shapes-"))
    try {
        write(root, "gallery/shoot.json", JSON.stringify({ schema: "starci/gallery-shoot-config", base: "http://localhost:3000" }))
        write(root, "gallery/node_modules/@starci/gallery/dist/shooter/cli.js", "// cli\n")
        const shapesOf = (options: { shapes?: string; skeletons?: boolean }): readonly string[] => buildShootArgv(root, { command: [], ...options }).slice(2)
        assert.deepEqual(shapesOf({ shapes: "all" }), ["--shapes"])
        assert.deepEqual(shapesOf({ shapes: "blocks, pages/Orders/empty" }), ["--shapes", "blocks", "pages/Orders/empty"])
        assert.deepEqual(shapesOf({ shapes: "blocks/OrderCard", skeletons: true }), ["--shapes", "--skeletons", "blocks/OrderCard"])
        assert.throws(() => shapesOf({ shapes: "--json" }), /--shapes takes all or/u)
        assert.throws(() => shapesOf({ shapes: " , " }), /--shapes takes all or/u)
        assert.throws(() => shapesOf({ skeletons: true }), /--skeletons goes with --shapes/u)
        assert.throws(() => buildShootArgv(root, { command: [], shapes: "all", screens: "site" }), /one of --shapes and --screens/u)
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})
