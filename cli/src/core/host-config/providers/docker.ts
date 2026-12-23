import { createHash } from "node:crypto"
import { stringify } from "yaml"
import { shellQuote } from "../../infra/ssh.js"
import { daemonUnit } from "../probe.js"
import type { ObservedDaemon } from "../probe.js"
import { observedRoutes, servedTarget } from "../edge.js"
import { unchanged } from "../model.js"
import type { AddonProvider, ApplyStep, PlatformProvider, ProviderContext } from "../model.js"
import { backupReader, backupRobot, mebibytes, registryAccounts } from "../schema.js"
import type { Addon, DockerPlatform, Limits } from "../schema.js"

/**
 * The docker providers: the `docker` platform (the host's own daemon, adopted as it runs, or a rootless daemon of its own installed as a
 * systemd unit with its socket, data-root and caps), and the addons that run on one: `stacks` (swarm stacks adopted, never redeployed),
 * `registry` (a zot swarm stack whose accounts are generated on the host) and `runner` (a GitHub Actions runner plus BuildKit as plain capped
 * containers of a non-swarm daemon, so CI never holds the swarm daemon's socket).
 */

const q = shellQuote
const sha12 = (text: string): string => createHash("sha256").update(text).digest("hex").slice(0, 12)
const cpuQuota = (cpus: number): string => `${String(Math.round(cpus * 100))}%`
const memoryBytes = (memory: string): number => mebibytes(memory) * 1048576

const usageOf = (stats: ProviderContext["observed"]["stats"], prefix: string): { cpuPercent: number; memoryMib: number } | null => {
    const rows = Object.entries(stats).filter(([name]) => name.startsWith(prefix))
    if (rows.length === 0) return null
    return rows.reduce((sum, [, row]) => ({ cpuPercent: sum.cpuPercent + row.cpuPercent, memoryMib: sum.memoryMib + row.memoryMib }), { cpuPercent: 0, memoryMib: 0 })
}

/** The account file folder of a registry: beside its data, never inside the storage root zot serves. */
export const accountsDir = (addon: Addon): string => `${addon.data ?? "/srv/registry"}.accounts`

// ---------------------------------------------------------------------------------------------------------------- the docker platform

/** The systemd unit of a rootless daemon of its own: its socket (a link to the runtime folder the user owns), data-root and caps. */
export const daemonUnitFile = (name: string, platform: DockerPlatform): string => {
    const runtime = `/run/${name}`
    return [
        "[Unit]",
        `Description=${name}: a rootless Docker daemon of its own (starci host platform; never a swarm, never the host daemon)`,
        "After=network-online.target",
        "Wants=network-online.target",
        "",
        "[Service]",
        "Type=simple",
        `User=${name}`,
        `Environment=XDG_RUNTIME_DIR=${runtime}`,
        `Environment=HOME=/var/lib/${name}`,
        "Environment=PATH=/usr/bin:/usr/sbin:/bin:/sbin",
        `RuntimeDirectory=${name}`,
        "RuntimeDirectoryMode=0700",
        `ExecStart=/usr/bin/dockerd-rootless.sh --host unix://${runtime}/docker.sock --data-root ${platform.dataRoot ?? `/srv/${name}`} --exec-root ${runtime}/exec --exec-opt native.cgroupdriver=cgroupfs`,
        "Delegate=yes",
        "KillMode=mixed",
        "Restart=always",
        "RestartSec=5",
        "TasksMax=infinity",
        ...(platform.limits === undefined ? [] : [`CPUQuota=${cpuQuota(platform.limits.cpus)}`, `MemoryMax=${String(memoryBytes(platform.limits.memory))}`, `MemoryHigh=${String(Math.floor(memoryBytes(platform.limits.memory) * 0.9))}`]),
        "",
        "[Install]",
        "WantedBy=multi-user.target",
        "",
    ].join("\n")
}

const daemonSteps = (name: string, platform: DockerPlatform): ApplyStep[] => {
    const unit = daemonUnit(name, platform)
    const dataRoot = platform.dataRoot ?? `/srv/${name}`
    const socket = platform.socket ?? `/run/${name}.sock`
    const script = [
        "set -euo pipefail",
        // Prerequisites are checked, never installed here: rootless Docker comes with the engine's docker-ce-rootless-extras.
        "command -v dockerd-rootless.sh >/dev/null || { echo 'HOST_DOCKER_ROOTLESS_MISSING: dockerd-rootless.sh is not installed (docker-ce-rootless-extras)'; exit 3; }",
        "command -v newuidmap >/dev/null || { echo 'HOST_DOCKER_ROOTLESS_MISSING: newuidmap is not installed (shadow-utils / uidmap)'; exit 3; }",
        `id -u ${q(name)} >/dev/null 2>&1 || useradd --system --create-home --home-dir /var/lib/${name} --shell /usr/sbin/nologin ${q(name)}`,
        // The user is never in the docker, wheel or sudo group: it owns its daemon and nothing of the host's.
        `for g in docker wheel sudo; do gpasswd -d ${q(name)} "$g" >/dev/null 2>&1 || true; done`,
        `grep -q "^${name}:" /etc/subuid || usermod --add-subuids 400000-465535 ${q(name)}`,
        `grep -q "^${name}:" /etc/subgid || usermod --add-subgids 400000-465535 ${q(name)}`,
        `install -d -m 0750 -o ${q(name)} -g ${q(name)} ${q(dataRoot)}`,
        `cat > /etc/systemd/system/${unit}.new <<'STARCI_UNIT'`,
        daemonUnitFile(name, platform).trimEnd(),
        "STARCI_UNIT",
        `if cmp -s /etc/systemd/system/${unit}.new /etc/systemd/system/${unit}; then rm /etc/systemd/system/${unit}.new; echo unchanged; else mv /etc/systemd/system/${unit}.new /etc/systemd/system/${unit}; echo changed; fi`,
        // The declared socket is a link to the socket in the runtime folder the user owns (a rootless daemon cannot write /run itself).
        `printf 'L+ %s - - - - %s\\n' ${q(socket)} ${q(`/run/${name}/docker.sock`)} > /etc/tmpfiles.d/${name}.conf`,
        `systemd-tmpfiles --create /etc/tmpfiles.d/${name}.conf`,
        "systemctl daemon-reload",
        `systemctl enable ${q(unit)} >/dev/null`,
        `systemctl restart ${q(unit)}`,
        `for i in $(seq 1 30); do DOCKER_HOST=unix://${socket} docker info >/dev/null 2>&1 && break; sleep 2; done`,
        `DOCKER_HOST=unix://${socket} docker info --format 'up {{.ServerVersion}} rootless={{range .SecurityOptions}}{{.}} {{end}}'`,
    ].join("\n")
    return [{ id: `platform.${name}.daemon`, summary: `install the rootless daemon ${unit}: socket ${socket}, data-root ${dataRoot}${platform.limits === undefined ? "" : `, capped at ${String(platform.limits.cpus)} CPUs and ${platform.limits.memory}`}`, root: true, script }]
}

const daemonOf = (context: ProviderContext, name: string): ObservedDaemon | undefined => context.observed.daemons.find((entry) => entry.platform === name)

export const dockerPlatform: PlatformProvider<DockerPlatform> = {
    kind: "docker",
    plan: (name, platform, context) => {
        const subject = `platform ${name} (docker${platform.swarm ? ", swarm" : ""}${platform.socket === undefined ? ", the host's daemon" : `, ${platform.socket}`})`
        const { observed } = context
        if (platform.socket === undefined) {
            if (observed.dockerVersion === "") return { subject, action: "blocked", detail: ["the host's docker daemon did not answer this login (is it in the docker group?)"], steps: [] }
            const active = observed.swarm === "active"
            if (active !== platform.swarm) return { subject, action: "blocked", detail: [`the daemon's swarm is ${observed.swarm}, the file says swarm: ${String(platform.swarm)}; the host's daemon is adopted as it runs (starci vps swarm init makes a swarm)`], steps: [] }
            return unchanged(subject, `docker ${observed.dockerVersion}, swarm ${observed.swarm} (adopted)`)
        }
        const seen = daemonOf(context, name)
        const unitName = daemonUnit(name, platform)
        if (seen?.unit.load !== "loaded") return { subject, action: "create", ...(platform.limits === undefined ? {} : { memoryMib: mebibytes(platform.limits.memory) }), detail: [`no unit ${unitName}: install a rootless daemon, socket ${platform.socket}, data-root ${platform.dataRoot ?? ""}`], steps: daemonSteps(name, platform) }
        const detail: string[] = [`${unitName} ${seen.unit.active}, socket ${seen.socket ? "present" : "absent"}, ${seen.reachable ? "answers" : "does not answer"}`]
        const drift: string[] = []
        if (platform.limits !== undefined) {
            const wantMem = String(memoryBytes(platform.limits.memory))
            const wantCpu = `${String(platform.limits.cpus)}s`
            if (seen.unit.memoryMax !== wantMem) drift.push(`MemoryMax ${seen.unit.memoryMax} -> ${wantMem}`)
            if (seen.unit.cpuQuota !== wantCpu) drift.push(`CPUQuota ${seen.unit.cpuQuota} -> ${wantCpu}`)
        }
        // Rootless with no login session has no user.slice for the systemd driver to put a container in ("user-N.slice/cgroup.controllers: no such file"); the unit is delegated its own cgroup, so the cgroupfs driver is used.
        if (seen.reachable && seen.cgroupDriver !== "" && seen.cgroupDriver !== "cgroupfs") drift.push(`cgroup driver ${seen.cgroupDriver} -> cgroupfs`)
        if (seen.unit.active !== "active" || !seen.socket || !seen.reachable || drift.length > 0) return { subject, action: "update", detail: [...detail, ...drift], steps: daemonSteps(name, platform) }
        return unchanged(subject, ...detail)
    },
    status: (name, platform, context) => {
        const subject = `platform ${name}`
        if (platform.socket === undefined) return { subject, up: context.observed.dockerVersion !== "", detail: `docker ${context.observed.dockerVersion || "unreachable"}, swarm ${context.observed.swarm}`, usage: null, limits: platform.limits ?? null }
        const seen = daemonOf(context, name)
        const usage = seen === undefined ? null : Object.values(seen.stats).reduce((sum, row) => ({ cpuPercent: sum.cpuPercent + row.cpuPercent, memoryMib: sum.memoryMib + row.memoryMib }), { cpuPercent: 0, memoryMib: 0 })
        return { subject, up: seen?.reachable ?? false, detail: seen === undefined ? "not installed" : `${daemonUnit(name, platform)} ${seen.unit.active}`, usage, limits: platform.limits ?? null }
    },
}

// ---------------------------------------------------------------------------------------------------------------- stacks (adopted)

export const stacksAddon: AddonProvider = {
    kind: "stacks",
    plan: (addon, context) => {
        const subject = `addon ${addon.name} (stacks on ${addon.on}, adopt only)`
        const detail: string[] = []
        const missing: string[] = []
        for (const stack of addon.stacks ?? []) {
            const services = context.observed.services.filter((service) => service.stack === stack)
            if (!context.observed.stacks.includes(stack)) missing.push(stack)
            else detail.push(`${stack}: adopted, ${String(services.filter((service) => service.running >= service.desired).length)}/${String(services.length)} services at their replicas`)
        }
        if (addon.expose !== undefined && context.config.edge !== undefined) {
            const [service = ""] = addon.expose.split(":")
            const target = context.observed.services.find((entry) => entry.name === `${addon.stacks?.[0] ?? ""}_${service}`)
            if (target === undefined) missing.push(`${addon.stacks?.[0] ?? ""}_${service} (expose)`)
            else if (!target.networks.includes(context.config.edge.network)) return { subject, action: "blocked", detail: [...detail, `${target.name} is not on the edge network ${context.config.edge.network}; an adopted stack is never changed: its owner attaches it`], steps: [] }
        }
        if (missing.length > 0) return { subject, action: "blocked", detail: [...detail, `not running: ${missing.join(", ")}; an adopted stack is deployed by its owner's verb (starci app stack deploy, starci vps monitor up), never by host apply`], steps: [] }
        return unchanged(subject, ...detail)
    },
    status: (addon, context) => {
        const services = context.observed.services.filter((service) => (addon.stacks ?? []).includes(service.stack))
        const down = services.filter((service) => service.running < service.desired)
        const present = (addon.stacks ?? []).filter((stack) => context.observed.stacks.includes(stack))
        const usage = (addon.stacks ?? []).map((stack) => usageOf(context.observed.stats, `${stack}_`)).reduce<{ cpuPercent: number; memoryMib: number } | null>((sum, row) => (row === null ? sum : { cpuPercent: (sum?.cpuPercent ?? 0) + row.cpuPercent, memoryMib: (sum?.memoryMib ?? 0) + row.memoryMib }), null)
        return {
            subject: `addon ${addon.name}`,
            up: present.length === (addon.stacks ?? []).length && down.length === 0,
            detail: `${String(present.length)}/${String((addon.stacks ?? []).length)} stacks, ${String(services.length - down.length)}/${String(services.length)} services at replicas${down.length === 0 ? "" : ` (below: ${down.map((service) => `${service.name} ${String(service.running)}/${String(service.desired)}`).join(", ")})`}`,
            usage,
            limits: addon.limits ?? null,
        }
    },
}

// ---------------------------------------------------------------------------------------------------------------- registry (zot)

/** zot's config: htpasswd auth from a swarm secret; the first declared account pushes everywhere and the others pull everywhere;
 * each namespace's robots reach only <namespace>/** (push and pull), so an app's pull token never reads another app's images. */
export const zotConfig = (addon: Addon): string => {
    const [pusher, ...pullers] = addon.accounts ?? []
    const everywhere = [...(pusher === undefined ? [] : [{ users: [pusher], actions: ["read", "create", "update", "delete"] }]), ...(pullers.length === 0 ? [] : [{ users: pullers, actions: ["read"] }])]
    const namespaced = Object.fromEntries((addon.namespaces ?? []).map((ns) => [`${ns}/**`, { policies: [...everywhere, { users: [`${ns}-push`], actions: ["read", "create", "update", "delete"] }, { users: [`${ns}-pull`], actions: ["read"] }], defaultPolicy: [] }]))
    // zot judges a repository by its longest matching pattern, so the namespace's own push and pull robots hold no grant on its backups.
    const backups = Object.fromEntries(
        (addon.backups ?? []).map((backup) => [
            `${backup.namespace}/${backup.repository}`,
            { policies: [...(pusher === undefined ? [] : [{ users: [pusher], actions: ["read", "create", "update", "delete"] }]), { users: [backupRobot(backup.namespace)], actions: ["read", "create"] }, { users: [backupReader(backup.namespace)], actions: ["read"] }], defaultPolicy: [] },
        ]),
    )
    // Retention names the backup repositories only: a repository no policy names keeps every tag.
    const retention =
        addon.backups === undefined
            ? {}
            : {
                  retention: {
                      policies: addon.backups.map((backup) => ({
                          repositories: [`${backup.namespace}/${backup.repository}`],
                          deleteReferrers: true,
                          deleteUntagged: true,
                          keepTags: [{ patterns: [".*"], pushedWithin: `${String(backup.keepDays * 24)}h`, mostRecentlyPushedCount: backup.keepLast }],
                      })),
                  },
              }
    return `${JSON.stringify(
        {
            distSpecVersion: "1.1.1",
            storage: { rootDirectory: "/var/lib/registry", gc: true, dedupe: true, ...retention },
            http: {
                address: "0.0.0.0",
                port: "5000",
                auth: { htpasswd: { path: "/run/secrets/htpasswd" } },
                accessControl: { repositories: { ...backups, ...namespaced, "**": { policies: everywhere, defaultPolicy: [] } } },
            },
            log: { level: "info" },
        },
        null,
        2,
    )}\n`
}

/** The registry's stack file; `${HTPASSWD_SECRET}` is filled on the host by `docker stack deploy` from the secret the step made there. */
export const registryStack = (addon: Addon, context: ProviderContext): { readonly file: string; readonly config: string; readonly configName: string; readonly render: string } => {
    const config = zotConfig(addon)
    const configName = `${addon.name}_config_${sha12(config)}`
    const network = context.config.edge?.network ?? "edge"
    const limits: Limits = addon.limits ?? { cpus: 2, memory: "2g" }
    const body = {
        version: "3.8",
        services: {
            zot: {
                image: context.images.zot,
                configs: [{ source: "zot_config", target: "/etc/zot/config.json" }],
                secrets: [{ source: "htpasswd", target: "htpasswd" }],
                volumes: [{ type: "bind", source: addon.data ?? "", target: "/var/lib/registry" }],
                networks: [network],
                deploy: { replicas: 1, resources: { limits: { cpus: String(limits.cpus), memory: `${String(mebibytes(limits.memory))}M` } }, restart_policy: { condition: "any" }, labels: { "starci.host-config.render": "RENDER" } },
            },
        },
        configs: { zot_config: { external: true, name: configName } },
        secrets: { htpasswd: { external: true, name: "${HTPASSWD_SECRET}" } },
        networks: { [network]: { external: true } },
    }
    const draft = stringify(body, { lineWidth: 0 })
    const render = sha12(draft)
    return { file: draft.replace("RENDER", render), config, configName, render }
}

// ---------------------------------------------------------------------------------------------------------------- pull mirror (zot, bearer-only)

/** Where a pull mirror's zot reads the token service's certificate and its sync credentials. */
const MIRROR_CERT = "/etc/zot/registry-token.crt"
const MIRROR_CREDENTIALS = "/run/secrets/sync-credentials"

/** The registry host a pull mirror syncs from over TLS (mirror.upstream, a domain of its source). Not the source's swarm name: `<stack>_zot`
 * has an underscore, which no image reference admits (regclient's host grammar), so zot's sync could not parse it. */
export const mirrorUpstream = (addon: Addon): string => addon.mirror?.upstream ?? ""

/** A pull mirror's zot config: Bearer auth only (the token service's certificate, its issuer and service; a token's access claim is its only
 * grant, so there is no account and no accessControl), and the sync extension copying the prefixes from the source registry on demand and every poll. */
export const mirrorConfig = (addon: Addon): string => {
    const bearer = addon.bearer
    const mirror = addon.mirror
    if (bearer === undefined || mirror === undefined) throw new Error(`${addon.name} is no pull mirror`)
    return `${JSON.stringify(
        {
            distSpecVersion: "1.1.1",
            storage: { rootDirectory: "/var/lib/registry", gc: true, dedupe: true },
            http: {
                address: "0.0.0.0",
                port: "5000",
                auth: { bearer: { realm: bearer.realm, service: bearer.service, cert: MIRROR_CERT, issuer: bearer.issuer } },
            },
            log: { level: "info" },
            extensions: {
                sync: {
                    enable: true,
                    credentialsFile: MIRROR_CREDENTIALS,
                    registries: [{ urls: [`https://${mirrorUpstream(addon)}`], onDemand: true, pollInterval: mirror.poll, tlsVerify: true, content: mirror.prefixes.map((prefix) => ({ prefix })) }],
                },
            },
        },
        null,
        2,
    )}\n`
}

/** A pull mirror's stack file; `${SYNC_SECRET}` is filled on the host by `docker stack deploy` from the secret the credentials step made there. */
export const mirrorStack = (addon: Addon, context: ProviderContext): { readonly file: string; readonly config: string; readonly configName: string; readonly render: string } => {
    const config = mirrorConfig(addon)
    const configName = `${addon.name}_config_${sha12(config)}`
    const network = context.config.edge?.network ?? "edge"
    const limits: Limits = addon.limits ?? { cpus: 2, memory: "2g" }
    const body = {
        version: "3.8",
        services: {
            zot: {
                image: context.images.zot,
                configs: [{ source: "zot_config", target: "/etc/zot/config.json" }],
                secrets: [{ source: "sync_credentials", target: "sync-credentials" }],
                volumes: [
                    { type: "bind", source: addon.data ?? "", target: "/var/lib/registry" },
                    { type: "bind", source: addon.bearer?.cert ?? "", target: MIRROR_CERT, read_only: true },
                ],
                networks: [network],
                deploy: { replicas: 1, resources: { limits: { cpus: String(limits.cpus), memory: `${String(mebibytes(limits.memory))}M` } }, restart_policy: { condition: "any" }, labels: { "starci.host-config.render": "RENDER" } },
            },
        },
        configs: { zot_config: { external: true, name: configName } },
        secrets: { sync_credentials: { external: true, name: "${SYNC_SECRET}" } },
        networks: { [network]: { external: true } },
    }
    const draft = stringify(body, { lineWidth: 0 })
    const render = sha12(draft)
    return { file: draft.replace("RENDER", render), config, configName, render }
}

const mirrorSteps = (addon: Addon, context: ProviderContext): ApplyStep[] => {
    const stack = mirrorStack(addon, context)
    const mirror = addon.mirror
    const from = context.config.addons.find((entry) => entry.name === mirror?.from)
    if (mirror === undefined || from === undefined) throw new Error(`${addon.name} is no pull mirror`)
    const own = accountsDir(addon)
    const password = `${accountsDir(from)}/${mirror.account}`
    const upstream = mirrorUpstream(addon)
    const cacheMib = mebibytes(addon.cache ?? "1Gi")
    const credentials = [
        "set -euo pipefail",
        `[ -s ${q(addon.bearer?.cert ?? "")} ] || { echo ${q(`no token certificate at ${addon.bearer?.cert ?? ""}: put the token service's public certificate there first`)} >&2; exit 1; }`,
        `[ -s ${q(password)} ] || { echo ${q(`no password file ${password}: apply ${from.name} first (it makes ${mirror.account})`)} >&2; exit 1; }`,
        `install -d -m 0755 ${q(addon.data ?? "")}`,
        `install -d -m 0700 ${q(own)}`,
        // The cache must fit: zot has no size cap of its own, so the disk under the data folder must hold the declared cache when it is made.
        `used=$(du -sm ${q(addon.data ?? "")} | cut -f1)`,
        `avail=$(df -Pm ${q(addon.data ?? "")} | awk 'NR==2 {print $4}')`,
        `[ $((avail + used)) -ge ${String(cacheMib)} ] || { echo "the disk under ${addon.data ?? ""} has $((avail + used)) MiB for a ${addon.cache ?? ""} cache" >&2; exit 1; }`,
        "umask 077",
        // The robot's password is read into the shell and written by printf (a builtin): never printed, never in an argv. Robot passwords are
        // openssl base64 with / + = removed, so they need no JSON escaping.
        `pw=$(cat ${q(password)})`,
        `printf '{"%s":{"username":"%s","password":"%s"}}\\n' ${q(upstream)} ${q(mirror.account)} "$pw" > ${q(`${own}/sync-credentials.json`)}`,
        "unset pw",
        `name=${q(`${addon.name}_sync_`)}$(sha256sum ${q(`${own}/sync-credentials.json`)} | cut -c1-12)`,
        `docker secret inspect "$name" >/dev/null 2>&1 || docker secret create "$name" - < ${q(`${own}/sync-credentials.json`)} >/dev/null`,
        `printf '%s\\n' "$name" > ${q(`${own}/secret-name`)}`,
        "echo sync credentials ready",
    ].join("\n")
    const deploy = [
        "set -euo pipefail",
        `docker config inspect ${q(stack.configName)} >/dev/null 2>&1 || docker config create ${q(stack.configName)} - >/dev/null <<'STARCI_ZOT'`,
        stack.config.trimEnd(),
        "STARCI_ZOT",
        `export SYNC_SECRET=$(cat ${q(`${own}/secret-name`)})`,
        `docker stack deploy -c - ${q(addon.name)} <<'STARCI_STACK'`,
        stack.file.trimEnd(),
        "STARCI_STACK",
    ].join("\n")
    return [
        { id: `addon.${addon.name}.credentials`, summary: `make the sync credentials of ${mirror.account} (read from ${from.name}'s root-only account file on the host) into a swarm secret; check the token certificate and the ${addon.cache ?? ""} cache fit`, root: true, script: credentials },
        { id: `addon.${addon.name}.deploy`, summary: `deploy the swarm stack ${addon.name} (zot pull mirror, bearer-only, data ${addon.data ?? ""}, capped at ${String(addon.limits?.cpus ?? 2)} CPUs and ${addon.limits?.memory ?? "2g"})`, root: true, script: deploy },
    ]
}

const mirrorPlan: AddonProvider["plan"] = (addon, context) => {
    const subject = `addon ${addon.name} (pull mirror of ${addon.mirror?.from ?? ""} on ${addon.on})`
    const stack = mirrorStack(addon, context)
    const service = context.observed.services.find((entry) => entry.name === `${addon.name}_zot`)
    if (service !== undefined) {
        const render = service.labels["starci.host-config.render"]
        if (render === stack.render && service.running >= 1) return unchanged(subject, `stack ${addon.name} at render ${render}, ${String(service.running)}/${String(service.desired)}`)
        return { subject, action: "update", detail: [render === stack.render ? `${service.name} is ${String(service.running)}/${String(service.desired)}` : `render ${render ?? "(none)"} -> ${stack.render}`], steps: mirrorSteps(addon, context) }
    }
    const detail = [
        `no stack ${addon.name}: deploy zot ${context.images.zot.split("@")[0] ?? ""}, data ${addon.data ?? ""}${context.observed.paths[addon.data ?? ""] === true ? " (exists)" : " (to create)"}, cache ${addon.cache ?? ""}`,
        `bearer only: tokens of ${addon.bearer?.realm ?? ""} (iss ${addon.bearer?.issuer ?? ""}, aud ${addon.bearer?.service ?? ""}) verified with ${addon.bearer?.cert ?? ""} (mounted read-only); no account, no basic auth`,
        `sync ${addon.mirror?.prefixes.join(", ") ?? ""} from https://${mirrorUpstream(addon)} as ${addon.mirror?.account ?? ""}, on demand and every ${addon.mirror?.poll ?? ""}`,
    ]
    return { subject, action: "create", memoryMib: mebibytes(addon.limits?.memory ?? "2g"), detail, steps: mirrorSteps(addon, context) }
}

const registrySteps = (addon: Addon, context: ProviderContext): ApplyStep[] => {
    const stack = registryStack(addon, context)
    const accounts = accountsDir(addon)
    const secretSteps = [
        "set -euo pipefail",
        `install -d -m 0755 ${q(addon.data ?? "")}`,
        `install -d -m 0700 ${q(accounts)}`,
        "umask 077",
        // An account already in htpasswd whose password is held elsewhere (a sealed member) has no file here, and none is made up for it.
        // A password is made here, on the host, once; it is never printed, never in an argv, and stays in a root-only file the owner reads.
        ...registryAccounts(addon).map((account) => `[ -s ${q(`${accounts}/${account}`)} ] || grep -q ${q(`^${account}:`)} ${q(`${accounts}/htpasswd`)} 2>/dev/null || openssl rand -base64 33 | tr -d '\\n/+=' > ${q(`${accounts}/${account}`)}`),
        `: > ${q(`${accounts}/htpasswd.new`)}`,
        // An account the registry already knows keeps its line: hashing its file again could change a password in use.
        ...registryAccounts(addon).map((account) => `grep -m1 ${q(`^${account}:`)} ${q(`${accounts}/htpasswd`)} >> ${q(`${accounts}/htpasswd.new`)} 2>/dev/null || docker run --rm -i --network none --entrypoint htpasswd ${q(context.images.htpasswd)} -niB ${q(account)} < ${q(`${accounts}/${account}`)} >> ${q(`${accounts}/htpasswd.new`)}`),
        `mv ${q(`${accounts}/htpasswd.new`)} ${q(`${accounts}/htpasswd`)}`,
        `name=${q(`${addon.name}_htpasswd_`)}$(cut -d: -f1 ${q(`${accounts}/htpasswd`)} | sha256sum | cut -c1-12)`,
        // The secret is named by the accounts it holds: the same accounts keep the secret already made (bcrypt salts differ per run).
        `docker secret inspect "$name" >/dev/null 2>&1 || docker secret create "$name" - < ${q(`${accounts}/htpasswd`)} >/dev/null`,
        `printf '%s\\n' "$name" > ${q(`${accounts}/secret-name`)}`,
        "echo accounts ready",
    ].join("\n")
    const deploy = [
        "set -euo pipefail",
        `docker config inspect ${q(stack.configName)} >/dev/null 2>&1 || docker config create ${q(stack.configName)} - >/dev/null <<'STARCI_ZOT'`,
        stack.config.trimEnd(),
        "STARCI_ZOT",
        `export HTPASSWD_SECRET=$(cat ${q(`${accounts}/secret-name`)})`,
        `docker stack deploy -c - ${q(addon.name)} <<'STARCI_STACK'`,
        stack.file.trimEnd(),
        "STARCI_STACK",
    ].join("\n")
    return [
        { id: `addon.${addon.name}.accounts`, summary: `make the accounts ${registryAccounts(addon).join(", ")} on the host (root-only files under ${accounts}) and their htpasswd swarm secret`, root: true, script: secretSteps },
        { id: `addon.${addon.name}.deploy`, summary: `deploy the swarm stack ${addon.name} (zot, data ${addon.data ?? ""}, capped at ${String(addon.limits?.cpus ?? 2)} CPUs and ${addon.limits?.memory ?? "2g"})`, root: true, script: deploy },
    ]
}

/** What the plan says of each namespace's backups. */
const backupLines = (addon: Addon): string[] =>
    (addon.backups ?? []).map((backup) => `backups ${backup.namespace}/${backup.repository}: robot ${backupRobot(backup.namespace)} reads and creates, ${backupReader(backup.namespace)} only reads, kept ${String(backup.keepDays)} days and never fewer than the ${String(backup.keepLast)} newest`)

export const registryAddon: AddonProvider = {
    kind: "registry",
    plan: (addon, context) => {
        if (addon.mirror !== undefined) return mirrorPlan(addon, context)
        const subject = `addon ${addon.name} (registry ${addon.image ?? addon.entry?.id ?? "zot"} on ${addon.on})`
        const stack = registryStack(addon, context)
        const service = context.observed.services.find((entry) => entry.name === `${addon.name}_zot`)
        if (service !== undefined) {
            const render = service.labels["starci.host-config.render"]
            if (render === stack.render && service.running >= 1) return unchanged(subject, `stack ${addon.name} at render ${render}, ${String(service.running)}/${String(service.desired)}`)
            return { subject, action: "update", detail: [render === stack.render ? `${service.name} is ${String(service.running)}/${String(service.desired)}` : `render ${render ?? "(none)"} -> ${stack.render}`, ...backupLines(addon)], steps: registrySteps(addon, context) }
        }
        // Where its domains are served today tells a move from a new registry.
        const seen = context.config.edge === undefined ? undefined : observedRoutes(context.observed.services, context.config.edge.stack)
        const elsewhere = seen === undefined ? [] : addon.domains.map((domain) => [domain, servedTarget(domain, seen)] as const).filter(([, target]) => target !== undefined)
        const detail = [
            `no stack ${addon.name}: deploy zot ${context.images.zot.split("@")[0] ?? ""}, data ${addon.data ?? ""}${context.observed.paths[addon.data ?? ""] === true ? " (exists)" : " (to create)"}, accounts ${registryAccounts(addon).join(", ")} generated on the host`,
            ...elsewhere.map(([domain, target]) => `${domain} is served by ${target ?? ""} today; the edge moves it to ${addon.name}_${addon.expose ?? "zot:5000"}`),
        ]
        if (elsewhere.length > 0) detail.push("after apply: re-push the images to the new registry (the old one is left running, undeclared, until retired by hand)")
        if (addon.namespaces !== undefined) detail.push(`namespaces ${addon.namespaces.map((ns) => `${ns}/**`).join(", ")}: robots <app>-push and <app>-pull each, made on the host`)
        detail.push(...backupLines(addon))
        for (const alias of addon.aliases ?? []) detail.push(`alias ${alias.domain}${alias.deprecated ? " (deprecated: kept until its users move to the addon's own domain, then removed)" : ""}`)
        return { subject, action: elsewhere.length > 0 ? "move" : "create", memoryMib: mebibytes(addon.limits?.memory ?? "2g"), detail, steps: registrySteps(addon, context) }
    },
    status: (addon, context) => {
        const service = context.observed.services.find((entry) => entry.name === `${addon.name}_zot`)
        return {
            subject: `addon ${addon.name}`,
            up: service === undefined ? false : service.running >= 1,
            detail: service === undefined ? `no stack ${addon.name}` : `${service.name} ${String(service.running)}/${String(service.desired)}`,
            usage: usageOf(context.observed.stats, `${addon.name}_`),
            limits: addon.limits ?? null,
        }
    },
}

// ---------------------------------------------------------------------------------------------------------------- runner + BuildKit

const runnerSlug = (repo: string): string => repo.toLowerCase().replaceAll(/[^a-z0-9]+/g, "-").replaceAll(/^-|-$/g, "")

/**
 * The `docker run` of the BuildKit container. The image is the plain (rootful-in-container) moby/buildkit, run `--privileged`: the build daemon is itself a
 * rootless docker, so that is root of a user namespace, never root of the host, and it is the isolation boundary. The rootless image cannot start here: its
 * rootlesskit asks newuidmap for a nested user namespace the rootless daemon does not allow ("write to uid_map failed: Operation not permitted"), and without
 * it a build step cannot mount (BuildKit's rootless-in-Docker notes). `$caps` is set by the step (empty where the daemon holds no per-container limits).
 */
export const buildkitRun = (addon: Addon, context: ProviderContext): string =>
    `docker run -d --name ${q(`${addon.name}-buildkit`)} --restart unless-stopped $caps --privileged -v ${q(`${addon.name}-buildkit-run`)}:/run/buildkit -v ${q(`${addon.name}-buildkit-cache`)}:/var/lib/buildkit ${q(context.images.buildkit)} --addr unix:///run/buildkit/buildkitd.sock --oci-worker-gc --oci-worker-gc-keepstorage ${String(mebibytes(addon.cache ?? "50Gi"))} >/dev/null`

/** The containers of a runner addon on its daemon: one BuildKit and `count` runners per repository, each with its caps. */
export const runnerContainers = (addon: Addon, context: ProviderContext): { readonly name: string; readonly image: string; readonly cpus: number; readonly memoryMib: number; readonly repo?: string; readonly render?: string }[] => {
    const limits: Limits = addon.limits ?? { cpus: 4, memory: "8g" }
    const per: Limits = addon.runnerLimits ?? { cpus: 2, memory: "4g" }
    const runners = (addon.repos ?? []).flatMap((repo) => Array.from({ length: addon.count ?? 1 }, (_, index) => ({ name: `${addon.name}-runner-${runnerSlug(repo)}-${String(index + 1)}`, image: context.images.runner, cpus: per.cpus, memoryMib: mebibytes(per.memory), repo })))
    return [{ name: `${addon.name}-buildkit`, image: context.images.buildkit, cpus: limits.cpus, memoryMib: mebibytes(limits.memory), render: sha12(buildkitRun(addon, context)) }, ...runners]
}

const runnerSteps = (addon: Addon, context: ProviderContext): ApplyStep[] => {
    const platform = context.config.platforms[addon.on]
    const socket = platform?.kind === "docker" ? (platform.socket ?? "/var/run/docker.sock") : "/var/run/docker.sock"
    const [buildkit, ...runners] = runnerContainers(addon, context)
    const registry = context.config.addons.find((entry) => entry.name === addon.pushTo)
    const env = `export DOCKER_HOST=unix://${socket}`
    // Whether the daemon can hold a per-container limit is read when the step runs: rootless docker on cgroup v1 (or without cgroup v2
    // delegation) refuses --cpus/--memory ("NanoCPUs can not be set"), and its systemd unit already caps the whole daemon.
    const probe = [
        "limited=1",
        `cg=$(docker info --format '{{.CgroupVersion}}' 2>/dev/null || echo 1)`,
        `rootless=$(docker info --format '{{.SecurityOptions}}' 2>/dev/null | grep -c rootless || true)`,
        `if [ "$cg" != 2 ]; then limited=0; elif [ "$rootless" != 0 ] && docker info 2>&1 | grep -qiE 'no (cpu|memory) limit'; then limited=0; fi`,
        `if [ "$limited" = 0 ]; then echo "per-container limits skipped: this daemon cannot set them (cgroup v$cg, rootless=$rootless); the daemon-level cap holds them"; fi`,
    ].join("\n")
    // A container is recreated only when its image or caps differ from the render; otherwise it is started when stopped and left alone.
    // Where the daemon holds no per-container limits, only the image is compared and no limit flag is passed ($caps stays empty).
    const ensure = (name: string, image: string, cpus: number, memoryMib: number, run: string, render?: string): string =>
        [
            `if [ "$limited" = 1 ]; then caps="--cpus ${String(cpus)} --memory ${String(memoryMib)}m"; want=${q(`${image} ${String(cpus * 1e9)} ${String(memoryMib * 1048576)}`)}; fmt='{{.Config.Image}} {{.HostConfig.NanoCpus}} {{.HostConfig.Memory}}'; else caps=""; want=${q(image)}; fmt='{{.Config.Image}}'; fi`,
            // A container whose run flags are part of its identity (BuildKit) carries a label of them: a changed render replaces it.
            ...(render === undefined ? [] : [`want="$want "${q(render)}; fmt="$fmt "'{{index .Config.Labels "starci.host-config.render"}}'`]),
            `have=$(docker inspect ${q(name)} --format "$fmt" 2>/dev/null || true)`,
            `if [ "$have" != "$want" ]; then docker rm -f ${q(name)} >/dev/null 2>&1 || true; ${run}; echo "${name} changed"; else docker start ${q(name)} >/dev/null; echo "${name} unchanged"; fi`,
        ].join("\n")
    const steps: ApplyStep[] = []
    if (buildkit !== undefined) {
        steps.push({
            id: `addon.${addon.name}.buildkit`,
            summary: `run BuildKit ${buildkit.name} on ${addon.on}, capped at ${String(buildkit.cpus)} CPUs and ${String(buildkit.memoryMib)} MiB, cache kept under ${addon.cache ?? "50Gi"}`,
            // the build daemon's socket is root's (rootless daemon under its own unit), so the step runs through sudo
            root: true,
            script: [
                "set -euo pipefail",
                env,
                probe,
                `docker volume create ${q(`${addon.name}-buildkit-run`)} >/dev/null`,
                `docker volume create ${q(`${addon.name}-buildkit-cache`)} >/dev/null`,
                ensure(
                    buildkit.name,
                    buildkit.image,
                    buildkit.cpus,
                    buildkit.memoryMib,
                    buildkitRun(addon, context).replace("docker run -d ", `docker run -d --label starci.host-config.render=${buildkit.render ?? ""} `),
                    buildkit.render,
                ),
            ].join("\n"),
        })
    }
    for (const runner of runners) {
        const state = `${runner.name}-state`
        const labels = (addon.labels ?? []).join(",")
        steps.push({
            id: `addon.${addon.name}.${runner.name}`,
            summary: `register and run ${runner.name} for ${runner.repo ?? ""} (labels ${labels || "none"}), capped at ${String(runner.cpus)} CPUs and ${String(runner.memoryMib)} MiB, building through ${buildkit?.name ?? ""}`,
            root: true,
            inputs: [{ env: "RUNNER_TOKEN", from: { kind: "gh-runner-token", repo: runner.repo ?? "" } }],
            script: [
                "set -euo pipefail",
                env,
                probe,
                `docker volume create ${q(state)} >/dev/null`,
                // Registered once: the token is read from this script's environment by name (-e RUNNER_TOKEN), never written in an argv.
                `if ! docker run --rm -v ${q(state)}:/state --entrypoint sh ${q(runner.image)} -c 'test -s /state/.runner' >/dev/null 2>&1; then`,
                `  docker run --rm --user 0 -e RUNNER_TOKEN -e RUNNER_ALLOW_RUNASROOT=1 -v ${q(state)}:/state --entrypoint bash ${q(runner.image)} -c ${q(`cd /home/runner && ./config.sh --unattended --url https://github.com/${runner.repo ?? ""} --token "$RUNNER_TOKEN" --name ${runner.name} --labels ${labels || "self-hosted"} --replace --disableupdate >/dev/null && cp -a .runner .credentials .credentials_rsaparams /state/`)}`,
                "fi",
                ensure(
                    runner.name,
                    runner.image,
                    runner.cpus,
                    runner.memoryMib,
                    `docker run -d --name ${q(runner.name)} --restart unless-stopped --user 0 -e RUNNER_ALLOW_RUNASROOT=1 -e BUILDKIT_HOST=unix:///run/buildkit/buildkitd.sock${registry === undefined ? "" : ` -e STARCI_REGISTRY=${q(registry.domains[0] ?? "")}`} $caps -v ${q(state)}:/state -v ${q(`${addon.name}-buildkit-run`)}:/run/buildkit --entrypoint bash ${q(runner.image)} -c ${q("cd /home/runner && cp -a /state/.runner /state/.credentials /state/.credentials_rsaparams . && exec ./run.sh")} >/dev/null`,
                ),
            ].join("\n"),
        })
    }
    return steps
}

export const runnerAddon: AddonProvider = {
    kind: "runner",
    plan: (addon, context) => {
        const subject = `addon ${addon.name} (runner ${addon.runner ?? ""} + BuildKit on ${addon.on})`
        const platform = context.config.platforms[addon.on]
        const seen = daemonOf(context, addon.on)
        const want = runnerContainers(addon, context)
        const shared = platform?.kind === "docker" && platform.socket === undefined
        const head = shared ? ["on the host's own daemon: its jobs could reach every container of it; declare a daemon of its own (socket:) for CI"] : []
        if (!seen?.reachable) return { subject, action: "create", detail: [...head, `${addon.on} is not up yet; after it: ${want.map((entry) => entry.name).join(", ")}`], steps: runnerSteps(addon, context) }
        const detail: string[] = [...head]
        // Rootless docker on cgroup v1 holds no per-container limits: the daemon-level cap holds them, so caps are not compared.
        const perContainer = seen.perContainerLimits
        if (!perContainer) detail.push(`${addon.on} cannot set per-container CPU and memory limits (cgroup v${seen.cgroup === "" ? "?" : seen.cgroup}, no delegated controllers): the daemon-level cap holds them`)
        let changed = false
        for (const entry of want) {
            const have = seen.containers.find((container) => container.name === entry.name)
            if (have === undefined) {
                changed = true
                detail.push(`${entry.name}: add (${String(entry.cpus)} CPUs, ${String(entry.memoryMib)} MiB)`)
            } else if (have.image !== entry.image || (entry.render !== undefined && have.render !== entry.render) || (perContainer && (Math.abs(have.cpus - entry.cpus) > 0.001 || Math.abs(have.memory - entry.memoryMib) > 1)) || have.state !== "running") {
                changed = true
                detail.push(`${entry.name}: ${have.state}, ${have.image === entry.image ? "" : "image differs, "}${entry.render !== undefined && have.render !== entry.render ? "run flags differ, " : ""}${perContainer ? `caps ${String(have.cpus)}/${String(Math.round(have.memory))} MiB -> ${String(entry.cpus)}/${String(entry.memoryMib)} MiB` : "no per-container caps on this daemon"}`)
            } else detail.push(`${entry.name}: running`)
        }
        const total = want.reduce((sum, entry) => ({ cpus: sum.cpus + entry.cpus, memoryMib: sum.memoryMib + entry.memoryMib }), { cpus: 0, memoryMib: 0 })
        if (platform?.kind === "docker" && platform.limits !== undefined && (total.cpus > platform.limits.cpus || total.memoryMib > mebibytes(platform.limits.memory))) {
            detail.push(`the containers ask ${String(total.cpus)} CPUs and ${String(total.memoryMib)} MiB, over ${addon.on}'s ${String(platform.limits.cpus)} CPUs and ${platform.limits.memory}: the daemon's cap holds them all, so jobs slow, never break the host`)
        }
        return changed ? { subject, action: seen.containers.some((container) => want.some((entry) => entry.name === container.name)) ? "update" : "create", detail, steps: runnerSteps(addon, context) } : unchanged(subject, ...detail)
    },
    status: (addon, context) => {
        const seen = daemonOf(context, addon.on)
        const want = runnerContainers(addon, context)
        const running = want.filter((entry) => seen?.containers.find((container) => container.name === entry.name)?.state === "running")
        const rows = Object.entries(seen?.stats ?? {}).filter(([name]) => name.startsWith(`${addon.name}-`))
        return {
            subject: `addon ${addon.name}`,
            up: seen === undefined ? false : running.length === want.length,
            detail: `${String(running.length)}/${String(want.length)} containers running on ${addon.on}`,
            usage: rows.length === 0 ? null : rows.reduce((sum, [, row]) => ({ cpuPercent: sum.cpuPercent + row.cpuPercent, memoryMib: sum.memoryMib + row.memoryMib }), { cpuPercent: 0, memoryMib: 0 }),
            limits: addon.limits ?? null,
        }
    },
}
