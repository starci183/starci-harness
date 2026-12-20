import { createHash } from "node:crypto"
import { stringify } from "yaml"
import { captureTool } from "../../shared/exec.js"
import { withHeavySlot } from "../resources/heavy.js"
import { Refusal } from "../../shared/errors.js"
import { entryLimits, servicesOf } from "./catalog.js"
import type { Catalog, CatalogEntry } from "./catalog.js"
import { containersStep, helmChart, secretPath, sealsOf, stackStep } from "./providers/catalog.js"
import type { Addon, HostConfig } from "./schema.js"

/**
 * `starci host catalog list|test`: the catalog as a table, and the install test of its entries in a throwaway sandbox on this machine's
 * docker (never a real host): swarm and docker entries in a privileged docker:dind (a one-node swarm with the edge and monitoring networks),
 * k3s entries in a privileged rancher/k3s server, both from their pins. Each entry is deployed with what it requires, its generated secrets
 * made in the sandbox and its owner seals filled with a test value, then judged running (every service or container up, every workload of
 * its namespace ready) and the sandbox removed. Run on request only (R12): locally or by the workflow_dispatch job host-catalog.yml.
 */

/** One line of the catalog table. */
export interface CatalogRow {
    readonly category: string
    readonly id: string
    readonly title: string
    readonly platforms: readonly string[]
    readonly install: string
    readonly version: string
    readonly cpus: number
    readonly memoryMib: number
    readonly ui: string
    readonly idle: string
}

const versionOf = (entryValue: CatalogEntry, pins: Readonly<Record<string, string>>): string => {
    const install = entryValue.install
    if (install.by === "helm") return `chart ${install.chart} ${install.version}`
    if (install.by === "manifest") return install.version
    if (install.by === "owner-verb") return install.image === undefined ? install.verb : `${(pins[install.image.pin] ?? install.image.pin).split("@")[0] ?? ""} (via ${install.verb})`
    const images = Object.values(servicesOf(entryValue)).map((entryService) => (pins[entryService.image.pin] ?? entryService.image.pin).split("@")[0] ?? "")
    return images.length === 0 ? install.by : [...new Set(images)].join(", ")
}

/** The catalog as rows, in category order. */
export const catalogRows = (catalog: Catalog, pins: Readonly<Record<string, string>>): CatalogRow[] =>
    Object.values(catalog.entries).map((entryValue) => {
        const limits = entryLimits(entryValue)
        return {
            category: entryValue.category,
            id: entryValue.id,
            title: entryValue.title,
            platforms: entryValue.platforms,
            install: entryValue.install.by,
            version: versionOf(entryValue, pins),
            cpus: limits.cpus,
            memoryMib: limits.memoryMib,
            ui: entryValue.ui === undefined ? "" : `${entryValue.id}.${catalog.categories[entryValue.category].zone}.<zone> (${entryValue.ui.auth})`,
            idle: entryValue.idle,
        }
    })

export const describeCatalog = (rows: readonly CatalogRow[]): string => {
    const lines: string[] = []
    let category = ""
    for (const row of rows) {
        if (row.category !== category) {
            category = row.category
            lines.push(`${category}:`)
        }
        lines.push(`  ${row.id.padEnd(18)} ${row.platforms.join("|").padEnd(11)} ${row.install.padEnd(10)} ${`${String(row.cpus)} CPU ${String(row.memoryMib)} MiB`.padEnd(18)} ${row.version}${row.ui === "" ? "" : `  ui ${row.ui}`}`)
    }
    return lines.join("\n")
}

/** Which entries an install test can deploy: the ones the catalog installs itself (stack, containers, helm, manifest). */
export const testable = (entryValue: CatalogEntry): boolean => ["stack", "containers", "helm", "manifest"].includes(entryValue.install.by)

/** The entries a test of `ids` deploys, requirements first. */
export const testOrder = (catalog: Catalog, ids: readonly string[]): CatalogEntry[] => {
    const out: CatalogEntry[] = []
    const visit = (id: string): void => {
        const entryValue = catalog.entries[id]
        if (entryValue === undefined) throw new Refusal("HOST_CATALOG_UNKNOWN", `${id} is no entry of the catalog`)
        if (out.includes(entryValue)) return
        for (const required of entryValue.requires ?? []) visit(required)
        out.push(entryValue)
    }
    for (const id of ids) visit(id)
    return out
}

const SANDBOX_ZONE = "catalog.test"

/** The host file of a sandbox: one swarm (the dind), a plain daemon (the same dind's socket), a k3s; the entries as addons named by their id. */
export const sandboxConfig = (catalog: Catalog, entries: readonly CatalogEntry[], kind: "docker" | "k3s"): HostConfig => {
    const on = (entryValue: CatalogEntry): string => (kind === "k3s" ? "k3s" : entryValue.platforms.includes("swarm") ? "swarm" : "build")
    const addons: Addon[] = [
        { name: "monitor", kind: "monitor", on: "swarm", domains: [], stack: "starci-monitor" } as unknown as Addon,
        ...entries.map((entryValue) => ({ name: entryValue.id, kind: "catalog" as const, on: on(entryValue), domains: [], entry: entryValue, role: "alone" as const })),
    ]
    return {
        file: "sandbox.yaml",
        host: "catalog-sandbox",
        ssh: "sandbox",
        publicIp: "127.0.0.1",
        shared: false,
        memoryFloor: "1g",
        edge: { on: "swarm", stack: "edge", network: "edge", entrypoint: "websecure", certresolver: "le" },
        platforms: { swarm: { kind: "docker", swarm: true }, build: { kind: "docker", swarm: false }, k3s: { kind: "k3s", ingressPort: 30080 } },
        addons,
        zone: SANDBOX_ZONE,
        categories: {},
        catalog,
    } as unknown as HostConfig
}

/** The sandboxes' own images, pinned (contexts/stack/pins.yaml host-dind, host-k3s). */
export interface SandboxImages {
    readonly dind: string
    readonly k3s: string
}

/** One entry's verdict. */
export interface CatalogTestResult {
    readonly id: string
    readonly outcome: "pass" | "fail" | "skipped"
    readonly detail: string
}

const docker = async (args: readonly string[], cwd: string, input?: string, timeoutMs = 15 * 60_000): Promise<{ readonly exitCode: number; readonly out: string }> => {
    // A sandbox run or exec is a container's work: it takes a uat slot of the host governor (core/resources/heavy.ts), as uat.ts does.
    const run = await withHeavySlot("uat", `docker ${args[0] ?? ""} (catalog test sandbox)`, cwd, { timeoutMs, ...(input === undefined ? {} : { input }) }, (held) => captureTool("docker", args, cwd, held.options))
    return { exitCode: run.exitCode, out: `${run.stdout}\n${run.stderr}`.trim() }
}

const tail = (text: string): string => text.split("\n").map((line) => line.trim()).filter(Boolean).slice(-6).join(" | ")

/** The sandbox's seals: each owner input of an addon written with its test value, root only (the values are dummies, never real). */
const sealScript = (config: HostConfig, addon: Addon): string[] =>
    sealsOf(config, addon).map((seal) => {
        const spec = addon.entry?.secrets?.[seal.name]
        const value = spec !== undefined && "seal" in spec ? (spec.test ?? "catalog-test-value") : "catalog-test-value"
        return `install -D -m 0600 /dev/null ${seal.path} && printf '%s' '${value.replaceAll("'", "")}' > ${seal.path}`
    })

/** A docker-in-docker sandbox: deploys the entries (stack or containers) and judges them running. */
const dockerSandbox = async (catalog: Catalog, entries: readonly CatalogEntry[], pins: Readonly<Record<string, string>>, sandbox: SandboxImages, cwd: string, progress: (line: string) => void): Promise<CatalogTestResult[]> => {
    const name = `starci-catalog-dind-${String(process.pid)}`
    const config = sandboxConfig(catalog, entries, "docker")
    const results: CatalogTestResult[] = []
    try {
        const started = await docker(["run", "-d", "--privileged", "--name", name, sandbox.dind], cwd)
        if (started.exitCode !== 0) return entries.map((entryValue) => ({ id: entryValue.id, outcome: "fail", detail: `the sandbox did not start: ${tail(started.out)}` }))
        const boot = ["set -e", "for i in $(seq 1 60); do docker info >/dev/null 2>&1 && break; sleep 2; done", "apk add --no-cache bash openssl coreutils >/dev/null", "docker swarm init >/dev/null 2>&1 || true", "docker network create -d overlay --attachable edge >/dev/null 2>&1 || true", "docker network create -d overlay --attachable starci-monitor >/dev/null 2>&1 || true"].join("\n")
        const booted = await docker(["exec", "-i", name, "sh", "-s"], cwd, boot)
        if (booted.exitCode !== 0) return entries.map((entryValue) => ({ id: entryValue.id, outcome: "fail", detail: `the sandbox did not boot: ${tail(booted.out)}` }))
        for (const addon of config.addons) {
            const entryValue = addon.kind === "catalog" ? addon.entry : undefined
            if (entryValue === undefined) continue
            progress(`  ${entryValue.id}: deploying in the docker sandbox`)
            const step = entryValue.install.by === "stack" ? stackStep(config, addon, pins) : containersStep(config, addon, pins)
            const script = ["set -euo pipefail", ...sealScript(config, addon), step.script].join("\n")
            const deployed = await docker(["exec", "-i", name, "bash", "-s"], cwd, script)
            if (deployed.exitCode !== 0) {
                results.push({ id: entryValue.id, outcome: "fail", detail: `deploy: ${tail(deployed.out)}` })
                continue
            }
            const judge =
                entryValue.install.by === "stack"
                    ? `for i in $(seq 1 90); do r=$(docker service ls --filter label=com.docker.stack.namespace=${addon.name} --format '{{.Replicas}}'); [ -n "$r" ] && ! printf '%s\\n' "$r" | grep -qvE '^([1-9][0-9]*)/\\1( |$)' && { sleep 20; r=$(docker service ls --filter label=com.docker.stack.namespace=${addon.name} --format '{{.Name}} {{.Replicas}}'); printf '%s\\n' "$r" | grep -qvE ' ([1-9][0-9]*)/\\1( |$)' || { echo "up: $(printf '%s' "$r" | tr '\\n' ';')"; exit 0; }; }; sleep 5; done; docker service ls --filter label=com.docker.stack.namespace=${addon.name}; for s in $(docker service ls -q --filter label=com.docker.stack.namespace=${addon.name}); do docker service ps --no-trunc --format '{{.Name}} {{.CurrentState}} {{.Error}}' $s | head -2; done; exit 1`
                    : // An agent reaches its server through the edge's public name, which a sandbox does not have: it is judged started (its image, its
                      // mounts and its secrets work), its connection is not; any other container must run without a restart.
                      `sleep 30; bad=0; for c in ${Object.keys(servicesOf(entryValue)).map((serviceName) => `${addon.name}-${serviceName}`).join(" ")}; do s=$(docker inspect -f '{{.State.Running}} {{.RestartCount}} {{.State.StartedAt}}' $c 2>/dev/null || echo 'false 0 0001'); echo "$c $s"; case "$s" in "true 0 "*) ;; *) ${(entryValue.requires ?? []).length > 0 ? `case "$s" in *" 0001-"*) bad=1;; *) echo "$c started; its server ${(entryValue.requires ?? []).join(", ")} is reached through the edge, not judged in a sandbox";; esac` : "bad=1"}; docker logs --tail 3 $c 2>&1;; esac; done; exit $bad`
            const judged = await docker(["exec", "-i", name, "bash", "-s"], cwd, judge, 10 * 60_000)
            results.push({ id: entryValue.id, outcome: judged.exitCode === 0 ? "pass" : "fail", detail: tail(judged.out) })
        }
        return results
    } finally {
        await docker(["rm", "-f", "-v", name], cwd).catch(() => undefined)
    }
}

/** A k3s sandbox: applies each entry's chart or manifests (its secrets made with test values) and judges its namespace ready. */
const k3sSandbox = async (catalog: Catalog, entries: readonly CatalogEntry[], sandbox: SandboxImages, cwd: string, progress: (line: string) => void): Promise<CatalogTestResult[]> => {
    const name = `starci-catalog-k3s-${String(process.pid)}`
    const config = sandboxConfig(catalog, entries, "k3s")
    const results: CatalogTestResult[] = []
    try {
        const started = await docker(["run", "-d", "--privileged", "--name", name, "--tmpfs", "/run", "--tmpfs", "/var/run", sandbox.k3s, "server", "--disable", "metrics-server"], cwd)
        if (started.exitCode !== 0) return entries.map((entryValue) => ({ id: entryValue.id, outcome: "fail", detail: `the sandbox did not start: ${tail(started.out)}` }))
        const booted = await docker(["exec", "-i", name, "sh", "-s"], cwd, "for i in $(seq 1 90); do kubectl get nodes 2>/dev/null | grep -q ' Ready' && kubectl -n kube-system get deploy coredns >/dev/null 2>&1 && exit 0; sleep 2; done; exit 1")
        if (booted.exitCode !== 0) return entries.map((entryValue) => ({ id: entryValue.id, outcome: "fail", detail: `the sandbox did not boot: ${tail(booted.out)}` }))
        for (const addon of config.addons) {
            const entryValue = addon.kind === "catalog" ? addon.entry : undefined
            if (entryValue === undefined) continue
            const install = entryValue.install
            progress(`  ${entryValue.id}: applying in the k3s sandbox`)
            const namespace = install.by === "manifest" ? (entryValue.ui?.namespace ?? addon.name) : addon.name
            // Test values for every secret (generated or sealed): the sandbox is thrown away, nothing real enters it.
            const values = Object.fromEntries(Object.keys(entryValue.secrets ?? {}).map((secretName) => [secretName, `catalog-test-${secretName}`]))
            const secretDocs = Object.entries(entryValue.secrets ?? {})
                .filter(([, spec]) => !("template" in spec))
                .map(([secretName, spec]) => {
                    const key = "host" in spec ? (Object.entries(spec.keys ?? {}).find(([, value]) => value === "{{value}}")?.[0] ?? "value") : "key" in spec && spec.key !== undefined && !("copy" in spec) ? spec.key : "copy" in spec ? spec.key : "value"
                    const extra = "host" in spec ? Object.fromEntries(Object.entries(spec.keys ?? {}).filter(([, value]) => value !== "{{value}}")) : {}
                    return stringify({ apiVersion: "v1", kind: "Secret", metadata: { name: `${addon.name}-${secretName}`, namespace: addon.name }, stringData: { ...extra, [key]: values[secretName] ?? "catalog-test" } }, { lineWidth: 0 })
                })
            const body =
                install.by === "helm"
                    ? helmChart(config, addon).manifest.replaceAll(/\{\{secret:([a-z0-9._-]+)\}\}/g, (_match, secretName: string) => values[secretName] ?? "catalog-test")
                    : ""
            // A manifest is fetched here and checked against its sha256 before the sandbox applies it (the k3s image has no curl).
            let fetched = ""
            if (install.by === "manifest") {
                for (const manifest of install.manifests) {
                    const text = await fetch(manifest.url).then(async (answer) => (answer.ok ? answer.text() : ""))
                    if (createHash("sha256").update(text).digest("hex") !== manifest.sha256) {
                        fetched = `HOST_MANIFEST_DIGEST: ${manifest.url}`
                        break
                    }
                    const applied = await docker(["exec", "-i", name, "kubectl", "apply", "--server-side", "--force-conflicts", "-f", "-"], cwd, text)
                    if (applied.exitCode !== 0) {
                        fetched = `apply ${manifest.url}: ${tail(applied.out)}`
                        break
                    }
                }
            }
            if (fetched !== "") {
                results.push({ id: entryValue.id, outcome: "fail", detail: fetched })
                continue
            }
            const manifests: string[] = []
            const script = [
                "set -e",
                `kubectl create namespace ${addon.name} --dry-run=client -o yaml | kubectl apply -f - >/dev/null`,
                ...(secretDocs.length === 0 ? [] : [`cat <<'STARCI_SECRETS' | kubectl apply -f - >/dev/null`, secretDocs.join("---\n").trimEnd(), "STARCI_SECRETS"]),
                ...(body === "" ? [] : [`cat <<'STARCI_CHART' | kubectl apply -f - >/dev/null`, body.trimEnd(), "STARCI_CHART"]),
                ...manifests,
                // The Helm controller's install job, then every workload of the namespace rolled out.
                ...(install.by === "helm" ? [`for i in $(seq 1 120); do kubectl -n kube-system get job helm-install-${addon.name} -o jsonpath='{.status.succeeded}' 2>/dev/null | grep -q 1 && break; sleep 5; done`, `kubectl -n kube-system get job helm-install-${addon.name} -o jsonpath='{.status.succeeded}' | grep -q 1 || { kubectl -n kube-system logs job/helm-install-${addon.name} --tail 20; exit 1; }`] : []),
                `for i in $(seq 1 60); do [ -n "$(kubectl -n ${namespace} get deploy,statefulset,daemonset -o name 2>/dev/null)" ] && break; sleep 5; done`,
                // A Deployment or DaemonSet by its rollout; a StatefulSet (OnDelete in some charts) by its ready replicas.
                `for w in $(kubectl -n ${namespace} get deploy,daemonset -o name); do kubectl -n ${namespace} rollout status $w --timeout=600s >/dev/null || { kubectl -n ${namespace} get pods; exit 1; }; done`,
                ...(entryValue.health.untilOwner === undefined ? [] : [`echo "deployed; ready only after the owner's ${entryValue.health.untilOwner}: $(kubectl -n ${namespace} get pods --no-headers | awk '{print $1, $3}' | tr '\n' ' ')"`, "exit 0"]),
                `for w in $(kubectl -n ${namespace} get statefulset -o name); do ok=0; for i in $(seq 1 120); do r=$(kubectl -n ${namespace} get $w -o jsonpath='{.status.readyReplicas}/{.spec.replicas}'); [ "\${r%/*}" = "\${r#*/}" ] && [ -n "\${r%/*}" ] && { ok=1; break; }; sleep 5; done; [ $ok = 1 ] || { kubectl -n ${namespace} get pods; exit 1; }; done`,
                `echo "ready: $(kubectl -n ${namespace} get deploy,statefulset,daemonset --no-headers 2>/dev/null | awk '{print $1}' | tr '\\n' ' ')"`,
            ].join("\n")
            const applied = await docker(["exec", "-i", name, "sh", "-s"], cwd, script, 20 * 60_000)
            results.push({ id: entryValue.id, outcome: applied.exitCode === 0 ? "pass" : "fail", detail: tail(applied.out) })
        }
        return results
    } finally {
        await docker(["rm", "-f", "-v", name], cwd).catch(() => undefined)
    }
}

/** The install test of some entries: each sandbox kind once, every entry with what it requires, judged running. */
export const testCatalog = async (catalog: Catalog, ids: readonly string[], pins: Readonly<Record<string, string>>, sandbox: SandboxImages, cwd: string, progress: (line: string) => void): Promise<CatalogTestResult[]> => {
    const results: CatalogTestResult[] = []
    const wanted = new Set(ids)
    const skipped = ids.map((id) => catalog.entries[id]).filter((entryValue): entryValue is CatalogEntry => entryValue !== undefined && !testable(entryValue))
    for (const entryValue of skipped) results.push({ id: entryValue.id, outcome: "skipped", detail: `installed by ${entryValue.install.by}: nothing the catalog deploys itself` })
    const testIds = ids.filter((id) => catalog.entries[id] !== undefined && testable(catalog.entries[id]))
    const k3sOnly = (id: string): boolean => {
        const platforms = catalog.entries[id]?.platforms ?? []
        return platforms.length === 1 && platforms[0] === "k3s"
    }
    const k3sIds = testIds.filter(k3sOnly)
    const dockerIds = testIds.filter((id) => !k3sIds.includes(id))
    // Each docker entry in its own sandbox with its requirements: one entry's failure never hides another's.
    for (const id of dockerIds) {
        const order = testOrder(catalog, [id]).filter(testable)
        const got = await dockerSandbox(catalog, order, pins, sandbox, cwd, progress)
        results.push(...got.filter((result) => result.id === id || (!wanted.has(result.id) && result.outcome === "fail")).map((result) => (result.id === id ? result : { ...result, id, detail: `its requirement ${result.id} failed: ${result.detail}` })))
    }
    for (const id of k3sIds) {
        const entryValue = catalog.entries[id]
        if (entryValue !== undefined) results.push(...(await k3sSandbox(catalog, [entryValue], sandbox, cwd, progress)))
    }
    return results
}

/** The secret file paths a sandbox would read, for a test that checks the render without docker. */
export const sandboxSecretPaths = (config: HostConfig): string[] => config.addons.flatMap((addon) => Object.keys(addon.entry?.secrets ?? {}).map((secretName) => secretPath(config, addon, secretName)))
