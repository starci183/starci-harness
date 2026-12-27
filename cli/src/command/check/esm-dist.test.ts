import assert from "node:assert/strict"
import test from "node:test"
import { frontEndPackages, isBackEndEsmPackage, shippedOf } from "../../shared/release/built-packages.js"
import { importableIds } from "./esm-dist.js"

void test("a back-end ESM @starci package is loaded; front-end, tooling, private, CommonJS and the preset itself are not", () => {
    const front = new Set(["grammar"])
    const esm = { name: "@starci/bus", type: "module" }
    assert.equal(isBackEndEsmPackage("bus", esm, front), true)
    assert.equal(isBackEndEsmPackage("grammar", { ...esm, name: "@starci/grammar" }, front), false)
    assert.equal(isBackEndEsmPackage("eslint-canon-be", { ...esm, name: "@starci/eslint-canon-be" }, front), false)
    assert.equal(isBackEndEsmPackage("hfs", { ...esm, name: "@starci/hfs" }, front), false)
    assert.equal(isBackEndEsmPackage("bus", { ...esm, private: true }, front), false)
    assert.equal(isBackEndEsmPackage("bus", { name: "@starci/bus" }, front), false)
    assert.equal(isBackEndEsmPackage("jest-preset", { ...esm, name: "@starci/jest-preset" }, front), false)
    assert.equal(isBackEndEsmPackage("other", { ...esm, name: "left-pad" }, front), false)
})

void test("the importable ids are the subpaths whose runtime files are all .js: no wildcard, no package.json, no css", () => {
    const manifest = {
        name: "@starci/x",
        exports: {
            ".": { types: "./dist/index.d.ts", default: "./dist/index.js" },
            "./testing": { types: "./dist/testing.d.ts", default: "./dist/testing.js" },
            "./package.json": "./package.json",
            "./files/*": "./dist/files/*.js",
            "./style.css": "./dist/style.css",
            "./types": { types: "./types.d.ts" },
        },
    }
    assert.deepEqual(importableIds(manifest), ["@starci/x", "@starci/x/testing"])
    assert.deepEqual(importableIds({ name: "@starci/y", main: "./dist/index.js" }), ["@starci/y"])
    assert.deepEqual(importableIds({ name: "@starci/z" }), ["@starci/z"])
})

void test("the front-end packages are read from the pins", () => {
    const pins = "  '@starci/grammar': {version: 1.0.0, group: starci, side: fe, install: registry}\n  '@starci/bus': {version: 0.1.5, group: starci, side: be, install: registry}\n"
    assert.deepEqual([...frontEndPackages(pins)], ["grammar"])
})

void test("the check copies what a package ships and a module can load: no source, no prose; a files list with a pattern, or none, is the whole package", () => {
    const files = ["dist", "!dist/**/*.spec.*", "./migrations/", "LICENSE", "README.md", "CHANGELOG.md"]
    assert.deepEqual(shippedOf({ name: "@starci/x", main: "./dist/index.js", files }), ["package.json", "dist", "migrations"])
    assert.deepEqual(shippedOf({ name: "@starci/x", files: ["lib"] }), ["package.json", "lib", "index.js"], "npm ships the main file without being told")
    assert.equal(shippedOf({ name: "@starci/x", files: ["dist/*.js"] }), undefined)
    assert.equal(shippedOf({ name: "@starci/x" }), undefined)
})
