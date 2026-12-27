// A package is published from its packed tarball with the manifest rewritten in memory: the version in git is never written.
// Built with the CLI, run by `npm test`.
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { gunzipSync, gzipSync } from "node:zlib"
import { captureGitSync } from "../git.js"
import type { WorkspacePackage } from "../workspace.js"
import { stampArchive } from "./pack-stamped.js"
import { withManifest } from "./tarball.js"

const header = (name: string, size: number, type = "0", prefix = ""): Buffer => {
    const block = Buffer.alloc(512)
    block.write(name, 0, "utf8")
    block.write("0000644\0", 100, "latin1")
    block.write(`${size.toString(8).padStart(11, "0")}\0`, 124, "latin1")
    block.write(type, 156, "latin1")
    block.write(prefix, 345, "utf8")
    block.fill(0x20, 148, 156)
    const sum = block.reduce((total, byte) => total + byte, 0)
    block.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148, "latin1")
    return block
}

const entry = (name: string, body: string | Buffer, type = "0", prefix = ""): Buffer => {
    const bytes = Buffer.from(body)
    return Buffer.concat([header(name, bytes.length, type, prefix), bytes, Buffer.alloc((512 - (bytes.length % 512)) % 512)])
}

const archive = (files: Record<string, string>): Buffer => gzipSync(Buffer.concat([...Object.entries(files).map(([name, body]) => entry(name, body)), Buffer.alloc(1024)]))

const filesOf = (gz: Buffer): Record<string, string> => {
    const tar = gunzipSync(gz)
    const found: Record<string, string> = {}
    let offset = 0
    while (offset + 512 <= tar.length && tar[offset] !== 0) {
        const name = tar.subarray(offset, offset + 100).toString("utf8").replace(/\0.*$/s, "")
        const size = Number.parseInt(tar.subarray(offset + 124, offset + 135).toString("latin1"), 8)
        found[name] = tar.subarray(offset + 512, offset + 512 + size).toString("utf8")
        offset += 512 + Math.ceil(size / 512) * 512
    }
    return found
}

void test("only the manifest changes; the other entries stay byte for byte", () => {
    const long = "x".repeat(1500)
    const manifest = '{"name":"@starci/x","version":"1.0.0"}'
    const packed = archive({ "package/README.md": "readme", "package/package.json": manifest, "package/dist/big.js": long })
    const files = filesOf(withManifest(packed, (text) => text.replace("1.0.0", "1.0.1")))
    assert.equal(files["package/package.json"], '{"name":"@starci/x","version":"1.0.1"}')
    assert.equal(files["package/README.md"], "readme")
    assert.equal(files["package/dist/big.js"], long)
    const grown = filesOf(withManifest(packed, (text) => `${text}${" ".repeat(900)}`))
    assert.equal(grown["package/package.json"]?.length, manifest.length + 900)
    assert.equal(grown["package/dist/big.js"], long)
})

void test("a tarball without a manifest is refused", () => {
    assert.throws(
        () => withManifest(archive({ "package/a.js": "1" }), (text) => text),
        (error: unknown) => error instanceof Error && "code" in error && error.code === "PUBLISH_LOCAL_TARBALL_UNREADABLE",
    )
})

const pax = (field: string): string => {
    const body = ` ${field}\n`
    let length = Buffer.byteLength(body) + 1
    while (length !== Buffer.byteLength(`${String(length)}${body}`)) length = Buffer.byteLength(`${String(length)}${body}`)
    return `${String(length)}${body}`
}

const bytesOf = (parts: Buffer[]): Buffer => gzipSync(Buffer.concat([...parts, Buffer.alloc(1024)]))
const digest = (body: string | Buffer): string => createHash("sha256").update(body).digest("hex")

void test("published files use the final bytes, long paths and nested manifests, independently of tar order", async () => {
    const root = mkdtempSync(join(tmpdir(), "stamp-files-"))
    const manifest = '{"name":"@starci/x","version":"1.0.0"}\n'
    writeFileSync(join(root, "package.json"), manifest)
    assert.equal(captureGitSync(["init", "-q", "-b", "main"], root).exitCode, 0)
    assert.equal(captureGitSync(["add", "package.json"], root).exitCode, 0)
    const pkg = { name: "@starci/x", relativeDir: ".", dir: root } as WorkspacePackage
    const binary = Buffer.from([0, 255, 10, 13, 254])
    const long = `dist/${"é".repeat(72)}.js`
    const gnu = `dist/${"a".repeat(123)}.js`
    const parts = [
        entry("package/package.json", manifest),
        entry("PaxHeader/test", pax(`path=package/${long}`) + pax("size=3"), "x"),
        entry("package/short", "old"),
        entry("././@LongLink", `package/${gnu}\0`, "L"),
        entry("package/alias", "long"),
        entry("logo.bin", binary, "0", "package/dist"),
        entry("package/sub/package.json", "{}\r\n"),
    ]
    const archivePath = join(root, "input.tgz")
    const changed = "new\r\n".repeat(150)
    const table = { "dist/logo.bin": digest(binary), [long]: digest(changed), [gnu]: digest("long"), "sub/package.json": digest("{}\r\n") }
    let previous: string | undefined
    for (const order of [parts, [...parts.slice(5), ...parts.slice(0, 5)]]) {
        writeFileSync(archivePath, bytesOf(order))
        const calls: string[] = []
        const result = await stampArchive({ root, pkg, archive: archivePath, scratch: root, name: "out.tgz",
            edit: (text) => { calls.push("package.json"); return text.replace("1.0.0", "1.0.1") },
            entries: (path) => { calls.push(path); return path === long ? changed : undefined },
        })
        const output = readFileSync(result)
        const files = filesOf(output)
        const sidecar = files["package/starci-files.json"]
        assert.ok(sidecar)
        assert.deepEqual(JSON.parse(sidecar), table)
        if (previous !== undefined) assert.equal(sidecar, previous)
        previous = sidecar
        assert.deepEqual(calls.toSorted((a, b) => a.localeCompare(b)), ["package.json", "sub/package.json", long, gnu].toSorted((a, b) => a.localeCompare(b)))
        const shipped = JSON.parse(files["package/package.json"] ?? "") as { starciFiles: string; version: string }
        assert.equal(shipped.starciFiles, digest(sidecar))
        assert.equal(shipped.version, "1.0.1")
        assert.equal(files["package/short"], changed)
        assert.ok(gunzipSync(output).includes(binary))
        assert.equal(readFileSync(join(root, "package.json"), "utf8"), manifest)
    }
})

void test("the archive refuses ambiguous names and malformed extended headers before editing", () => {
    const manifest = entry("package/package.json", "{}")
    for (const other of [
        manifest, entry("package/../escape", ""), entry("package/starci-files.json", "forged"),
        entry("package/STARCI-FILES.JSON", "{}"), entry("package/linked", "", "2"),
        entry("PaxHeader/bad", "200 path=package/a\n", "x"),
        Buffer.concat([entry("PaxHeader/bad", pax("path=package/starci-files.json"), "x"), entry("package/short", "{}")]),
    ]) {
        assert.throws(() => withManifest(bytesOf([manifest, other]), (text) => text), { code: "PUBLISH_LOCAL_TARBALL_UNREADABLE" })
    }
})
