// From a tree to the things of the book and the jobs of the frames; and what a public folder must not hold.
import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { test } from "node:test"
import { bookData } from "./book.ts"
import { leaksOf } from "./build.ts"
import { brokenOf, contentOf, isPublicFile, publicNames } from "./content.ts"
import type { LoadedShapes } from "../shape.ts"
import { appFiles, definesOf, projectOf, workspaceAliases } from "./project.ts"

const tree = (files: Record<string, string>): string => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "starci-content-"))
    for (const [file, text] of Object.entries(files)) {
        fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
        fs.writeFileSync(path.join(root, file), text)
    }
    return root
}

test("each shape gets a job with its finished answers, and one that cannot be drawn is told", () => {
    const root = tree({
        "package.json": JSON.stringify({ workspaces: ["packages/*"] }),
        "packages/sdk/package.json": JSON.stringify({ name: "@a/sdk", exports: { "./seal": { default: "./dist/seal.js" } } }),
        "packages/sdk/src/seal.ts": "export const x = 1",
        "be/contracts/api/schema.graphql": "type Query { order: Order! } type Order { code: String!, note: String }",
        "fe/apps/web/src/app/[locale]/(pages)/orders/[code]/page.tsx": "export default () => null",
        "fe/apps/web/src/q.ts": "export const Q = gql`query Order { order { code note } }`",
        "fe/apps/web/src/components/blocks/Order/shape.yaml": "title: Đơn\nat: /orders/[code]\nshapes: { waiting: {}, gone: { at: /nowhere } }\n",
        "fe/apps/web/src/components/blocks/Order/shape.json": JSON.stringify({ shared: { params: { code: "D1" } }, waiting: { mock: { Order: { $shared: "order" } } } }),
        "fe/gallery/shared/order.json": JSON.stringify({ data: { order: {} } }),
        "fe/gallery/shared/answers.json": JSON.stringify({ Order: { data: { order: { code: "D9" } } } }),
    })
    const content = contentOf(projectOf(path.join(root, "fe", "gallery")), { title: "Demo", locale: "vi" })
    const web = content.apps.get("web")
    const job = web?.jobs.get("Order__waiting")
    assert.deepEqual([job?.route.pathname, job?.page, (job?.mock.Order as { data: { order: unknown } }).data.order], ["/orders/D1", "(pages)/orders/[code]/page.tsx", { __typename: "Order", code: "D9", note: null }])
    assert.deepEqual(brokenOf(content), ["apps/web/src/components/blocks/Order#gone: no page of the app answers /nowhere"])
    assert.equal(web?.broken.get("Order__gone"), "no page of the app answers /nowhere", "the frame can say why it has nothing to draw")
    const data = bookData({ title: "Demo", locale: "vi" }, content.things, true)
    assert.match(data, /"app":"Demo"/u)
    assert.doesNotMatch(data, /\$shared|__typename|D9/u, "the book carries no sample and no answer")
    assert.equal(workspaceAliases(root)[0]?.find.test("@a/sdk/seal"), true)
    fs.rmSync(root, { recursive: true, force: true })
})

const reviewed = (): string =>
    tree({
        "package.json": "{}",
        "fe/apps/web/src/app/[locale]/(pages)/orders/page.tsx": "export default () => null",
        "fe/apps/web/src/components/blocks/Order/shape.yaml": [
            "title: Đơn",
            "at: /orders",
            "parts: { head: { title: Đầu, place: top, why: the-why-of-the-part } }",
            "shapes: { waiting: { has: [head] } }",
            "considered: [{ option: the-option, chosen: true, why: the-why-of-the-option }]",
            "review: { by: the-reviewer, seen: [waiting], findings: [{ shape: waiting, says: the-finding, verdict: open }], ask: the-question }",
            "",
        ].join("\n"),
        "fe/apps/web/src/components/blocks/Order/shape.json": "{}",
    })

const builtData = (isBuilt: boolean, publicReviews?: boolean): { readonly text: string; readonly showsReviews: boolean; readonly shapes: readonly LoadedShapes[] } => {
    const root = reviewed()
    const config = { title: "Demo", locale: "vi", ...(publicReviews === undefined ? {} : { publicReviews }) }
    const text = bookData(config, contentOf(projectOf(path.join(root, "fe", "gallery")), config).things, isBuilt)
    fs.rmSync(root, { recursive: true, force: true })
    return { text, ...(JSON.parse(text.slice("export default ".length)) as { showsReviews: boolean; shapes: LoadedShapes[] }) }
}

const NOTES = /the-reviewer|the-finding|the-question|the-why|the-option/u
const PLACES = /components\/blocks|\/orders/u

test("a build writes no review, no reason, no source path and no route", () => {
    const data = builtData(true)
    assert.equal(data.showsReviews, false)
    assert.deepEqual(data.shapes.map((thing) => [thing.review, thing.status, thing.states, thing.considered, thing.layout.map((part) => part.why)]), [[null, "none", {}, [], [null]]])
    assert.doesNotMatch(data.text, NOTES)
    assert.doesNotMatch(data.text, PLACES)
    assert.equal(builtData(true, false).text, data.text)
})

test("publicReviews keeps the reviews in a build, still without source path or route; live always shows them", () => {
    const data = builtData(true, true)
    assert.equal(data.showsReviews, true)
    assert.deepEqual(data.shapes.map((thing) => [thing.review?.by, thing.status, thing.considered.length, thing.layout[0]?.why]), [["the-reviewer", "owner", 1, "the-why-of-the-part"]])
    assert.doesNotMatch(data.text, PLACES)
    const live = builtData(false)
    assert.equal(live.showsReviews, true)
    assert.match(live.text, /the-finding/u)
})

test("every public value answers nothing unless the config sets it", () => {
    const defines = definesOf(["process.env.NEXT_PUBLIC_API_URL; process.env.NEXT_PUBLIC_EDITION"], { title: "t", locale: "vi", env: { NEXT_PUBLIC_EDITION: "self" } })
    assert.deepEqual([defines["process.env.NEXT_PUBLIC_API_URL"], defines["process.env.NEXT_PUBLIC_EDITION"], defines["process.env"]], ['"http://api.invalid"', '"self"', "{}"])
})

test("a schema, a token or a path of this computer in the folder is found", () => {
    const out = tree({ "a.js": "const a = 1", "b.js": "type Query {\n order: Int }", "c.json": `"C:/work/app/x"` })
    assert.deepEqual(leaksOf(out, "C:/work/app").sort(), ["a path of this computer: c.json", "a schema: b.js"])
    fs.rmSync(out, { recursive: true, force: true })
})

test("a dot file or a link of an app's public folder never reaches the built folder", () => {
    const root = tree({ "package.json": "{}", "fe/apps/web/src/app/page.tsx": "", "fe/apps/web/public/logo.svg": "", "fe/apps/web/public/.env": "A=1", "fe/apps/web/public/.well-known/x": "", "fe/apps/web/public/brand/.hidden": "" })
    assert.deepEqual([...publicNames(projectOf(path.join(root, "fe", "gallery"))).keys()].sort(), ["brand", "logo.svg"])
    assert.deepEqual(["brand", "brand/.hidden"].map((file) => isPublicFile(path.join(root, "fe/apps/web/public", file))), [true, false])
    fs.rmSync(root, { recursive: true, force: true })
})

test("the media of the repository and the sheets of the root layout reach the frames, the prompts do not", () => {
    const root = tree({
        "package.json": "{}",
        "statics/vendors/a.png": "x",
        "statics/vendors/a.prompt.yaml": "x: 1",
        "fe/apps/web/src/app/globals.css": "",
        "fe/apps/web/src/app/site.fragment.css": ".a{}",
        "fe/apps/web/src/app/[locale]/layout.tsx": 'import "../globals.css"\nimport "../site.fragment.css"\nexport default () => null',
        "fe/apps/web/src/modules/i18n/messages/vi.json": "{}",
        "fe/gallery/gallery.config.ts": "",
    })
    const project = projectOf(path.join(root, "fe", "gallery"))
    assert.deepEqual([...publicNames(project).keys()], ["statics"])
    assert.deepEqual(["a.png", "a.prompt.yaml"].map((file) => isPublicFile(path.join(root, "statics/vendors", file))), [true, false])
    const config = { title: "Demo", locale: "vi" }
    assert.deepEqual(appFiles(project, "web", config).sheets.map((file) => path.basename(file)), ["site.fragment.css"])
    assert.equal(definesOf(["process.env.NEXT_PUBLIC_STATICS_URL"], config)["process.env.NEXT_PUBLIC_STATICS_URL"], '"/statics"')
    fs.rmSync(root, { recursive: true, force: true })
})

test("the frames of an app hold its error files, and a name two apps use stays short in each", () => {
    const record = "title: x\nat: /no-such\nshapes: { root: {} }\n"
    const root = tree({
        "package.json": "{}",
        "fe/apps/web/src/app/[locale]/page.tsx": "",
        "fe/apps/web/src/app/[locale]/error.tsx": "",
        "fe/apps/web/src/app/not-found.tsx": "",
        "fe/apps/web/src/app/global-error.tsx": "",
        "fe/apps/site/src/app/page.tsx": "",
        "fe/apps/web/src/features/pages/NotFoundPage/shape.yaml": record,
        "fe/apps/site/src/features/pages/NotFoundPage/shape.yaml": record,
        "fe/apps/web/src/features/layouts/Shell/shape.yaml": record,
    })
    const content = contentOf(projectOf(path.join(root, "fe", "gallery")), { title: "Demo", locale: "vi" })
    const web = content.apps.get("web")
    const job = web?.jobs.get("NotFoundPage__root")
    assert.deepEqual([job?.page, job?.missing?.page, job?.missing?.isBare, job?.outer], [null, "../not-found.tsx", true, ["../global-error.tsx"]])
    assert.deepEqual([...(web?.pages ?? [])].sort(), ["../global-error.tsx", "../not-found.tsx"])
    assert.equal(web?.broken.get("Shell__root"), "no page of the app answers /no-such", "a layout needs a page under it")
    assert.equal(content.apps.get("site")?.broken.get("NotFoundPage__root"), "no page of the app answers /no-such")
    fs.rmSync(root, { recursive: true, force: true })
})
