// proves: BE_INFRA_OWNER
// proves: HFS_PACKAGE_BYPASS
// proves: HFS_PACKAGE_REQUIRED
// proves: HFS_PACKAGE_UNUSED
// proves: HFS_PACKAGE_WIRING
import test, { type TestContext } from "node:test"
import assert from "node:assert/strict"
import { appRepo, FILES, runPass, write } from "../test/helpers/structure-fixture.mts"
import { checkSelectedStructure } from "../runtime/scripts/hfs/check/check-structure.mjs"
import { checkRepo } from "../runtime/scripts/hfs/check/check.mjs"


test("external commands use the process owner only at runtime and focused checks follow edits", async t => {
    const file = "be/src/modules/integrations/process/command.adapter.ts"
    const safe = "import type { ChildProcess } from 'node:child_process'"
    const { codes, owned, edit } = project(t, { [mail]: "", [file]: safe, "package.json": "{}" })
    assert.deepEqual(codes(), [])
    assert.deepEqual(codes([file]), [])
    for (const source of ["import { spawn } from 'node:child_process'", "require('child_process')", "void import('execa')", "export { execFile } from 'node:child_process'", "import 'cross-spawn'"]) {
        edit(file, source)
        assert.deepEqual(await owned(), [file], source)
    }
    edit(file, "import { run } from '@starci/execa'")
    assert.deepEqual(codes([file]), ["HFS_PACKAGE_REQUIRED:error"])
    edit("package.json", JSON.stringify({ dependencies: { "@starci/execa": "0.1.0" } }))
    assert.deepEqual(codes(), [])
    assert.deepEqual(codes([file]), [])
    assert.deepEqual(await owned(), [])
    edit(mail, "import { run } from '@starci/execa'")
    assert.deepEqual(await owned(), [mail], "the process package outside its owner")
})
const mail = "be/src/modules/integrations/mail/mail.module.ts"
const other = "be/src/other.ts"
const dependency = JSON.stringify({ dependencies: { "@starci/mail": "1" } })
const valid = "import { MailModule as Delivery } from '@starci/mail'; export const smtp = Delivery.register({})"
function project(t: TestContext, changes: Record<string, string>) {
    const files: Record<string, string> = { ...FILES, "package.json": dependency, [mail]: valid, ...changes }
    if (!files[mail]) delete files[mail]
    const repoRoot = appRepo(t, files)
    const tracked = Object.keys(files)
    const codes = (selected?: string[]) => (selected
        ? checkSelectedStructure(repoRoot, "hfs", selected, tracked, () => undefined)
        : checkRepo({ repoRoot, files: tracked })).findings
        .filter(item => /^HFS_(PACKAGE_|BACKING_)/u.test(item.code))
        .map(item => item.code + ":" + item.level).sort()
    /** The files of the whole check that hold a driver the back end reaches only through its owner. */
    const owned = async () => (await runPass(repoRoot)).result.findings.filter(item => item.code === "BE_INFRA_OWNER").map(item => item.path)
    return { codes, owned, edit: (name: string, text: string) => write(repoRoot, name, text) }
}

test("package use is conditional, local and rechecked after an import changes", async t => {
    const { codes, owned, edit } = project(t, {})
    assert.deepEqual(codes(), [])
    assert.deepEqual(codes([mail]), [])
    for (const text of ["export { send as x } from 'nodemailer/lib/smtp'", "void import('nodemailer')", "require('nodemailer')"]) {
        edit(mail, valid + "\n" + text)
        assert.deepEqual(await owned(), [mail], text)
    }
    edit(mail, "import type { MailModule } from '@starci/mail'")
    assert.ok(codes([mail]).includes("HFS_PACKAGE_WIRING:error"))
    edit(mail, valid)
    edit("package.json", "{}")
    assert.deepEqual(codes([mail]), ["HFS_PACKAGE_REQUIRED:error"])
    assert.deepEqual(codes(["package.json"]), codes())
})
test("an unrelated service or a test dependency does not activate jobs", t => {
    const { codes } = project(t, { [mail]: "", "be/src/test.spec.ts": "import 'bullmq'",
        "package.json": JSON.stringify({ devDependencies: { "@starci/jobs": "1" } }) })
    assert.deepEqual(codes(), ["HFS_PACKAGE_UNUSED:warning"])
    assert.deepEqual(codes(["package.json"]), codes())
})
test("an app with its own manifest lists what the shared modules it ships use", t => {
    const shared = "be/src/modules/integrations/process/command.adapter.ts"
    const pinned = JSON.stringify({ dependencies: { "@starci/execa": "0.1.0" } })
    const { codes, edit } = project(t, { [mail]: "", "package.json": pinned, "be/apps/tool/package.json": pinned,
        "be/apps/tool/src/main.ts": "import '@modules/integrations/process'", [shared]: "import { run } from '@starci/execa'" })
    assert.deepEqual(codes(), [])
    edit("be/apps/tool/package.json", dependency)
    assert.deepEqual(codes(), ["HFS_PACKAGE_UNUSED:warning"], "a package nothing of the side uses")
})
test("a declared job needs both a registered package and Redis, even in a package-only check", t => {
    const config = JSON.parse(FILES["hfs.json"]!)
    config.sides.be.patterns = ["queue"]
    const { codes } = project(t, { "hfs.json": JSON.stringify(config) })
    assert.deepEqual(codes(), ["HFS_BACKING_UNDECLARED:error", "HFS_PACKAGE_REQUIRED:error"])
    assert.deepEqual(codes(["hfs.json"]), codes())
})

test("a cache client alone never activates jobs", t => {
    const config = JSON.parse(FILES["hfs.json"]!)
    config.sides.be.backing = ["redis"]
    const { codes } = project(t, { "hfs.json": JSON.stringify(config), [mail]: "", "package.json": '{"dependencies":{"ioredis":"1"}}',
        "be/src/modules/integrations/cache/index.ts": "import 'ioredis'" })
    assert.deepEqual(codes(), [])
})

test("a real package factory alias wires storage, a local namesake cannot", t => {
    const storage = "be/src/modules/integrations/object-storage/object-storage.module.ts"
    const { codes, edit } = project(t, { [mail]: "", "package.json": '{"dependencies":{"@starci/object-storage":"1"}}',
        [storage]: "import {createObjectStorage as build} from '@starci/object-storage'; export const provider = build({})" })
    assert.deepEqual(codes([storage]), [])
    edit(storage, "const createObjectStorage = () => 1; export const provider = createObjectStorage()")
    assert.deepEqual(codes([storage]), ["HFS_PACKAGE_WIRING:error"])
})


test("SWR activates the product cache, installation alone cannot wire it", t => {
    const page = "fe/apps/web/src/app/[locale]/page.tsx"
    const config = "fe/apps/web/package.json"
    const { codes, edit } = project(t, { [page]: "import useSWR from 'swr'", [config]: '{"dependencies":{"swr":"1"}}' })
    assert.deepEqual(codes([page]), ["HFS_PACKAGE_REQUIRED:error"])
    edit(config, '{"dependencies":{"swr":"1","@starci/next-data":"1"}}')
    assert.deepEqual(codes([page]), ["HFS_PACKAGE_WIRING:error"])
    edit(page, "import useSWR from 'swr'; import { viewerCacheKey } from '@starci/next-data'")
    assert.deepEqual(codes([page]), [])
    assert.deepEqual(codes(), [])
})

test("the shared i18n workspace owns routing, translation consumers can load the Next plugin", t => {
    const page = "fe/apps/web/next.config.ts"
    const { codes, edit } = project(t, { [page]: "import plugin from 'next-intl/plugin'; import { useTranslations } from 'next-intl'",
        "fe/apps/web/package.json": '{"dependencies":{"next-intl":"1"}}' })
    assert.deepEqual(codes([page]), [])
    edit(page, "import { defineRouting as custom } from 'next-intl/routing'")
    assert.deepEqual(codes([page]), ["HFS_PACKAGE_BYPASS:error"])
})

test("the owner, a raw driver alias and workspace dependencies are checked independently", async t => {
    const web = "fe/apps/web/src/app/[locale]/page.tsx"
    const { codes, owned } = project(t, { [mail]: valid + "; import '@starci/execa'; import 'queue-driver'",
        "package.json": JSON.stringify({ dependencies: { "@starci/mail": "1", "@starci/execa": "1", "queue-driver": "npm:bullmq@5", "@starci/event-stream": "1" } }),
        [web]: "import '@starci/event-stream'", "fe/apps/web/package.json": "{}" })
    assert.deepEqual(await owned(), [mail])
    assert.deepEqual(codes([mail]), ["HFS_PACKAGE_BYPASS:error"])
    assert.deepEqual(codes([web]), ["HFS_PACKAGE_REQUIRED:error"])
})


test("a CLI shipped from a root workspace is held to the same command driver on both paths", t => {
    const file = "packages/utility/src/cli.ts"
    const manifest = "packages/utility/package.json"
    const files = { ...FILES, [file]: "import { spawn } from 'child_process'", [manifest]: "{}" }
    const repoRoot = appRepo(t, files)
    const tracked = Object.keys(files)
    const codes = (selected?: string[]) => (selected
        ? checkSelectedStructure(repoRoot, "hfs", selected, tracked, () => undefined)
        : checkRepo({ repoRoot, files: tracked })).findings.filter(item => item.code.startsWith("HFS_PACKAGE_")).map(item => item.code)
    assert.deepEqual(codes([file]), ["HFS_PACKAGE_BYPASS"])
    assert.deepEqual(codes(), codes([file]))
    assert.deepEqual(codes([other]), [])
    write(repoRoot, file, "import { run } from '@starci/execa'")
    assert.deepEqual(codes([manifest]), ["HFS_PACKAGE_REQUIRED"])
    write(repoRoot, manifest, JSON.stringify({ dependencies: { "@starci/execa": "0.1.0" } }))
    assert.deepEqual(codes([file]), [])
    assert.deepEqual(codes(), [])
})


test("a later check notices a workspace command driver introduced after a clean run", async t => {
    const name = "packages/utility/src/process.ts"
    const owner = "import { run } from '@starci/execa'"
    const root = appRepo(t, { ...FILES, [name]: owner, "packages/utility/package.json": JSON.stringify({ dependencies: { "@starci/execa": "0.1.0" } }) })
    const check = async () => (await runPass(root)).result.findings.filter(item => item.code === "HFS_PACKAGE_BYPASS").map(item => item.path)
    assert.deepEqual(await check(), [])
    assert.deepEqual(await check(), [])
    write(root, name, "import { spawn } from 'node:child_process'")
    assert.deepEqual(await check(), [name])
    write(root, name, owner)
    assert.deepEqual(await check(), [])
})
