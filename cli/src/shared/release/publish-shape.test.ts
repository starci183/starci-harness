// A publishable package ships no local specifier in its installed requirements, and requires no sibling the installer cannot get.
import assert from "node:assert/strict"
import test from "node:test"
import { isLocalSpecifier, shapeFindings, trainGaps } from "./publish-shape.js"

const pkg = (name: string, requires: Record<string, string>, isPrivate = false) => ({ name, version: "1.0.0", private: isPrivate, requires })

void test("file, link and workspace specifiers are local; a version, a range and a tag are not", () => {
    for (const spec of ["file:../x", "link:../x", "workspace:*", " file:../x"]) assert.equal(isLocalSpecifier(spec), true, spec)
    for (const spec of ["~0.64.1", "^1.2.3", "1.0.0", "latest", ">=9"]) assert.equal(isLocalSpecifier(spec), false, spec)
})

void test("a publishable package with a file: peer or dependency is named, with the fix", () => {
    const findings = shapeFindings([pkg("@starci/offset-pop", { "@starci/common": "file:../common", "@starci/x": "~1.0.0" }), pkg("@starci/common", {}), pkg("@starci/x", {})])
    assert.equal(findings.length, 1)
    assert.match(findings[0] ?? "", /^@starci\/offset-pop@1\.0\.0 requires @starci\/common file:\.\.\/common: a file specifier/u)
    assert.match(findings[0] ?? "", /keep the link in devDependencies/u)
    assert.equal(shapeFindings([pkg("@starci/a", { b: "link:../b" })]).length, 1)
    assert.equal(shapeFindings([pkg("@starci/a", { b: "workspace:^" })]).length, 1)
})

void test("a private package is not judged, and a real range beside a devDependencies link is clean", () => {
    assert.deepEqual(shapeFindings([pkg("@starci/app", { "@starci/common": "file:../common" }, true), pkg("@starci/common", {})]), [])
    assert.deepEqual(shapeFindings([pkg("@starci/core", { "@starci/common": "~0.64.1" }), pkg("@starci/common", {})]), [])
})

void test("a requirement on a private sibling is named: it is never on npm", () => {
    const findings = shapeFindings([pkg("@starci/a", { "@starci/p": "1.0.0" }), pkg("@starci/p", {}, true)])
    assert.deepEqual(findings, ["@starci/a@1.0.0 requires @starci/p 1.0.0, which is private: it is never on npm"])
})

void test("a run that names the dependent and leaves its unpublished dependency out is named; the same train, or a dependency already on npm, is not", () => {
    const rows = [{ package: "@starci/core", action: "publish" }, { package: "@starci/common", action: "publish" }, { package: "@starci/old", action: "published" }]
    const packages = [pkg("@starci/core", { "@starci/common": "~0.64.0", "@starci/old": "~1.0.0" }), pkg("@starci/common", {}), pkg("@starci/old", {})]
    assert.deepEqual(trainGaps([rows[0] as { package: string; action: string }], rows, packages), ["@starci/core requires @starci/common, whose version is not on npm and is not in this run"])
    assert.deepEqual(trainGaps([rows[0] as { package: string; action: string }, rows[1] as { package: string; action: string }], rows, packages), [])
    assert.deepEqual(trainGaps([rows[1] as { package: string; action: string }], rows, packages), [])
})
