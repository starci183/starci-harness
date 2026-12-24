// The managed-VPS seams without a server or the network: infra/vps/policy.yaml and the example server load and validate, the dry-run
// planners give idempotent steps that hold no secret, the probes are judged from fixed output, the Cloudflare planning is pure and
// its http seam keeps the token in the header, and the secret scan refuses a tracked server file and a password key.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { parse } from "yaml"
import { loadPolicy, refusalRules } from "../../shared/config/policy.js"
import { lineFindings, refusedKeyFindings, refusedPathHits, scanDiff } from "../../shared/secrets.js"
import { CATCH_ALL, cloudflareCall, dnsAction, ingressWith, ingressWithout, wantedRecord } from "./cloudflare.js"
import { edgeNames } from "./domain.js"
import { outcomeOf } from "../../shared/infra/fleet.js"
import { bootstrapPlan, deployUser, describePlan, edgeBindScript, edgeRouteStep, edgeStackFile, edgeUpPlan, grantPlan, routeOf, swarmInitPlan, traefikServes, uiStackFile, uiUpPlan } from "../../shared/infra/plan.js"
import { cloudflareFile, edgeAddressOf, inventoryDir, loadServer, loadVpsPolicy, parseServer, resolvePins, serverIds } from "../../shared/infra/policy.js"
import type { ManagedServer } from "../../shared/infra/policy.js"
import { doctorScript, judgeDoctor, judgeEdge } from "./probe.js"
import { remoteCommand, remoteInput } from "../../shared/infra/ssh.js"
import { posixShOnPath } from "../../shared/posix-sh.js"

/** The bash of this machine by its path (Git for Windows' `sh` is bash). */
const BASH = (process.platform === "win32" ? posixShOnPath() : undefined) ?? "/bin/bash"

const infraDir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "infra")
const policy = loadVpsPolicy(infraDir)
const pins = resolvePins(policy, infraDir)
const exampleFile = join(infraDir, "..", ".config.example", "vps", "server.example.yaml")
const example = parseServer(policy, parse(readFileSync(exampleFile, "utf8")), exampleFile, join(infraDir, "vps"))

const variant = (patch: Record<string, unknown>): ManagedServer => {
    const raw = { ...(parse(readFileSync(exampleFile, "utf8")) as Record<string, unknown>), ...patch }
    return parseServer(policy, raw, exampleFile, join(infraDir, "vps"))
}

void test("infra/vps/policy.yaml loads, holds no host, and its pins resolve to digests and an exact engine version", () => {
    assert.equal(policy.ingress.domain, "starci.org")
    assert.match(pins.uiServer, /^portainer\/portainer-ce:[\d.]+@sha256:[0-9a-f]{64}$/)
    assert.match(pins.uiAgent, /^portainer\/agent:[\d.]+@sha256:[0-9a-f]{64}$/)
    assert.match(pins.connector, /^cloudflare\/cloudflared:[\d.]+@sha256:[0-9a-f]{64}$/)
    assert.match(pins.edge, /^traefik:v[\d.]+@sha256:[0-9a-f]{64}$/)
    assert.match(pins.docker, /^\d+\.\d+\.\d+$/)
    const text = readFileSync(join(infraDir, "vps", "policy.yaml"), "utf8")
    assert.doesNotMatch(text, /\b(?:\d{1,3}\.){3}\d{1,3}\b/, "no IP address in the tracked policy")
})

void test("the example server validates; a bad id, an unknown os and a file named after another id are refused", () => {
    assert.equal(example.family, "debian")
    assert.equal(example.firewallKind, "ufw")
    assert.equal(example.ingressMode, "tunnel")
    assert.throws(() => variant({ id: "Bad_Id" }), /VPS_SERVER_INVALID|invalid/)
    assert.throws(() => variant({ os: "windows" }), /no OS infra\/vps\/policy.yaml osFamilies knows/)
    assert.throws(() => parseServer(policy, { ...(parse(readFileSync(exampleFile, "utf8")) as object), id: "other" }, exampleFile, "."), /named after its id/)
    assert.equal(variant({ os: "almalinux" }).firewallKind, "firewalld")
    assert.equal(variant({ firewall: "csf" }).firewallKind, "csf")
})

void test("the inventory lists real servers only, never the example or a sealed file, and an unknown id names the known ones", (t) => {
    const dir = mkdtempSync(join(tmpdir(), "vps-inventory-"))
    // The inventory also lists this host's settings.yaml machines: an empty state base, so the host's own never leak in.
    const savedState = process.env.STARCI_LOCAL_ROOT
    process.env.STARCI_LOCAL_ROOT = join(dir, "state")
    t.after(() => {
        if (savedState === undefined) delete process.env.STARCI_LOCAL_ROOT
        else process.env.STARCI_LOCAL_ROOT = savedState
        rmSync(dir, { recursive: true, force: true })
    })
    const serversDir = inventoryDir(policy)
    mkdirSync(serversDir, { recursive: true })
    const raw = readFileSync(exampleFile, "utf8")
    writeFileSync(join(serversDir, "example.yaml"), raw)
    writeFileSync(join(serversDir, "a1.yaml"), raw.replace("id: example", "id: a1"))
    writeFileSync(join(serversDir, "a1.enc.yaml"), "sops: {}\n")
    writeFileSync(cloudflareFile(policy), "sops: {}\n")
    assert.deepEqual(serverIds(policy, serversDir), ["a1"])
    assert.equal(loadServer(policy, "a1", serversDir).sealedFile, join(serversDir, "a1.enc.yaml"))
    assert.equal(cloudflareFile(policy), join(dir, "state", ".config", "vps", "cloudflare.enc.yaml"))
    assert.throws(() => loadServer(policy, "b2", serversDir), /the servers are a1/)
})

void test("bootstrap plans the ops user, sshd, firewall, intrusion guard, updates and docker, each step reading secrets only by name", () => {
    const plan = bootstrapPlan(policy, example, pins)
    assert.deepEqual(
        plan.steps.map((step) => step.id),
        ["preflight", "ops-user", "sshd", "firewall", "intrusion", "auto-updates", "docker"],
    )
    const byId = new Map(plan.steps.map((step) => [step.id, step]))
    assert.deepEqual(byId.get("ops-user")?.secrets, ["OPS_PUBLIC_KEY"])
    assert.match(byId.get("sshd")?.script ?? "", /PasswordAuthentication no/)
    assert.match(byId.get("sshd")?.script ?? "", /sshd -t/)
    assert.match(byId.get("preflight")?.script ?? "", /\/usr\/local\/directadmin/)
    assert.doesNotMatch(byId.get("preflight")?.script ?? "", /exit 9|clean boxes only/)
    assert.match(byId.get("firewall")?.script ?? "", /ufw allow 22\/tcp/)
    assert.match(byId.get("intrusion")?.script ?? "", /fail2ban/)
    assert.match(byId.get("docker")?.script ?? "", new RegExp(pins.docker.replaceAll(".", "\\.")))
    for (const step of plan.steps) assert.doesNotMatch(step.script, /PRIVATE KEY|password\s*=/i, step.id)
    const rhel = bootstrapPlan(policy, variant({ os: "rocky", sshPort: 2222 }), pins)
    const firewall = rhel.steps.find((step) => step.id === "firewall")?.script ?? ""
    assert.match(firewall, /firewall-cmd --permanent --add-port=2222\/tcp/)
    assert.match(rhel.steps.find((step) => step.id === "docker")?.script ?? "", /docker-ce\.repo/)
    const csf = bootstrapPlan(policy, variant({ firewall: "csf" }), pins)
    assert.match(csf.steps.find((step) => step.id === "intrusion")?.script ?? "", /lfd/)
    assert.doesNotMatch(csf.steps.find((step) => step.id === "intrusion")?.script ?? "", /fail2ban/)
    const csfFirewall = csf.steps.find((step) => step.id === "firewall")?.script ?? ""
    assert.match(csfFirewall, /DOCKER = "0"/)
    assert.match(csfFirewall, /csfpost\.sh/)
    const order = ["systemctl stop docker", "rm -f /etc/csf/csf.error", "systemctl restart csf lfd", "systemctl start docker"].map((text) => csfFirewall.indexOf(text))
    assert.deepEqual(order, [...order].sort((left, right) => left - right))
})

void test("swarm init is a manager's alone; the UI stack publishes no port and runs pinned digests", () => {
    assert.throws(() => swarmInitPlan(policy, variant({ swarm: { role: "worker" } })), /only a manager/)
    assert.deepEqual(swarmInitPlan(policy, example).steps.map((step) => step.id), ["swarm", "network"])
    const stack = uiStackFile(policy, pins)
    assert.doesNotMatch(stack, /ports:/)
    assert.ok(stack.includes(pins.uiServer) && stack.includes(pins.uiAgent))
    assert.match(uiUpPlan(policy, example, pins).notes.join("\n"), /ui-example\.starci\.org/)
})

void test("a grant names one project the server allows and one deploy user per project and environment", () => {
    assert.equal(deployUser(policy, "example-app", "prod/control"), "deploy-example-app-prod-control")
    assert.throws(() => deployUser(policy, "a-very-long-project-name-indeed", "prod/control"), /longer than 32/)
    assert.throws(() => grantPlan(policy, example, "other-app", "prod/control"), /add other-app/)
    const plan = grantPlan(policy, example, "example-app", "prod/control")
    const user = plan.steps.at(0)
    assert.ok(user !== undefined)
    assert.deepEqual(user.secrets, ["DEPLOY_PUBLIC_KEY"])
    assert.match(user.script, /passwd -l/)
})

void test("the UI and SSH always go through the tunnel; an app service through the tunnel or the edge proxy by the server's mode", () => {
    assert.deepEqual(routeOf(policy, example, "ssh"), { via: "tunnel", origin: "ssh://host.starci.internal:22" })
    assert.deepEqual(routeOf(policy, example, "ui"), { via: "tunnel", origin: "http://starci-ui_portainer:9000" })
    assert.deepEqual(routeOf(policy, example, "web_app:3000"), { via: "tunnel", origin: "http://web_app:3000" })
    const edge = variant({ ingress: { mode: "edge" } })
    assert.deepEqual(routeOf(policy, edge, "web_app:3000"), { via: "edge", service: "web_app", port: 3000 })
    assert.equal(routeOf(policy, edge, "ui").via, "tunnel")
    assert.throws(() => routeOf(policy, edge, "8080"), /--to takes/)
})

void test("the edge proxy is a swarm stack on 80/443 in host mode with DNS-01 through Cloudflare, its token a hashed swarm secret", () => {
    const stack = edgeStackFile(policy, pins)
    assert.ok(stack.includes(pins.edge))
    assert.match(stack, /published: 443, protocol: tcp, mode: host/)
    assert.match(stack, /dnschallenge\.provider=cloudflare/)
    assert.match(stack, /CF_DNS_API_TOKEN_FILE: \/run\/secrets\/cf_dns_token/)
    const plan = edgeUpPlan(policy, example, pins)
    assert.deepEqual(plan.steps.map((step) => step.secrets), [["CLOUDFLARE_API_TOKEN"]])
    assert.match(plan.steps.at(0)?.script ?? "", /sha256sum/)
    const route = edgeRouteStep(policy, "a.starci.org", "web_app", 3000)
    assert.ok(route.script.includes("traefik.http.routers.a-starci-org.rule=Host(`a.starci.org`)"))
    assert.match(route.script, /--network-add edge/)
    const listed = ["web_app traefik.http.routers.a-starci-org.rule=Host(`a.starci.org`)", "web_app traefik.http.services.a-starci-org.loadbalancer.server.port=3000"].join("\n")
    assert.deepEqual(edgeNames(listed), [{ hostname: "a.starci.org", service: "web_app:3000", via: "edge" }])
})

void test("a remote script reads its secrets from exports on stdin, quoted, and a non-root login runs it through sudo -n", () => {
    const input = remoteInput({ script: "echo ok", root: true, secrets: { TUNNEL_TOKEN: "it's" }, timeoutMs: 1 })
    assert.equal(input, "set -euo pipefail\nexport TUNNEL_TOKEN='it'\\''s'\necho ok\n")
    assert.throws(() => remoteInput({ script: "", root: true, secrets: { "bad-name": "x" }, timeoutMs: 1 }), /no environment variable name/)
    assert.equal(remoteCommand("starci-ops", true), "sudo -n bash -s")
    assert.equal(remoteCommand("root", true), "bash -s")
})

void test("the doctor counts the failed SSH logins of the policy's window and warns from its threshold on, or when it cannot count", () => {
    const { failedLoginsHours, failedLoginsAlert } = policy.health
    const script = doctorScript(policy, example)
    assert.ok(script.includes(`--since "-${String(failedLoginsHours)} hours" -t sshd`))
    assert.equal(spawnSync(BASH, ["-n"], { input: script, encoding: "utf8" }).status, 0)
    const judged = (stdout: string): { readonly status: string; readonly detail: string } | undefined => judgeDoctor(policy, example, pins, stdout).find((finding) => finding.check === "sshd.failed")
    assert.equal(judged(`ssh.failed=${String(failedLoginsAlert - 1)}`)?.status, "ok")
    assert.equal(judged(`ssh.failed=${String(failedLoginsAlert)}`)?.status, "warn")
    assert.match(judged(`ssh.failed=${String(failedLoginsAlert)}`)?.detail ?? "", new RegExp(`^${String(failedLoginsAlert)} failed SSH login`))
    assert.equal(judged("")?.status, "warn")
})

void test("the doctor is judged from the probe output", () => {
    const good = ["clean.panels=", "clean.listeners=", "os=ubuntu", "sshd.passwordauthentication=no", "sshd.kbdinteractiveauthentication=no", "sshd.permitrootlogin=without-password", "sshd.permitemptypasswords=no", "ssh.failed=0", "listen=22,80,443", "firewall=ufw", "firewall.active=yes", "intrusion.fail2ban=active", `docker.version=${pins.docker}`, "swarm.state=active", "updates.security=0", "reboot.required=no"]
    assert.ok(judgeDoctor(policy, example, pins, good.join("\n")).every((finding) => finding.status === "ok"))
    const bad = judgeDoctor(policy, example, pins, good.map((line) => (line.startsWith("sshd.passwordauthentication") ? "sshd.passwordauthentication=yes" : line.startsWith("listen") ? "listen=22,80,443,9000" : line)).join("\n"))
    assert.equal(bad.find((finding) => finding.check === "sshd.password")?.status, "red")
    assert.equal(bad.find((finding) => finding.check === "ports")?.status, "warn")
    const panel = judgeDoctor(policy, example, pins, good.map((line) => (line === "clean.panels=" ? "clean.panels=directadmin" : line)).join("\n"))
    const coexist = panel.find((finding) => finding.check === "coexist")
    assert.ok(coexist !== undefined)
    assert.equal(coexist.status, "ok")
    assert.match(coexist.detail, /beside panel directadmin/)
})

/** A DirectAdmin box on AlmaLinux with CSF (DOCKER="0") and nginx on 80/443 of its own addresses, Traefik on a secondary one (sv-hk-1's shape). */
const panelBox = (): ManagedServer => variant({ os: "almalinux", firewall: "csf", panel: { kind: "directadmin", url: null }, ingress: { mode: "edge", edgeAddress: "203.0.113.11" } })

void test("bootstrap on a DirectAdmin + CSF + nginx-on-80 box plans every step with no refusal and adapts each one", () => {
    const plan = bootstrapPlan(policy, panelBox(), pins)
    assert.deepEqual(
        plan.steps.map((step) => step.id),
        ["preflight", "ops-user", "sshd", "firewall", "intrusion", "auto-updates", "docker"],
    )
    for (const step of plan.steps) assert.doesNotMatch(step.script, /exit 9|clean box|by hand/, step.id)
    const byId = new Map(plan.steps.map((step) => [step.id, step.script]))
    // preflight: the panel and the web ports are read and reported, the only exits are the wrong OS and no systemd
    const preflight = byId.get("preflight") ?? ""
    assert.match(preflight, /\/usr\/local\/directadmin/)
    assert.deepEqual([...preflight.matchAll(/exit (\d+)/g)].map((match) => match[1]), ["3", "3", "0"])
    // sshd: beside a panel the drop-in leaves password, keyboard and root logins to the box
    const sshd = byId.get("sshd") ?? ""
    const panelBranch = sshd.slice(sshd.indexOf('if [ -n "$PANELS" ]'), sshd.indexOf("exit 0"))
    assert.match(panelBranch, /PubkeyAuthentication yes/)
    for (const key of policy.bootstrap.coexist.sshdKeep) assert.doesNotMatch(panelBranch, new RegExp(`^${key} `, "m"), key)
    assert.doesNotMatch(sshd, /^Port /m)
    // firewall: the box's CSF is adopted; the csf restart lives only in the managed branch of a box with nothing else on it
    const firewall = byId.get("firewall") ?? ""
    const managed = firewall.indexOf('if [ -z "$PANELS$LISTEN" ]')
    const adopted = firewall.indexOf('case "$FW" in')
    assert.ok(managed >= 0 && adopted > managed)
    assert.ok(firewall.indexOf("systemctl restart csf lfd") < adopted)
    const adoptedPart = firewall.slice(adopted)
    assert.doesNotMatch(adoptedPart, /csf -r|systemctl (re)?start csf|systemctl stop docker|--reload|default deny/)
    assert.match(adoptedPart, /iptables -I INPUT -p tcp --dport "\$P"/)
    assert.match(adoptedPart, /TCP_IN/)
    // intrusion: lfd, no fail2ban; docker: an existing engine is adopted before any install
    assert.doesNotMatch(byId.get("intrusion") ?? "", /fail2ban/)
    const docker = byId.get("docker") ?? ""
    assert.ok(docker.indexOf("adopted as it is, not reinstalled") < docker.indexOf("dnf install"))
    assert.match(plan.notes.join("\n"), /directadmin panel/)
    assert.match(plan.notes.join("\n"), /203\.0\.113\.11/)
    assert.ok(describePlan(plan, false).some((line) => line.includes("rollback:")))
    // An ubuntu box with the same panel adopts ufw or firewalld too, and plans fail2ban only where no CSF is found.
    const ubuntu = bootstrapPlan(policy, variant({ panel: { kind: "directadmin", url: null } }), pins).steps.find((step) => step.id === "intrusion")?.script ?? ""
    assert.ok(ubuntu.indexOf("/etc/csf/csf.conf") < ubuntu.indexOf("fail2ban-client"))
})

void test("every bootstrap step is valid bash on every kind of box", (t) => {
    const bash = spawnSync(BASH, ["--version"], { encoding: "utf8" })
    if (bash.status !== 0) {
        t.skip("no bash on this machine")
        return
    }
    for (const server of [example, panelBox(), variant({ os: "rocky" }), variant({ firewall: "csf" })]) {
        for (const step of bootstrapPlan(policy, server, pins).steps) {
            const check = spawnSync(BASH, ["-n"], { input: `set -euo pipefail\n${step.script}\n`, encoding: "utf8" })
            assert.equal(check.status, 0, `${server.id}/${server.os} ${step.id}: ${check.stderr}`)
        }
    }
})

void test("doctor on a DirectAdmin + CSF + nginx box reports the panel and the other software as facts, no failure", () => {
    const probe = [
        "clean.panels=directadmin",
        "clean.listeners=203.0.113.10:443,203.0.113.10:80,203.0.113.12:443,203.0.113.12:80",
        "os=almalinux",
        "sshd.passwordauthentication=yes",
        "sshd.kbdinteractiveauthentication=no",
        "sshd.permitrootlogin=yes",
        "sshd.permitemptypasswords=no",
        "listen=21,22,25,80,443,587,993,2222,3306",
        "firewall=csf",
        "firewall.active=yes",
        "intrusion.fail2ban=inactive",
        "intrusion.lfd=active",
        "docker.version=26.1.3",
        "swarm.state=active",
        "updates.security=0",
        "reboot.required=no",
    ].join("\n")
    const findings = judgeDoctor(policy, panelBox(), pins, probe)
    assert.deepEqual(findings.filter((finding) => finding.status === "red"), [])
    assert.match(findings.find((finding) => finding.check === "coexist")?.detail ?? "", /beside panel directadmin/)
    assert.match(findings.find((finding) => finding.check === "sshd.password")?.detail ?? "", /left to the box beside panel directadmin/)
    assert.equal(findings.find((finding) => finding.check === "ports")?.status, "ok")
    assert.equal(findings.find((finding) => finding.check === "intrusion")?.status, "ok")
})

void test("a step's last line is changed or unchanged, with an optional note of what it adapted to", () => {
    const entry = { id: "firewall", summary: "", root: true, script: "", secrets: [] }
    const run = (stdout: string): ReturnType<typeof outcomeOf> => outcomeOf(entry, { exitCode: 0, stdout, stderr: "", timedOut: false })
    assert.deepEqual(run("changed\n"), { id: "firewall", outcome: "changed", detail: "" })
    assert.deepEqual(run("x\nchanged: the box's CSF kept\n"), { id: "firewall", outcome: "changed", detail: "the box's CSF kept" })
    assert.deepEqual(run("unchanged: beside panel directadmin"), { id: "firewall", outcome: "unchanged", detail: "beside panel directadmin" })
})

void test("tunnel ingress keeps the catch-all last and a DNS record is created, updated, left or refused", () => {
    const added = ingressWith([CATCH_ALL], "a.starci.org", "http://web:3000")
    assert.deepEqual(added.rules, [{ hostname: "a.starci.org", service: "http://web:3000" }, CATCH_ALL])
    assert.equal(ingressWith(added.rules, "a.starci.org", "http://web:3000").changed, false)
    assert.deepEqual(ingressWithout(added.rules, "a.starci.org").rules, [CATCH_ALL])
    const want = wantedRecord("a.starci.org", "tunnel", { tunnelId: "t1", host: "203.0.113.10" })
    assert.deepEqual(want, { type: "CNAME", name: "a.starci.org", content: "t1.cfargotunnel.com", proxied: true })
    assert.equal(dnsAction([], want).kind, "create")
    assert.equal(dnsAction([{ id: "r", type: "CNAME", name: "a.starci.org", content: "t1.cfargotunnel.com", proxied: true }], want).kind, "none")
    assert.equal(dnsAction([{ id: "r", type: "CNAME", name: "a.starci.org", content: "t0.cfargotunnel.com", proxied: true }], want).kind, "update")
    assert.equal(dnsAction([{ id: "r", type: "A", name: "a.starci.org", content: "198.51.100.1" }], want).kind, "conflict")
    assert.deepEqual(wantedRecord("b.starci.org", "edge", { host: "203.0.113.10" }), { type: "A", name: "b.starci.org", content: "203.0.113.10", proxied: false })
    assert.throws(() => wantedRecord("b.starci.org", "edge", { host: "vps.example.net" }), /is a name, not an IP/)
})

void test("an edge record points at the edge address: ingress.edgeAddress when set, else the host", () => {
    assert.equal(edgeAddressOf(example), "203.0.113.10")
    const split = variant({ ingress: { mode: "edge", edgeAddress: "203.0.113.20" } })
    assert.equal(split.ingressMode, "edge")
    assert.equal(edgeAddressOf(split), "203.0.113.20")
    assert.deepEqual(wantedRecord("c.starci.org", "edge", { host: edgeAddressOf(split) }), { type: "A", name: "c.starci.org", content: "203.0.113.20", proxied: false })
    assert.equal(edgeAddressOf(variant({ ingress: { mode: "edge" } })), "203.0.113.10")
    assert.equal(edgeAddressOf(variant({ ingress: { mode: "edge", edgeAddress: "2001:db8::20" } })), "2001:db8::20")
    assert.throws(() => variant({ ingress: { mode: "edge", edgeAddress: "edge.example.net" } }), /an edge address is an IP address/)
})

void test("Traefik serves an address it binds, or every address; the doctor flags an edge address or name it does not listen on", () => {
    assert.ok(traefikServes(["203.0.113.20"], "203.0.113.20"))
    assert.ok(!traefikServes(["203.0.113.20"], "203.0.113.10"))
    assert.ok(traefikServes(["0.0.0.0"], "203.0.113.10"))
    assert.ok(!traefikServes([], "203.0.113.10"))
    const onHost = variant({ ingress: { mode: "edge" } })
    const bound = variant({ ingress: { mode: "edge", edgeAddress: "203.0.113.20" } })
    const records = new Map<string, readonly string[]>([
        ["a.starci.org", ["203.0.113.20"]],
        ["b.starci.org", ["203.0.113.10"]],
        ["c.starci.org", []],
    ])
    const wrongAddress = judgeEdge(onHost, ["203.0.113.20"], new Map())
    assert.equal(wrongAddress.find((finding) => finding.check === "edge.address")?.status, "red")
    assert.match(wrongAddress[0]?.detail ?? "", /not on the edge address 203\.0\.113\.10 \(the host; no ingress\.edgeAddress\): `starci vps up example --service edge\.traefik --ip/)
    const judged = judgeEdge(bound, ["203.0.113.20"], records)
    assert.equal(judged.find((finding) => finding.check === "edge.address")?.status, "ok")
    const names = judged.find((finding) => finding.check === "edge.names")
    assert.equal(names?.status, "red")
    assert.match(names.detail, /Traefik does not listen on: b\.starci\.org -> 203\.0\.113\.10;/)
    assert.doesNotMatch(names.detail, /a\.starci\.org/)
    assert.equal(judged.find((finding) => finding.check === "edge.records")?.status, "warn")
    assert.equal(judgeEdge(bound, ["0.0.0.0"], records).find((finding) => finding.check === "edge.names")?.status, "ok")
    assert.equal(judgeEdge(bound, [], records)[0]?.status, "red")
    assert.equal(judgeEdge(bound, ["203.0.113.20"], "no token").at(-1)?.status, "warn")
})

void test("the doctor probes Traefik's bindings on an edge server only, and judges them from its output", () => {
    const edge = variant({ ingress: { mode: "edge", edgeAddress: "203.0.113.20" } })
    assert.ok(doctorScript(policy, edge).includes(edgeBindScript()))
    assert.ok(!doctorScript(policy, example).includes("edge.binds="))
    assert.match(edgeBindScript(), /"443\/tcp"/)
    const out = ["os=ubuntu", "edge.binds=203.0.113.20", "web_app traefik.http.routers.a-starci-org.rule=Host(`a.starci.org`)"].join("\n")
    const findings = judgeDoctor(policy, edge, pins, out, new Map([["a.starci.org", ["203.0.113.20"]]]))
    assert.equal(findings.find((finding) => finding.check === "edge.address")?.status, "ok")
    assert.equal(findings.find((finding) => finding.check === "edge.names")?.status, "ok")
    assert.equal(judgeDoctor(policy, example, pins, out, new Map()).find((finding) => finding.check.startsWith("edge.")), undefined)
})

void test("the Cloudflare seam sends the token as a bearer header only and refuses an API error without echoing it", async () => {
    const token = ["fixture", "token", "value", "0123456789abcdef"].join("-")
    const seen: { url: string; auth: string | null }[] = []
    const fake = ((input: string | URL | Request, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url
        seen.push({ url, auth: new Headers(init?.headers).get("Authorization") })
        const ok = url.endsWith("/zones?name=starci.org")
        return Promise.resolve(new Response(JSON.stringify(ok ? { success: true, result: [{ id: "z1" }] } : { success: false, errors: [{ code: 10000, message: "Authentication error" }] }), { status: ok ? 200 : 403 }))
    }) as typeof fetch
    const call = cloudflareCall("https://api.example.test/v4", token, fake)
    assert.deepEqual(await call("GET", "/zones?name=starci.org"), [{ id: "z1" }])
    await assert.rejects(call("GET", "/user/tokens/verify"), (error: unknown) => error instanceof Error && error.message.includes("10000 Authentication error") && !error.message.includes(token))
    assert.ok(seen.every((entry) => entry.auth === `Bearer ${token}` && !entry.url.includes(token)))
})

void test("the secret scan refuses a tracked server file and a password key anywhere, a sealed envelope included", () => {
    const rules = refusalRules(loadPolicy())
    assert.deepEqual(
        [
            ...new Set(
                refusedPathHits(
                    [".config/settings.yaml", ".config/vps/servers/a1.yaml", ".config/vps/cloudflare.enc.yaml", "infra/vps/servers/a1.yaml", "infra/vps/servers/a1.enc.yaml", "infra/vps/cloudflare.enc.yaml", ".config.example/vps/server.example.yaml", "infra/vps/policy.yaml"],
                    rules,
                ).map((hit) => hit.file),
            ),
        ],
        [".config/settings.yaml", ".config/vps/servers/a1.yaml", ".config/vps/cloudflare.enc.yaml", "infra/vps/servers/a1.yaml", "infra/vps/servers/a1.enc.yaml", "infra/vps/cloudflare.enc.yaml"],
    )
    const key = ["VPS", "PASSWORD"].join("_")
    assert.deepEqual(refusedKeyFindings(`${key}: x`, rules), ["server-password-key"])
    assert.deepEqual(refusedKeyFindings(`export ${["ROOT", "PASSWORD"].join("_")}=x`, rules), ["server-password-key"])
    assert.deepEqual(refusedKeyFindings(`  "${["ssh", "Password"].join("")}": "x"`, rules), ["server-password-key"])
    assert.deepEqual(refusedKeyFindings(`${["MYSQL", "ROOT", "PASSWORD"].join("_")}=x`, rules), [])
    assert.deepEqual(refusedKeyFindings("const rootPass = 1", rules), [])
    // A Docker secret named by a refused key holds no password when its value is a reference: a mount path or a generate declaration.
    const dockerSecret = ["root", "password"].join("-")
    assert.deepEqual(refusedKeyFindings(`      ${dockerSecret}: {generate: password}`, rules), [])
    assert.deepEqual(refusedKeyFindings(`  secrets: {root-user: /run/secrets/root-user, ${dockerSecret}: /run/secrets/${dockerSecret}}`, rules), [])
    assert.deepEqual(refusedKeyFindings(`${key}: "file:///run/secrets/vps"`, rules), [])
    assert.deepEqual(refusedKeyFindings(`  secrets: {a: {generate: hex32}, ${dockerSecret}: hunter2hunter2}`, rules), ["server-password-key"])
    // An assigned secret whose value is a file:// reference names the file the service reads, never the credential.
    const secretKey = ["AUTHENTIK", "SECRET", "KEY"].join("_")
    assert.deepEqual(lineFindings("infra/catalog/auth.yaml", `${secretKey}: "file:///run/secrets/secret-key"`), [])
    assert.deepEqual(lineFindings("infra/catalog/auth.yaml", `${secretKey}: "q8Zr2Lw0Vt5Kp1Xn"`), ["assigned-secret"])
    const envelope = ["+++ b/x.enc.yaml", "@@ -0,0 +1,2 @@", `+${key}: ENC[AES256_GCM,data:abc,type:str]`, "+sops: {}"].join("\n")
    assert.deepEqual(
        scanDiff(envelope, [], () => `${key}: ENC[AES256_GCM,data:abc]\nsops: {}\n`, rules).map((hit) => hit.pattern),
        ["server-password-key"],
    )
})

void test("an empty inventory folder lists nothing", (t) => {
    const dir = mkdtempSync(join(tmpdir(), "vps-empty-"))
    // The inventory also lists this host's settings.yaml machines: an empty state base, so the host's own never leak in.
    const savedState = process.env.STARCI_LOCAL_ROOT
    process.env.STARCI_LOCAL_ROOT = join(dir, "state")
    t.after(() => {
        if (savedState === undefined) delete process.env.STARCI_LOCAL_ROOT
        else process.env.STARCI_LOCAL_ROOT = savedState
        rmSync(dir, { recursive: true, force: true })
    })
    mkdirSync(join(dir, "servers"))
    assert.deepEqual(serverIds(policy, join(dir, "servers")), [])
    assert.deepEqual(serverIds(policy, join(dir, "absent")), [])
})
