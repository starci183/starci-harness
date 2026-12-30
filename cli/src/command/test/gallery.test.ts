// The arguments of `starci test gallery`, and the package it calls.
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { galleryActsOf, galleryDemands, testGalleryVerb } from "./gallery.js"

void test("dev takes a port and hosts, live only a port, build nothing", () => {
    assert.deepEqual(testGalleryVerb.path, ["test", "gallery"])
    assert.equal(galleryDemands({ act: "dev", port: "3000", "allow-host": ["Gallery.example.org"] }), undefined)
    assert.equal(galleryDemands({ act: "live", port: "3001", "allow-host": [] }), undefined)
    assert.equal(galleryDemands({ act: "build", "allow-host": [] }), undefined)
})

void test("live names no other host, and dev and live need a port", () => {
    assert.match(galleryDemands({ act: "live", port: "1", "allow-host": ["a.example"] }) ?? "", /not a flag of live/u)
    assert.match(galleryDemands({ act: "dev", "allow-host": [] }) ?? "", /needs --port/u)
    assert.match(galleryDemands({ act: "dev", port: "70000", "allow-host": [] }) ?? "", /needs --port/u)
    assert.match(galleryDemands({ act: "serve", "allow-host": [] }) ?? "", /dev, live, build/u)
})

void test("the acts are those of the app's own @starci/gallery; without it the command refuses", async () => {
    const root = mkdtempSync(join(tmpdir(), "starci-test-gallery-"))
    try {
        const gallery = join(root, "fe", "gallery")
        mkdirSync(gallery, { recursive: true })
        await assert.rejects(galleryActsOf(gallery), /no @starci\/gallery/u)
        const installed = join(root, "node_modules", "@starci", "gallery")
        mkdirSync(installed, { recursive: true })
        writeFileSync(join(installed, "package.json"), JSON.stringify({ name: "@starci/gallery", type: "module", exports: { "./acts": { default: "./acts.js" } } }))
        writeFileSync(join(installed, "acts.js"), "export const buildGallery = () => 'own'\n")
        assert.equal(await (await galleryActsOf(gallery)).buildGallery(gallery, () => undefined), "own")
    } finally {
        rmSync(root, { recursive: true, force: true })
    }
})
