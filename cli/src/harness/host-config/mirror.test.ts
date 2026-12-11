// A pull mirror (a bearer-only zot beside the shared registry): the host file admits it with bearer:, mirror: and cache: and refuses each broken
// shape; its config has Bearer auth only and the sync extension; its stack mounts the token certificate read-only; its credentials step never
// carries the robot's password; it is routed at its own domain and kept out of backups; and the shared registry beside it renders byte for byte
// as it did without it.
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { parse } from "yaml"
import { desiredRoutes } from "./edge.js"
import type { Images, ProviderContext } from "./model.js"
import type { Observed } from "./probe.js"
import { backupBinds } from "./providers/catalog.js"
import { mirrorConfig, mirrorStack, registryAddon, registryStack, zotConfig } from "./providers/docker.js"
import { HostConfigError, parseHostConfig } from "./schema.js"
import type { HostConfig } from "./schema.js"

const here = dirname(fileURLToPath(import.meta.url))
const fixturePath = join(here, "..", "..", "..", "src", "harness", "host-config", "fixtures", "box-1.yaml")
const fixtureText = readFileSync(fixturePath, "utf8")

const MIRROR = `  registry-pull:
    on: swarm
    image: zot
    domains: [pull.registry.example.org]
    data: /srv/registry-pull
    cache: 20Gi
    limits: { cpus: 1, memory: 1g }
    bearer:
      realm: https://license.example.vn/registry/token
      service: pull.registry.example.org
      issuer: license.example.vn
      cert: /srv/registry-token.crt
    mirror: { from: registry, upstream: registry.example.org, account: shop-pull, prefixes: ["shop/**"], poll: 5m }
`
const withMirror = (mirror = MIRROR): string => fixtureText.replace("  build:\n", `${mirror}  build:\n`)
const parsed = (text = withMirror()): HostConfig => parseHostConfig(text, "box-1.yaml")
const refusedWith = (text: string, code: string, at?: string): void => {
    assert.throws(
        () => parseHostConfig(text, "box-1.yaml"),
        (error: unknown) => error instanceof HostConfigError && error.problems.some((problem) => problem.code === code && (at === undefined || problem.at === at)),
        `refused with ${code}${at === undefined ? "" : ` at ${at}`}`,
    )
}

const digest = (n: string): string => `@sha256:${n.repeat(64).slice(0, 64)}`
const images: Images = {
    socat: `alpine/socat:1.8.0.1${digest("a")}`,
    zot: `ghcr.io/project-zot/zot-linux-amd64:v2.1.24${digest("b")}`,
    runner: `ghcr.io/actions/actions-runner:2.339.0${digest("c")}`,
    buildkit: `moby/buildkit:v0.34.2-rootless${digest("d")}`,
    htpasswd: `httpd:2.4.66-alpine${digest("e")}`,
    alloy: `grafana/alloy:v1.21.3${digest("f")}`,
    nodeExporter: `prom/node-exporter:v1.12.1${digest("1")}`,
    cadvisor: `gcr.io/cadvisor/cadvisor:v0.55.1${digest("2")}`,
}
const empty: Observed = {
    login: "ops",
    swarm: "active",
    dockerVersion: "29.0.0",
    stacks: [],
    services: [],
    secrets: [],
    configs: [],
    networks: [],
    stats: {},
    vms: [],
    bridges: {},
    firewall: { readable: true, rules: [], unitEnabled: "enabled" },
    daemons: [],
    k3s: [],
    paths: {},
    memory: { totalMib: 65536, availableMib: 60000 },
}
const context = (config: HostConfig): ProviderContext => ({ config, observed: empty, images })
const addonOf = (config: HostConfig, name: string) => {
    const found = config.addons.find((addon) => addon.name === name)
    assert.ok(found !== undefined, `the addon ${name} is declared`)
    return found
}

void test("a pull mirror parses as a registry addon with its bearer, mirror and cache", () => {
    const mirror = addonOf(parsed(), "registry-pull")
    assert.equal(mirror.kind, "registry")
    assert.equal(mirror.cache, "20Gi")
    assert.deepEqual(mirror.mirror, { from: "registry", upstream: "registry.example.org", account: "shop-pull", prefixes: ["shop/**"], poll: "5m" })
    assert.equal(mirror.bearer?.service, "pull.registry.example.org")
    // poll defaults to 5m
    assert.equal(addonOf(parsed(withMirror(MIRROR.replace(", poll: 5m", ""))), "registry-pull").mirror?.poll, "5m")
})

void test("the shared registry renders byte for byte the same with a pull mirror beside it", () => {
    const alone = parseHostConfig(fixtureText, "box-1.yaml")
    const beside = parsed()
    const before = addonOf(alone, "registry")
    const after = addonOf(beside, "registry")
    assert.equal(zotConfig(after), zotConfig(before))
    assert.deepEqual(registryStack(after, context(beside)), registryStack(before, context(alone)))
    assert.deepEqual(registryAddon.plan(after, context(beside)), registryAddon.plan(before, context(alone)))
    assert.doesNotMatch(zotConfig(after), /bearer|sync/)
})

void test("the mirror's zot has Bearer auth only and syncs its prefixes from the source over TLS", () => {
    const config = JSON.parse(mirrorConfig(addonOf(parsed(), "registry-pull"))) as {
        http: { auth: Record<string, unknown>; accessControl?: unknown }
        extensions: { sync: { enable: boolean; credentialsFile: string; registries: { urls: string[]; onDemand: boolean; pollInterval: string; tlsVerify: boolean; content: { prefix: string }[] }[] } }
        storage: { rootDirectory: string }
    }
    assert.deepEqual(config.http.auth, { bearer: { realm: "https://license.example.vn/registry/token", service: "pull.registry.example.org", cert: "/etc/zot/registry-token.crt", issuer: "license.example.vn" } })
    assert.equal(config.http.accessControl, undefined)
    assert.deepEqual(config.extensions.sync, {
        enable: true,
        credentialsFile: "/run/secrets/sync-credentials",
        registries: [{ urls: ["https://registry.example.org"], onDemand: true, pollInterval: "5m", tlsVerify: true, content: [{ prefix: "shop/**" }] }],
    })
    assert.equal(config.storage.rootDirectory, "/var/lib/registry")
})

void test("the mirror's stack mounts its own data and the token certificate read-only, and reads no htpasswd", () => {
    const config = parsed()
    const stack = mirrorStack(addonOf(config, "registry-pull"), context(config))
    const body = parse(stack.file) as { services: { zot: { volumes: unknown[]; secrets: unknown[]; deploy: { resources: { limits: { cpus: string; memory: string } }; labels: Record<string, string> } } }; secrets: Record<string, { external: boolean; name: string }> }
    assert.deepEqual(body.services.zot.volumes, [
        { type: "bind", source: "/srv/registry-pull", target: "/var/lib/registry" },
        { type: "bind", source: "/srv/registry-token.crt", target: "/etc/zot/registry-token.crt", read_only: true },
    ])
    assert.deepEqual(body.services.zot.secrets, [{ source: "sync_credentials", target: "sync-credentials" }])
    assert.deepEqual(body.secrets, { sync_credentials: { external: true, name: "${SYNC_SECRET}" } })
    assert.deepEqual(body.services.zot.deploy.resources.limits, { cpus: "1", memory: "1024M" })
    assert.equal(body.services.zot.deploy.labels["starci.host-config.render"], stack.render)
    assert.doesNotMatch(stack.file, /htpasswd/i)
})

void test("the mirror's credentials step reads the robot's password on the host and never carries it", () => {
    const config = parsed()
    const plan = registryAddon.plan(addonOf(config, "registry-pull"), context(config))
    assert.equal(plan.action, "create")
    assert.ok(plan.detail.some((line) => line.startsWith("bearer only: tokens of https://license.example.vn/registry/token")))
    const [credentials, deploy] = plan.steps
    assert.equal(credentials?.id, "addon.registry-pull.credentials")
    assert.equal(credentials.root, true)
    assert.match(credentials.script, /\[ -s '\/srv\/registry-token\.crt' \] \|\| /)
    assert.match(credentials.script, /pw=\$\(cat '\/srv\/registry\.accounts\/shop-pull'\)/)
    assert.match(credentials.script, /printf '\{"%s":\{"username":"%s","password":"%s"\}\}\\n' 'registry\.example\.org' 'shop-pull' "\$pw" > '\/srv\/registry-pull\.accounts\/sync-credentials\.json'/)
    // the 20Gi cache must fit the disk under the data folder
    assert.match(credentials.script, /-ge 20480 \]/)
    assert.equal(credentials.inputs, undefined)
    assert.equal(deploy?.id, "addon.registry-pull.deploy")
    assert.match(deploy.script, /export SYNC_SECRET=\$\(cat '\/srv\/registry-pull\.accounts\/secret-name'\)/)
    assert.match(deploy.script, /docker stack deploy -c - 'registry-pull'/)
})

void test("the mirror is routed at its own domain and its cache is kept out of the backups", () => {
    const config = parsed()
    const route = desiredRoutes(config).find((entry) => entry.owner === "registry-pull")
    assert.deepEqual(route?.domains, ["pull.registry.example.org"])
    assert.equal(route.target, "registry-pull_zot:5000")
    const binds = backupBinds(config)
    assert.ok(binds.includes("/srv/registry:/backup/registry/data:ro"))
    assert.ok(!binds.some((bind) => bind.startsWith("/srv/registry-pull")))
})

void test("a broken pull mirror is refused with its typed code", () => {
    refusedWith(withMirror(MIRROR.replace(/ {4}mirror: .*\n/, "")), "HOST_CONFIG_INVALID", "addons.registry-pull")
    refusedWith(withMirror(MIRROR.replace(/ {4}bearer:\n(?: {6}.*\n)+/, "")), "HOST_CONFIG_INVALID", "addons.registry-pull")
    refusedWith(withMirror(MIRROR.replace("    cache: 20Gi\n", "    cache: 20Gi\n    accounts: [x]\n")), "HOST_CONFIG_INVALID", "addons.registry-pull")
    refusedWith(withMirror(MIRROR.replace("    cache: 20Gi\n", "")), "HOST_CONFIG_INVALID", "addons.registry-pull")
    refusedWith(withMirror(MIRROR.replace("from: registry,", "from: nothing,")), "HOST_ADDON_REF_UNKNOWN", "addons.registry-pull.mirror.from")
    refusedWith(withMirror(MIRROR.replace("account: shop-pull", "account: other-pull")), "HOST_ADDON_REF_UNKNOWN", "addons.registry-pull.mirror.account")
    refusedWith(withMirror(MIRROR.replace("upstream: registry.example.org", "upstream: elsewhere.example.org")), "HOST_ADDON_REF_UNKNOWN", "addons.registry-pull.mirror.upstream")
    refusedWith(withMirror(MIRROR.replace("data: /srv/registry-pull", "data: /srv/registry/pull")), "HOST_CONFIG_INVALID", "addons.registry-pull.data")
    refusedWith(withMirror(MIRROR.replace("realm: https://", "realm: http://")), "HOST_CONFIG_INVALID")
    refusedWith(withMirror(MIRROR.replace('prefixes: ["shop/**"]', 'prefixes: ["shop/*"]')), "HOST_CONFIG_INVALID")
    // a registry of its own has no cache, and nothing pushes to a mirror
    refusedWith(fixtureText.replace("    data: /srv/registry\n", "    data: /srv/registry\n    cache: 5Gi\n"), "HOST_ADDON_KIND_MISMATCH", "addons.registry.cache")
    refusedWith(withMirror().replace("    pushTo: registry\n", "    pushTo: registry-pull\n"), "HOST_ADDON_REF_UNKNOWN", "addons.build.pushTo")
})
