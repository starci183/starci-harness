import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { describe, test } from "node:test"
import { applyJsonPatch, resolveMockDirective } from "./arrange.ts"
import { parseShooterArgs } from "./cli.ts"
import {
    SHOOT_CONFIG_SCHEMA,
    discoverScreens,
    emptied,
    entryAt,
    entryIds,
    entryOf,
    expandFixtures,
    loadShootConfig,
    pathOf,
    stateOf,
} from "./entries.ts"
import { createGuestSession, isLiveSessionState, keepSession } from "./session.ts"

const makeTempRepo = (): string => mkdtempSync(join(tmpdir(), "starci-gallery-shooter-"))

const writeJson = (root: string, rel: string, data: unknown): void => {
    const file = join(root, ...rel.split("/"))
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, JSON.stringify(data, null, 2), "utf8")
}

const writeText = (root: string, rel: string, text: string): void => {
    const file = join(root, ...rel.split("/"))
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, text, "utf8")
}

describe("loadShootConfig", () => {
    test("returns null when gallery/shoot.json is absent", () => {
        const root = makeTempRepo()
        try {
            assert.equal(loadShootConfig(root), null)
        } finally {
            rmSync(root, { recursive: true, force: true })
        }
    })

    test("loads and normalizes gallery/shoot.json with all optional fields", () => {
        const root = makeTempRepo()
        try {
            writeJson(root, "gallery/shoot.json", {
                schema: SHOOT_CONFIG_SCHEMA,
                base: "https://app-dev.starci.org/",
                workspaceId: "ws-123",
                grantKey: "app.auth.grant",
                refreshCookie: "rt",
                keepOperations: ["MyWorkspaces", "Me"],
                playwrightVersion: "1.62.1",
                locale: "en-US",
                guest: true,
            })
            const cfg = loadShootConfig(root)
            assert.deepEqual(cfg, {
                schema: SHOOT_CONFIG_SCHEMA,
                base: "https://app-dev.starci.org",
                workspaceId: "ws-123",
                grantKey: "app.auth.grant",
                refreshCookie: "rt",
                keepOperations: ["MyWorkspaces", "Me"],
                playwrightVersion: "1.62.1",
                locale: "en-US",
                guest: true,
            })
        } finally {
            rmSync(root, { recursive: true, force: true })
        }
    })

    test("rejects wrong schema or missing base", () => {
        const root = makeTempRepo()
        try {
            writeJson(root, "gallery/shoot.json", { schema: "wrong", base: "http://localhost:3000" })
            assert.throws(() => loadShootConfig(root), /starci\/gallery-shoot-config/u)

            writeJson(root, "gallery/shoot.json", { schema: SHOOT_CONFIG_SCHEMA, base: "   " })
            assert.throws(() => loadShootConfig(root), /non-empty string "base"/u)
        } finally {
            rmSync(root, { recursive: true, force: true })
        }
    })
})

describe("fixtures and screen entries", () => {
    test("expands nested $fixture references recursively and detects cycles", () => {
        const root = makeTempRepo()
        try {
            writeJson(root, "gallery/fixtures/user.json", { id: "u1", name: "Ada" })
            writeJson(root, "gallery/fixtures/envelope.json", {
                data: {
                    owner: { $fixture: "user" },
                    items: [{ author: { $fixture: "user" }, count: 2 }],
                },
            })
            writeJson(root, "gallery/screens/agents/list.state.json", {
                waitFor: "[data-ready]",
                mock: { ListAgents: { $fixture: "envelope" } },
                at: {
                    "390": {
                        waitFor: "[data-mobile-ready]",
                        actions: [{ click: "button.more", optional: true }],
                    },
                },
            })

            const entry = entryOf(root, "agents/list")
            assert.deepEqual(entry.mock, {
                ListAgents: {
                    data: {
                        owner: { id: "u1", name: "Ada" },
                        items: [{ author: { id: "u1", name: "Ada" }, count: 2 }],
                    },
                },
            })
            assert.deepEqual(entryIds(root), ["agents/list"])

            const at1440 = entryAt(entry, 1440)
            assert.equal(at1440.waitFor, "[data-ready]")
            assert.equal(at1440.actions, undefined)

            const at390 = entryAt(entry, 390)
            assert.equal(at390.waitFor, "[data-mobile-ready]")
            assert.deepEqual(at390.actions, [{ click: "button.more", optional: true }])

            writeJson(root, "gallery/fixtures/a.json", { next: { $fixture: "b" } })
            writeJson(root, "gallery/fixtures/b.json", { next: { $fixture: "a" } })
            assert.throws(() => expandFixtures(root, { $fixture: "a" }), /cyclic \$fixture/u)
        } finally {
            rmSync(root, { recursive: true, force: true })
        }
    })
})

describe("screen discovery, pathOf, and stateOf", () => {
    test("discovers screens from screen.yaml and explain.md with route and app", () => {
        const root = makeTempRepo()
        try {
            writeText(root, "gallery/pages/agents/list/screen.yaml", 'schema: 2\ntitle: Agents\nroute: "/workspaces/[workspaceId]/agents"\napp: web\n')
            writeText(
                root,
                "gallery/pages/agents/detail-error/explain.md",
                "---\ntitle: Detail Error\nroute: /workspaces/:workspaceId/agents/:agentKey\napp: web\n---\nBody\n",
            )
            writeText(root, "gallery/pages/site/landing-loading/screen.yaml", "schema: 2\ntitle: Landing\nroute: /\napp: landing\n")

            const screens = discoverScreens(root)
            assert.deepEqual(
                screens.map((s) => ({ id: s.id, route: s.route, app: s.app })),
                [
                    { id: "agents/detail-error", route: "/workspaces/:workspaceId/agents/:agentKey", app: "web" },
                    { id: "agents/list", route: "/workspaces/[workspaceId]/agents", app: "web" },
                    { id: "site/landing-loading", route: "/", app: "landing" },
                ],
            )
        } finally {
            rmSync(root, { recursive: true, force: true })
        }
    })

    test("substitutes [param] and :param from workspaceId default and entry.params", () => {
        assert.equal(
            pathOf({ id: "agents/list", route: "/workspaces/[workspaceId]/agents" }, {}, "ws-1"),
            "/workspaces/ws-1/agents",
        )
        assert.equal(
            pathOf(
                { id: "agents/detail", route: "/workspaces/:workspaceId/agents/:agentKey" },
                { params: { agentKey: "bot-7" } },
                "ws-1",
            ),
            "/workspaces/ws-1/agents/bot-7",
        )
        assert.equal(
            pathOf(
                { id: "agents/detail", route: "/workspaces/[workspaceId]/agents/[agentKey]" },
                { params: { workspaceId: "ws-override", agentKey: "bot-9" } },
                "ws-1",
            ),
            "/workspaces/ws-override/agents/bot-9",
        )
        assert.throws(
            () => pathOf({ id: "agents/detail", route: "/workspaces/[workspaceId]/agents/[agentKey]" }, {}, "ws-1"),
            /unresolved parameter/u,
        )
        assert.throws(
            () => pathOf({ id: "agents/detail", route: "/workspaces/:workspaceId/agents/:agentKey" }, {}, "ws-1"),
            /unresolved parameter/u,
        )
    })

    test("derives state from entry.state, screen suffix, or loaded default", () => {
        assert.equal(stateOf({ screen: "list" }, {}), "loaded")
        assert.equal(stateOf({ screen: "list-error" }, {}), "error")
        assert.equal(stateOf({ screen: "list-loading" }, {}), "loading")
        assert.equal(stateOf({ screen: "list-error" }, { state: "empty" }), "empty")
    })
})

describe("emptied", () => {
    test("empties record arrays, zeros total/count fields, and preserves count-keyed arrays with zeroed counts", () => {
        const input = {
            data: {
                total: 42,
                unreadCount: 7,
                item_count: 3,
                tags: ["alpha", "beta"],
                records: [
                    { id: "1", name: "One" },
                    { id: "2", name: "Two" },
                ],
                facets: [
                    { status: "open", count: 12 },
                    { status: "closed", count: 5 },
                ],
                nested: {
                    count: 9,
                    title: "Keep me",
                },
            },
        }
        assert.deepEqual(emptied(input), {
            data: {
                total: 0,
                unreadCount: 0,
                item_count: 0,
                tags: ["alpha", "beta"],
                records: [],
                facets: [
                    { status: "open", count: 0 },
                    { status: "closed", count: 0 },
                ],
                nested: {
                    count: 0,
                    title: "Keep me",
                },
            },
        })
    })
})

describe("arrange helpers, session guest mode, and CLI arg parsing", () => {
    test("resolves $after, $vary, and $sequence mock directives and applies dotted/+ patches", () => {
        const answered = new Set<string>()
        const asked = new Map<string, number>()

        const afterMock = { $after: "SaveItem", then: { ok: true }, else: { ok: false } }
        assert.deepEqual(resolveMockDirective(afterMock, { operationName: "Load" }, answered, asked), { ok: false })
        answered.add("SaveItem")
        assert.deepEqual(resolveMockDirective(afterMock, { operationName: "Load" }, answered, asked), { ok: true })

        const varyMock = { $vary: "status", by: { open: { a: 1 }, closed: { a: 2 } }, else: { a: 0 } }
        assert.deepEqual(resolveMockDirective(varyMock, { variables: { status: "open" } }, answered, asked), { a: 1 })
        assert.deepEqual(resolveMockDirective(varyMock, { variables: { input: { status: "closed" } } }, answered, asked), { a: 2 })
        assert.deepEqual(resolveMockDirective(varyMock, { variables: { status: "other" } }, answered, asked), { a: 0 })

        const seqMock = { $sequence: [{ step: 1 }, { step: 2 }] }
        assert.deepEqual(resolveMockDirective(seqMock, { operationName: "Poll" }, answered, asked), { step: 1 })
        assert.deepEqual(resolveMockDirective(seqMock, { operationName: "Poll" }, answered, asked), { step: 2 })
        assert.deepEqual(resolveMockDirective(seqMock, { operationName: "Poll" }, answered, asked), { step: 2 })

        const payload = { data: { status: "idle", items: [{ id: 1 }] } }
        applyJsonPatch(payload, "data.status", "running")
        applyJsonPatch(payload, "data.items.+", { id: 2 })
        assert.deepEqual(payload, { data: { status: "running", items: [{ id: 1 }, { id: 2 }] } })
    })

    test("guest session bypasses cookie checks and keepSession is a no-op", () => {
        const guest = createGuestSession()
        assert.equal(guest.guest, true)
        assert.equal(guest.file, null)
        assert.equal(isLiveSessionState(guest.state, "refresh_token"), false)
        assert.doesNotThrow(() => {
            keepSession(guest, "refresh_token")
        })
    })

    test("parseShooterArgs handles positional filters and all flags", () => {
        const parsed = parseShooterArgs([
            "agents/list",
            "--screens",
            "site/landing,auth/login",
            "--member",
            "staff1",
            "--base",
            "http://localhost:3000",
            "--widths",
            "1440,390",
            "--scale",
            "2",
            "--local-web",
            "http://localhost:3560",
            "--json",
            "out.json",
        ])
        assert.deepEqual(parsed, {
            help: false,
            filters: ["agents/list", "site/landing", "auth/login"],
            member: "staff1",
            base: "http://localhost:3000",
            widths: [1440, 390],
            scale: 2,
            localWeb: "http://localhost:3560",
            jsonOut: "out.json",
        })
    })
})

describe("the places of a screen (contexts/media/screen-record/places.yaml)", () => {
    test("a schema 2 screen is placed and carries its exemptions; a screen.yaml of another number is outdated and nothing else of it is read", () => {
        const root = makeTempRepo()
        try {
            writeText(root, "gallery/pages/a/new/screen.yaml", 'schema: 2\nscreen: a/new\nroute: /new\nform: "Tạo mới là điền"\n')
            writeText(root, "gallery/pages/a/old/screen.yaml", "schema: 1\nscreen: a/old\nroute: /old\n")
            const [made, old] = discoverScreens(root)
            assert.equal(made?.placed, true)
            assert.equal(made.form, "Tạo mới là điền")
            assert.equal(old?.outdated, true)
            assert.equal(old.route, undefined)
            assert.equal(old.placed, undefined)
        } finally {
            rmSync(root, { recursive: true, force: true })
        }
    })
})
