import { captureTool } from "../../shared/exec.js"
import { sealedPaths } from "./providers/catalog.js"
import { ssoPaths } from "./sso.js"
import { Refusal } from "../../shared/errors.js"
import { redactSecrets } from "../../shared/secrets.js"
import { shellQuote } from "../infra/ssh.js"
import type { DockerPlatform, HostConfig, K3sPlatform, LibvirtPlatform } from "./schema.js"

/**
 * What a host runs, read in ONE read-only ssh session as the host file's login (an ssh alias of this machine's ssh config, its key never read
 * here). The script lists names, states, sizes and labels; it reads no secret value (a swarm secret is listed by name only, a file of the
 * firewall is the rules file, never a key) and changes nothing. Every section is `@@<name>` then its lines, parsed by `readObserved`.
 */

/** One swarm service: its stack, replicas, image, labels and container args (the edge reads its socat target there). */
export interface ObservedService {
    readonly name: string
    readonly stack: string
    readonly running: number
    readonly desired: number
    readonly image: string
    readonly labels: Readonly<Record<string, string>>
    readonly args: readonly string[]
    readonly networks: readonly string[]
    /** Its resource limits (0 when none). */
    readonly limits: { readonly cpus: number; readonly memoryMib: number }
}

/** A libvirt VM as its qemu process shows it to an unprivileged login: name, vCPUs, memory, MACs and the bridges they sit on. */
export interface ObservedVm {
    readonly name: string
    readonly cpus: number
    readonly memoryMib: number
    readonly bridges: readonly string[]
    readonly cpuPercent: number
    readonly rssMib: number
}

/** A daemon of its own (a docker platform with a socket): its unit, its socket and the containers it runs. */
export interface ObservedDaemon {
    readonly platform: string
    /** LoadState, ActiveState, MemoryMax (bytes or infinity) and CPUQuotaPerSecUSec (`12s` for 12 CPUs) of its unit. */
    readonly unit: { readonly load: string; readonly active: string; readonly memoryMax: string; readonly cpuQuota: string }
    readonly socket: boolean
    readonly reachable: boolean
    /** The daemon's cgroup version (`1` or `2`) as `docker info` reports it; empty when unknown. Rootless on `1` holds no per-container limits. */
    readonly cgroup: string
    /** The cgroup driver (`systemd` or `cgroupfs`) `docker info` reports; a rootless daemon with no user session needs `cgroupfs`. */
    readonly cgroupDriver: string
    /** False when the daemon cannot set per-container CPU and memory limits (cgroup v1, or no delegated controllers: `docker info` warns "No cpu cfs quota support"). */
    readonly perContainerLimits: boolean
    readonly containers: readonly { readonly name: string; readonly image: string; readonly state: string; readonly cpus: number; readonly memory: number; readonly render?: string }[]
    readonly stats: Readonly<Record<string, { readonly cpuPercent: number; readonly memoryMib: number }>>
}

/** The workloads of a k3s cluster: `<namespace>/<kind>/<name>` with ready and wanted replicas. */
export interface ObservedK3s {
    readonly platform: string
    readonly ingress: number | null
    readonly reached: boolean
    readonly workloads: readonly { readonly namespace: string; readonly kind: string; readonly name: string; readonly ready: number; readonly wanted: number }[]
    /** The HelmChart objects of the cluster's Helm controller (kube-system): name, chart version and the render a catalog addon stamped. */
    readonly charts: readonly { readonly name: string; readonly version: string; readonly render: string }[]
}

/** Everything one read of the host returns. */
export interface Observed {
    readonly login: string
    readonly swarm: string
    readonly dockerVersion: string
    readonly stacks: readonly string[]
    readonly services: readonly ObservedService[]
    readonly secrets: readonly string[]
    readonly configs: readonly string[]
    readonly networks: readonly string[]
    readonly stats: Readonly<Record<string, { readonly cpuPercent: number; readonly memoryMib: number }>>
    readonly vms: readonly ObservedVm[]
    readonly bridges: Readonly<Record<string, string>>
    readonly firewall: { readonly readable: boolean; readonly rules: readonly string[]; readonly unitEnabled: string }
    readonly daemons: readonly ObservedDaemon[]
    readonly k3s: readonly ObservedK3s[]
    readonly paths: Readonly<Record<string, boolean>>
    /** The host's memory in MiB: total and available now. */
    readonly memory: { readonly totalMib: number; readonly availableMib: number }
}

const dockerOf = (config: HostConfig): [string, DockerPlatform][] => Object.entries(config.platforms).filter((entry): entry is [string, DockerPlatform] => entry[1].kind === "docker")
const k3sOf = (config: HostConfig): [string, K3sPlatform][] => Object.entries(config.platforms).filter((entry): entry is [string, K3sPlatform] => entry[1].kind === "k3s")
const libvirtOf = (config: HostConfig): [string, LibvirtPlatform][] => Object.entries(config.platforms).filter((entry): entry is [string, LibvirtPlatform] => entry[1].kind === "libvirt")

/** The unit of a daemon of its own: declared, else `<platform>.service`. */
export const daemonUnit = (platformName: string, platform: DockerPlatform): string => platform.unit ?? `${platformName}.service`

/** The paths whose existence the plan judges (a registry's data folder, a daemon's data-root). */
const pathsOf = (config: HostConfig): string[] => [
    ...config.addons.flatMap((addon) => (addon.data === undefined ? [] : [addon.data])),
    ...dockerOf(config).flatMap(([, p]) => (p.dataRoot === undefined ? [] : [p.dataRoot])),
    // The owner's sealed inputs of catalog addons: their existence only (through sudo -n when the folder is root's), never their content.
    ...sealedPaths(config),
    // The Keycloak admin seal and the realm marker of a host that picked Keycloak (sso.ts): existence only.
    ...ssoPaths(config),
]

/** The read-only probe script of a host file. */
export const probeScript = (config: HostConfig, withStats: boolean): string => {
    const q = shellQuote
    const lines: string[] = [
        "set +e",
        "echo @@login; id -un",
        "echo @@memory; awk '/^MemTotal:/{t=$2} /^MemAvailable:/{a=$2} END{print int(t/1024), int(a/1024)}' /proc/meminfo",
        "echo @@docker; docker info --format '{{.Swarm.LocalNodeState}} {{.ServerVersion}}' 2>/dev/null",
        "echo @@stacks; docker stack ls --format '{{.Name}}' 2>/dev/null",
        // One line per service: its json spec bits the plan reads (labels and args of the edge, networks of an exposed service).
        "echo @@services",
        "for s in $(docker service ls -q 2>/dev/null); do docker service inspect \"$s\" --format '{{json .Spec.Name}}\t{{json .Spec.Labels}}\t{{json .Spec.TaskTemplate.ContainerSpec.Args}}\t{{json .Spec.TaskTemplate.Networks}}\t{{json .Spec.TaskTemplate.ContainerSpec.Image}}\t{{json .Spec.TaskTemplate.Resources.Limits}}' 2>/dev/null; done",
        "echo @@replicas; docker service ls --format '{{.Name}}\t{{.Replicas}}' 2>/dev/null",
        "echo @@networks; docker network ls --format '{{.ID}}\t{{.Name}}' 2>/dev/null",
        // Names only: a secret's value is never readable through the API, and none is asked for.
        "echo @@secrets; docker secret ls --format '{{.Name}}' 2>/dev/null",
        "echo @@configs; docker config ls --format '{{.Name}}' 2>/dev/null",
        "echo @@vms",
        "for p in $(pgrep -f 'qemu.*-name guest=' 2>/dev/null); do a=$(tr '\\0' '\\n' < /proc/$p/cmdline 2>/dev/null); n=$(printf '%s\\n' \"$a\" | grep -oE '^guest=[^,]+' | head -1 | cut -d= -f2); m=$(printf '%s\\n' \"$a\" | grep -A1 -x -- '-m' | tail -1 | grep -oE '[0-9]+' | head -1); c=$(printf '%s\\n' \"$a\" | grep -A1 -x -- '-smp' | tail -1 | cut -d, -f1); macs=$(printf '%s\\n' \"$a\" | grep -oE 'mac=52:54:00:[0-9a-f:]{8}' | cut -d= -f2 | tr '\\n' ' '); u=$(ps -o %cpu=,rss= -p $p 2>/dev/null); printf '%s\\t%s\\t%s\\t%s\\t%s\\n' \"$n\" \"$c\" \"$m\" \"$macs\" \"$u\"; done",
        "echo @@links; for l in /sys/class/net/*; do [ -e \"$l/master\" ] && printf '%s\\t%s\\n' \"$(cat $l/address)\" \"$(basename $(readlink $l/master))\"; done 2>/dev/null",
        "echo @@bridges; ip -br -4 addr 2>/dev/null | awk '{print $1\"\\t\"$3}'",
    ]
    for (const [, lv] of libvirtOf(config)) {
        lines.push(`echo @@firewall; if [ -r ${q(lv.firewall.rules)} ]; then echo readable; cat ${q(lv.firewall.rules)}; else echo unreadable; fi`)
        lines.push(`echo @@fwunit; systemctl is-enabled ${q(lv.firewall.unit)} 2>/dev/null || true`)
    }
    for (const [name, p] of dockerOf(config)) {
        if (p.socket === undefined) continue
        const unit = daemonUnit(name, p)
        lines.push(
            `echo @@daemon ${name}; systemctl show ${q(unit)} -p LoadState -p ActiveState -p MemoryMax -p CPUQuotaPerSecUSec 2>/dev/null | tr '\\n' ' '; echo; test -S ${q(p.socket)} && echo socket || echo nosocket`,
            `DOCKER_HOST=unix://${p.socket} docker info --format 'reach {{.ServerVersion}}' 2>/dev/null || echo unreach`,
            `DOCKER_HOST=unix://${p.socket} docker info --format 'cgroup {{.CgroupVersion}} {{.CgroupDriver}}' 2>/dev/null || true`,
            `DOCKER_HOST=unix://${p.socket} docker info 2>&1 | grep -q 'No cpu cfs quota support' && echo nolimits || true`,
            `DOCKER_HOST=unix://${p.socket} docker ps -a --format '{{.Names}}\t{{.Image}}\t{{.State}}\t{{.Label "starci.host-config.render"}}' 2>/dev/null | sed 's/^/ctr\t/'`,
            `for c in $(DOCKER_HOST=unix://${p.socket} docker ps -aq 2>/dev/null); do DOCKER_HOST=unix://${p.socket} docker inspect $c --format 'cap\t{{.Name}}\t{{.HostConfig.NanoCpus}}\t{{.HostConfig.Memory}}' 2>/dev/null; done`,
        )
        if (withStats) lines.push(`DOCKER_HOST=unix://${p.socket} docker stats --no-stream --format 'stat\t{{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}' 2>/dev/null`)
    }
    for (const [name, k] of k3sOf(config)) {
        const ip = k.vm?.ip ?? "127.0.0.1"
        lines.push(`echo @@k3s ${name}; curl -s -o /dev/null -w 'ingress %{http_code}\\n' --max-time 5 http://${ip}:${String(k.ingressPort)}/ 2>/dev/null || echo 'ingress 000'`)
        const kubectl = "kubectl get deploy,statefulset,daemonset -A --no-headers -o custom-columns=NS:.metadata.namespace,K:.kind,N:.metadata.name,R:.status.readyReplicas,W:.status.replicas,D:.status.numberReady,DW:.status.desiredNumberScheduled; kubectl get helmcharts.helm.cattle.io -n kube-system --no-headers -o custom-columns=N:.metadata.name,V:.spec.version,'R:.metadata.annotations.starci\\.org/render' 2>/dev/null | sed 's/^/chart /'"
        if (k.ssh !== undefined) {
            // The key is a file on the host, used by the host's ssh; this machine never reads it.
            lines.push(`ssh -o BatchMode=yes -o ConnectTimeout=5 -o StrictHostKeyChecking=accept-new -i ${k.ssh.key.replace(/^~\//, "$HOME/")} ${q(`${k.ssh.user}@${ip}`)} ${q(`KUBECONFIG=$HOME/.kube/config ${kubectl}`)} </dev/null 2>/dev/null | sed 's/^/wl /' || echo unreached`)
        } else if (k.vm === undefined) {
            lines.push(`${kubectl} 2>/dev/null | sed 's/^/wl /' || echo unreached`)
        }
    }
    lines.push("echo @@paths")
    for (const path of pathsOf(config)) lines.push(`{ test -e ${q(path)} || sudo -n test -e ${q(path)} 2>/dev/null; } && printf 'yes\\t%s\\n' ${q(path)} || printf 'no\\t%s\\n' ${q(path)}`)
    if (withStats) lines.push("echo @@stats; docker stats --no-stream --format '{{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}' 2>/dev/null")
    lines.push("echo @@end")
    return `${lines.join("\n")}\n`
}

const sections = (stdout: string): Map<string, string[]> => {
    const out = new Map<string, string[]>()
    let current: string[] | undefined
    for (const line of stdout.replaceAll("\r", "").split("\n")) {
        if (line.startsWith("@@")) {
            current = []
            out.set(line.slice(2).trim(), current)
        } else if (current !== undefined && line.trim() !== "") current.push(line)
    }
    return out
}

const json = <T>(text: string | undefined, fallback: T): T => {
    try {
        return (JSON.parse(text ?? "") as T | null) ?? fallback
    } catch {
        return fallback
    }
}

/** `12.5MiB / 256MiB` or `1.2GiB` to MiB. */
const memMib = (text: string): number => {
    const match = /([0-9.]+)\s*(B|KiB|MiB|GiB|kB|MB|GB)/.exec(text)
    if (match === null) return 0
    const scale: Readonly<Record<string, number>> = { B: 1 / 1048576, KiB: 1 / 1024, kB: 1 / 1024, MiB: 1, MB: 1, GiB: 1024, GB: 1024 }
    return Number(match[1]) * (scale[match[2] ?? "MiB"] ?? 1)
}

const statsOf = (lines: readonly string[]): Record<string, { cpuPercent: number; memoryMib: number }> =>
    Object.fromEntries(
        lines.map((line) => line.split("\t")).filter((parts) => parts.length >= 3).map(([name, cpu, mem]) => [(name ?? "").replace(/\.[0-9]+\.[a-z0-9]{20,}$/, ""), { cpuPercent: Number.parseFloat(cpu ?? "0") || 0, memoryMib: memMib(mem ?? "") }]),
    )

/** Parses the probe's output. */
export const readObserved = (stdout: string): Observed => {
    const s = sections(stdout)
    const [swarm = "unknown", dockerVersion = ""] = (s.get("docker")?.[0] ?? "").split(" ")
    const replicas = new Map((s.get("replicas") ?? []).map((line) => line.split("\t")).map(([n, r]) => [n ?? "", r ?? ""]))
    const networkNames = new Map((s.get("networks") ?? []).map((line) => line.split("\t")).map(([id, n]) => [id ?? "", n ?? ""]))
    const services: ObservedService[] = (s.get("services") ?? []).map((line) => {
        const [nameJson, labelsJson, argsJson, networksJson, imageJson, limitsJson] = line.split("\t")
        const limits = json<{ NanoCPUs?: number; MemoryBytes?: number }>(limitsJson, {})
        const labels = json<Record<string, string>>(labelsJson, {})
        const [running = "0", desired = "0"] = (replicas.get(json(nameJson, "")) ?? "0/0").replace(/\s.*$/, "").split("/")
        const name = json(nameJson, "")
        return {
            name,
            stack: labels["com.docker.stack.namespace"] ?? "",
            running: Number(running),
            desired: Number(desired),
            image: json(imageJson, ""),
            labels,
            args: json<string[]>(argsJson, []),
            limits: { cpus: (limits.NanoCPUs ?? 0) / 1e9, memoryMib: (limits.MemoryBytes ?? 0) / 1048576 },
            networks: json<{ Target: string }[]>(networksJson, []).map((n) => networkNames.get(n.Target.slice(0, 12)) ?? networkNames.get(n.Target) ?? n.Target),
        }
    })
    const links = new Map((s.get("links") ?? []).map((line) => line.split("\t")).map(([mac, bridge]) => [(mac ?? "").slice(3), bridge ?? ""]))
    const vms: ObservedVm[] = (s.get("vms") ?? []).map((line) => {
        const [name = "", cpus = "0", mem = "0", macs = "", usage = ""] = line.split("\t")
        const [cpu = "0", rss = "0"] = usage.trim().split(/\s+/)
        return {
            name,
            cpus: Number(cpus),
            memoryMib: Number(mem),
            bridges: macs.trim().split(/\s+/).filter(Boolean).map((mac) => links.get(mac.slice(3)) ?? "?"),
            cpuPercent: Number(cpu) || 0,
            rssMib: Math.round((Number(rss) || 0) / 1024),
        }
    })
    const bridges = Object.fromEntries((s.get("bridges") ?? []).map((line) => line.split("\t")).filter(([, cidr]) => cidr !== undefined && cidr !== "").map(([dev, cidr]) => [dev ?? "", cidr ?? ""]))
    const fw = s.get("firewall") ?? []
    const daemons: ObservedDaemon[] = [...s.entries()].filter(([key]) => key.startsWith("daemon ")).map(([key, body]) => {
        const containers = body.filter((line) => line.startsWith("ctr\t")).map((line) => line.split("\t"))
        const caps = new Map(body.filter((line) => line.startsWith("cap\t")).map((line) => line.split("\t")).map(([, n, cpu, mem]) => [(n ?? "").replace(/^\//, ""), { cpus: Number(cpu) / 1e9, memory: Number(mem) / 1048576 }]))
        return {
            platform: key.slice("daemon ".length),
            unit: ((props: Map<string, string>) => ({ load: props.get("LoadState") ?? "", active: props.get("ActiveState") ?? "", memoryMax: props.get("MemoryMax") ?? "", cpuQuota: props.get("CPUQuotaPerSecUSec") ?? "" }))(
                new Map((body[0] ?? "").trim().split(/\s+/).map((pair): [string, string] => [pair.slice(0, Math.max(0, pair.indexOf("="))), pair.slice(pair.indexOf("=") + 1)])),
            ),
            socket: body[1] === "socket",
            reachable: body.some((line) => line.startsWith("reach ")),
            cgroup: (body.find((line) => line.startsWith("cgroup "))?.slice(7).trim() ?? "").split(" ")[0] ?? "",
            cgroupDriver: (body.find((line) => line.startsWith("cgroup "))?.slice(7).trim() ?? "").split(" ")[1] ?? "",
            perContainerLimits: !body.includes("nolimits") && (body.find((line) => line.startsWith("cgroup "))?.slice(7).trim() ?? "").split(" ")[0] !== "1",
            containers: containers.map(([, n = "", image = "", state = "", render = ""]) => ({ name: n, image, state, cpus: caps.get(n)?.cpus ?? 0, memory: caps.get(n)?.memory ?? 0, ...(render === "" || render === "<no value>" ? {} : { render }) })),
            stats: statsOf(body.filter((line) => line.startsWith("stat\t")).map((line) => line.slice(5))),
        }
    })
    const k3s: ObservedK3s[] = [...s.entries()].filter(([key]) => key.startsWith("k3s ")).map(([key, body]) => {
        const ingress = /ingress ([0-9]{3})/.exec(body[0] ?? "")
        const workloads = body.filter((line) => line.startsWith("wl ")).map((line) => line.slice(3).trim().split(/\s+/)).map(([namespace = "", kind = "", name = "", ready, wanted, daemonReady, daemonWanted]) => {
            const num = (v: string | undefined): number => (v === undefined || v === "<none>" ? 0 : Number(v) || 0)
            return kind === "DaemonSet" ? { namespace, kind, name, ready: num(daemonReady), wanted: num(daemonWanted) } : { namespace, kind, name, ready: num(ready), wanted: num(wanted) }
        })
        const charts = body.filter((line) => line.startsWith("wl chart ")).map((line) => line.slice("wl chart ".length).trim().split(/\s+/)).map(([name = "", version = "", render = ""]) => ({ name, version, render: render === "<none>" ? "" : render }))
        return { platform: key.slice("k3s ".length), ingress: ingress === null || ingress[1] === "000" ? null : Number(ingress[1]), reached: workloads.length > 0, workloads: workloads.filter((workload) => workload.namespace !== "chart"), charts }
    })
    return {
        login: s.get("login")?.[0] ?? "",
        memory: (([total = "0", available = "0"]) => ({ totalMib: Number(total), availableMib: Number(available) }))((s.get("memory")?.[0] ?? "").split(" ")),
        swarm,
        dockerVersion,
        stacks: s.get("stacks") ?? [],
        services,
        secrets: s.get("secrets") ?? [],
        configs: s.get("configs") ?? [],
        networks: [...networkNames.values()],
        stats: statsOf(s.get("stats") ?? []),
        vms,
        bridges,
        firewall: { readable: fw[0] === "readable", rules: fw.slice(1), unitEnabled: s.get("fwunit")?.[0] ?? "" },
        daemons,
        k3s,
        paths: Object.fromEntries((s.get("paths") ?? []).map((line) => line.split("\t")).map(([state, path]) => [path ?? "", state === "yes"])),
    }
}

/** The ssh argv of a host file's login: its alias, batch mode, no password, a connect deadline. */
export const hostSshArgv = (config: HostConfig): string[] => {
    if (config.ssh.startsWith("-")) throw new Refusal("HOST_CONFIG_INVALID", "the ssh destination must not start with a dash")
    return ["-T", "-o", "BatchMode=yes", "-o", "PasswordAuthentication=no", "-o", "ConnectTimeout=15", config.ssh, "bash -s"]
}

/** The `export NAME='value'` lines that hand a step its inputs (a value is single-quoted whole, so it is data to the shell, never a command). */
export const secretExports = (secrets: Readonly<Record<string, string>>): string[] => Object.entries(secrets).map(([key, value]) => `export ${key}='${value.replaceAll("'", String.raw`'\''`)}'`)

/**
 * Runs one script on the host over the file's ssh login, its text on stdin; the answer is redacted once more.
 * `carry: false` leaves the exports to the script itself (a root step carries them inside its own sudo stdin); the values are still scrubbed from the answer.
 */
export const runOnHost = async (config: HostConfig, script: string, cwd: string, timeoutMs: number, secrets: Readonly<Record<string, string>> = {}, carry = true): Promise<{ readonly exitCode: number; readonly stdout: string; readonly stderr: string }> => {
    const exports = carry ? secretExports(secrets) : []
    const run = await captureTool("ssh", hostSshArgv(config), cwd, { input: [...exports, script].join("\n").replaceAll("\r", ""), timeoutMs })
    const scrub = (text: string): string => Object.values(secrets).reduce((out, value) => (value.length >= 6 ? out.replaceAll(value, "[redacted]") : out), redactSecrets(text))
    return { exitCode: run.exitCode, stdout: scrub(run.stdout), stderr: scrub(run.stderr) }
}

/** Reads the host once; refuses when ssh cannot reach it. */
export const observeHost = async (config: HostConfig, cwd: string, withStats = false): Promise<Observed> => {
    const run = await runOnHost(config, probeScript(config, withStats), cwd, 120_000)
    if (!run.stdout.includes("@@end")) throw new Refusal("HOST_UNREACHED", `ssh ${config.ssh} did not answer the read (exit ${String(run.exitCode)}): ${run.stderr.split("\n").filter((line) => !/post-quantum|store now|openssh\.com\/pq/.test(line)).slice(-3).join(" ").trim() || "no output"}`)
    return readObserved(run.stdout)
}
