import { Refusal } from "../../shared/errors.js"
import type { SettingValue } from "../services/host-roles.js"
import type { Placement } from "../services/host-roles.js"
import type { ServiceState } from "../services/host-machine.js"
import { cleanScript } from "./plan.js"
import type { PlanStep } from "./plan.js"
import type { ManagedServer, VpsPolicy } from "./policy.js"
import { megabytes } from "./services.js"
import { shellQuote } from "./ssh.js"

/**
 * The GitHub Actions runners of a machine, the service `ci.gh-runners` of infra/roles.yaml, deployed by `starci host up --host <name>`
 * (contexts/harness/managed-vps.md "GitHub Actions runners"). The runners share a box with any other role because their user is never in the
 * host's docker group: each job talks to a rootless Docker of that user alone, every process of the user runs in its systemd slice under the caps
 * of infra/vps/policy.yaml `runner.capacity`, and its home is a loop-mounted disk image of its own. This module holds the pure half: the settings, the
 * read-only probe and its judge, the plan steps, the observation and the readers of GitHub's runner list. A registration or remove token is a
 * step secret the deployer reads at run time and puts on the script's stdin (ssh.ts); a step, its print and its argv never hold one. Nothing here
 * reaches a server or GitHub.
 */

/** The service id. */
export const RUNNER_SERVICE = "ci.gh-runners"

/** infra/vps/policy.yaml `runner`. */
export type RunnerPolicy = VpsPolicy["runner"]

/** A machine's runner settings: the repositories, the runners per repository and the custom labels. */
export interface RunnerSettings {
    readonly repos: readonly string[]
    readonly count: number
    readonly labels: readonly string[]
}

/** A GitHub repository `<owner>/<name>`. */
const REPO = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/
/** A runner label: what a job's runs-on names beside self-hosted, linux and x64. */
const LABEL = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/
/** The labels config.sh adds by itself; a job asks them beside the custom ones (contexts/project/cicd.md "The runner"). */
const BUILT_IN_LABELS: readonly string[] = ["self-hosted", "linux", "x64"]

/** A repository admitted for runner registration or an app's placement request. */
export const isRunnerRepo = (repo: string): boolean => REPO.test(repo) && repo.split("/")[1]?.startsWith(".") !== true

/** Reads and checks the service settings (serviceSettings of host-roles.ts) as runner settings. */
export const runnerSettings = (policy: RunnerPolicy, raw: Readonly<Record<string, SettingValue>>): RunnerSettings => {
    const repos = raw.repos
    const count = raw.count
    const labels = raw.labels
    if (!Array.isArray(repos) || !Array.isArray(labels) || typeof count !== "number") throw new Refusal("HOST_SETTING_INVALID", `${RUNNER_SERVICE} takes repos (a list), count (a number) and labels (a list)`)
    for (const repo of repos) if (!isRunnerRepo(repo)) throw new Refusal("HOST_SETTING_INVALID", `${RUNNER_SERVICE}.repos: ${repo} is no GitHub repository <owner>/<name>`)
    if (new Set(repos.map((repo) => repoSlug(repo))).size !== repos.length) throw new Refusal("HOST_SETTING_INVALID", `${RUNNER_SERVICE}.repos names one repository twice`)
    if (!Number.isInteger(count) || count < 0 || count > policy.maxCount) throw new Refusal("HOST_SETTING_INVALID", `${RUNNER_SERVICE}.count takes a whole number from 0 to ${String(policy.maxCount)} (infra/vps/policy.yaml runner.maxCount); ${String(count)} is not`)
    if (labels.length === 0) throw new Refusal("HOST_SETTING_INVALID", `${RUNNER_SERVICE}.labels takes at least one label`)
    for (const label of labels) {
        if (!LABEL.test(label)) throw new Refusal("HOST_SETTING_INVALID", `${RUNNER_SERVICE}.labels: ${label} is no runner label (letters, digits, dot, dash, underscore)`)
        if (BUILT_IN_LABELS.includes(label.toLowerCase())) throw new Refusal("HOST_SETTING_INVALID", `${RUNNER_SERVICE}.labels: ${label} is a label config.sh adds by itself (${BUILT_IN_LABELS.join(", ")}); labels names the custom ones`)
    }
    return { repos: [...repos], count, labels: [...labels] }
}

/** A repository as a folder and unit fragment: `<owner>-<name>`, lower-cased, every other character a dash. */
export const repoSlug = (repo: string): string => repo.toLowerCase().replaceAll(/[^a-z0-9]+/g, "-").replaceAll(/^-|-$/g, "")

/** The URL config.sh registers against. */
export const repoUrl = (repo: string): string => `https://github.com/${repo}`

/** One runner a machine runs: its repository, number, registered name, folder (under the home) and user unit. */
export interface RunnerSlot {
    readonly repo: string
    readonly n: number
    readonly name: string
    readonly folder: string
    readonly unit: string
}

/** The user unit of a runner folder. */
export const unitOf = (folder: string): string => `starci-${folder}.service`

/** Every runner of the settings: for each repository, runners 1..count named `<id>-<n>`. */
export const runnerSlots = (policy: RunnerPolicy, id: string, settings: RunnerSettings): RunnerSlot[] =>
    settings.repos.flatMap((repo) =>
        Array.from({ length: settings.count }, (_, index) => {
            const n = index + 1
            const folder = policy.folder.replace("{repo}", repoSlug(repo)).replace("{n}", String(n))
            return { repo, n, name: policy.name.replace("{id}", id).replace("{n}", String(n)), folder, unit: unitOf(folder) }
        }),
    )

/** What the runners of the settings ask of a box: the slice's memory and CPUs, and the disk image. */
export interface RunnerCaps {
    readonly memoryMb: number
    readonly cpus: number
    readonly diskMb: number
}

/** The caps of `runners` runners at the policy's capacity. */
export const capsFor = (policy: RunnerPolicy, runners: number): RunnerCaps => {
    const capacity = policy.capacity
    return { memoryMb: runners * megabytes(capacity.memoryPerJob), cpus: runners * capacity.cpusPerJob, diskMb: runners * megabytes(capacity.diskPerJob) + megabytes(capacity.keepDisk) }
}

/** What the read-only probe found on the box. */
export interface RunnerProbe {
    readonly osId: string
    readonly arch: string
    readonly systemd: boolean
    readonly cgroup: string
    readonly usernsMax: number
    readonly usernsClone: number
    readonly usernsApparmor: number
    readonly docker: string
    /** The swarm stacks of the box that are not the harness's own (`starci-*`): an environment's, whatever the machine's roles say. */
    readonly appStacks: readonly string[]
    readonly panels: readonly string[]
    readonly totalMb: number
    readonly cpus: number
    readonly imageDirFreeMb: number
    readonly imageMb: number
    readonly userInDocker: boolean
}

const parentOf = (path: string): string => path.slice(0, path.lastIndexOf("/")) || "/"

/**
 * The read-only probe (as root): the OS, architecture and systemd, cgroup v2 and the user-namespace switches rootless Docker needs, the host's
 * Docker engine, a control panel, the memory and CPUs, the free disk where the runner's image lives and its current size, and whether the runner's
 * user is in the docker group.
 */
export const runnerProbeScript = (policy: VpsPolicy): string => {
    const runner = policy.runner
    const imageDir = parentOf(runner.image)
    return [
        `. /etc/os-release; echo "os.id=$ID"`,
        `echo "arch=$(uname -m)"`,
        `if command -v systemctl >/dev/null; then echo systemd=yes; else echo systemd=no; fi`,
        `echo "cgroup=$(stat -fc %T /sys/fs/cgroup 2>/dev/null || true)"`,
        `echo "userns.max=$(sysctl -n user.max_user_namespaces 2>/dev/null || echo 0)"`,
        `echo "userns.clone=$(sysctl -n kernel.unprivileged_userns_clone 2>/dev/null || echo 1)"`,
        `echo "userns.apparmor=$(sysctl -n kernel.apparmor_restrict_unprivileged_userns 2>/dev/null || echo 0)"`,
        `echo "docker.server=$(docker version --format '{{.Server.Version}}' 2>/dev/null || true)"`,
        `echo "stacks=$(docker stack ls --format '{{.Name}}' 2>/dev/null | paste -sd, - || true)"`,
        cleanScript(policy),
        `awk '/^MemTotal:/{print "mem.totalKb=" $2}' /proc/meminfo`,
        `echo "cpu.count=$(nproc)"`,
        `P=${shellQuote(imageDir)}; while [ ! -d "$P" ]; do P=$(dirname "$P"); done; df -Pk "$P" | awk 'NR==2{print "disk.availKb=" $4}'`,
        `echo "image.bytes=$(stat -c %s ${shellQuote(runner.image)} 2>/dev/null || echo 0)"`,
        `if id -nG ${shellQuote(runner.user)} 2>/dev/null | tr ' ' '\\n' | grep -qx docker; then echo user.docker=yes; else echo user.docker=no; fi`,
    ].join("\n")
}

const keyValues = (stdout: string): Map<string, string> => {
    const values = new Map<string, string>()
    for (const line of stdout.split(/\r?\n/)) {
        const at = line.indexOf("=")
        if (at > 0) values.set(line.slice(0, at).trim(), line.slice(at + 1).trim())
    }
    return values
}

const listOf = (values: Map<string, string>, key: string): string[] => (values.get(key) ?? "").split(",").filter((item) => item !== "")

const numberOf = (values: Map<string, string>, key: string): number => {
    const raw = values.get(key) ?? ""
    const value = Number(raw)
    if (raw === "" || !Number.isFinite(value)) throw new Refusal("VPS_RUNNER_PROBE_UNREAD", `the runner probe printed no ${key}; nothing was changed`)
    return value
}

/** Reads the probe's output. */
export const readRunnerProbe = (stdout: string): RunnerProbe => {
    const values = keyValues(stdout)
    return {
        osId: values.get("os.id") ?? "",
        arch: values.get("arch") ?? "",
        systemd: values.get("systemd") === "yes",
        cgroup: values.get("cgroup") ?? "",
        usernsMax: numberOf(values, "userns.max"),
        usernsClone: numberOf(values, "userns.clone"),
        usernsApparmor: numberOf(values, "userns.apparmor"),
        docker: values.get("docker.server") ?? "",
        appStacks: listOf(values, "stacks").filter((stack) => !stack.startsWith("starci-")),
        panels: listOf(values, "clean.panels"),
        totalMb: Math.floor(numberOf(values, "mem.totalKb") / 1024),
        cpus: numberOf(values, "cpu.count"),
        imageDirFreeMb: Math.floor(numberOf(values, "disk.availKb") / 1024),
        imageMb: Math.floor(numberOf(values, "image.bytes") / 1024 / 1024),
        userInDocker: values.get("user.docker") === "yes",
    }
}

/** True when the runners share the box with an environment's stack: the machine lists app-host, or its swarm runs a stack that is not the harness's. */
export const besideApps = (probe: Pick<RunnerProbe, "appStacks">, roles: readonly string[]): boolean => roles.includes("app-host") || probe.appStacks.length > 0

/**
 * The memory and CPUs the runners' slice may take on this box: beside an environment's stack, `maxShareBesideApps` of the box; otherwise the
 * box less `keepMemory` (and every CPU).
 */
export const allowance = (policy: RunnerPolicy, probe: Pick<RunnerProbe, "totalMb" | "cpus" | "appStacks">, roles: readonly string[]): { readonly memoryMb: number; readonly cpus: number } =>
    besideApps(probe, roles)
        ? { memoryMb: Math.floor(probe.totalMb * policy.capacity.maxShareBesideApps), cpus: Math.round(probe.cpus * policy.capacity.maxShareBesideApps * 100) / 100 }
        : { memoryMb: probe.totalMb - megabytes(policy.capacity.keepMemory), cpus: probe.cpus }

/** The caps a deploy writes: the settings' caps, the CPUs held within the allowance (fewer CPUs make jobs slower, never fail). */
export const deployCaps = (policy: RunnerPolicy, settings: RunnerSettings, probe: Pick<RunnerProbe, "totalMb" | "cpus" | "appStacks">, roles: readonly string[]): RunnerCaps => {
    const caps = capsFor(policy, settings.repos.length * settings.count)
    return { ...caps, cpus: Math.min(caps.cpus, allowance(policy, probe, roles).cpus) }
}

/** The most runners per repository the box's memory allows beside its roles. */
export const fittingCount = (policy: RunnerPolicy, probe: Pick<RunnerProbe, "totalMb" | "cpus" | "appStacks">, roles: readonly string[], repos: number): number =>
    Math.max(0, Math.floor(allowance(policy, probe, roles).memoryMb / megabytes(policy.capacity.memoryPerJob) / Math.max(1, repos)))

const gb = (mb: number): string => `${String(Math.round(mb / 102.4) / 10)}G`

/**
 * The refusals the box decides before any change: not the OS its file names, not x86_64, no systemd, no cgroup v2, user namespaces off or
 * restricted (a host security setting the deploy names and never changes), no Docker engine (its repository and pin come from `vps bootstrap`),
 * a control panel, memory the caps do not fit in beside the machine's roles (the count that fits is named), or no disk for the image.
 */
export const hostRefusals = (policy: VpsPolicy, server: Pick<ManagedServer, "id" | "os">, probe: RunnerProbe, roles: readonly string[], settings: RunnerSettings): string[] => {
    const runner = policy.runner
    const reasons: string[] = []
    if (probe.osId !== server.os) reasons.push(`the box runs ${probe.osId === "" ? "an unknown OS" : probe.osId}, its file says ${server.os}`)
    if (probe.arch !== "x86_64") reasons.push(`the box is ${probe.arch === "" ? "of an unknown architecture" : probe.arch}; the runners are registered linux x64`)
    if (!probe.systemd) reasons.push("the box has no systemd; each runner is a systemd user unit")
    if (probe.cgroup !== "cgroup2fs") reasons.push(`the box mounts ${probe.cgroup === "" ? "no cgroup" : probe.cgroup} at /sys/fs/cgroup; the runners' slice caps and rootless Docker's container limits need cgroup v2`)
    if (probe.usernsMax === 0 || probe.usernsClone === 0) reasons.push("unprivileged user namespaces are off (user.max_user_namespaces or kernel.unprivileged_userns_clone); rootless Docker needs them, and turning them on is a host security setting the owner decides")
    if (probe.usernsApparmor !== 0) reasons.push("kernel.apparmor_restrict_unprivileged_userns is 1: rootless Docker needs an AppArmor profile for rootlesskit (Docker's rootless docs), a host security setting the owner decides; nothing was changed")
    if (probe.docker === "") reasons.push(`no Docker engine: \`starci vps bootstrap ${server.id} --execute\` sets up Docker's repository and its pin, which the rootless extras are installed from`)
    const runners = settings.repos.length * settings.count
    const caps = capsFor(runner, runners)
    const allowed = allowance(runner, probe, roles)
    if (caps.memoryMb > allowed.memoryMb) {
        const share = besideApps(probe, roles) ? `${String(Math.round(runner.capacity.maxShareBesideApps * 100))}% of ${gb(probe.totalMb)}, beside an environment's stack` : `${gb(probe.totalMb)} less ${runner.capacity.keepMemory}`
        reasons.push(`${String(runners)} runners cap at ${gb(caps.memoryMb)} of memory (${runner.capacity.memoryPerJob} each, infra/vps/policy.yaml runner.capacity); the box allows ${gb(allowed.memoryMb)} (${share}), which holds ${String(fittingCount(runner, probe, roles, settings.repos.length))} per repository: \`starci vps set <name> --setting ${RUNNER_SERVICE}.count=<n>\` or a larger box`)
    }
    const growMb = caps.diskMb - probe.imageMb
    const keepMb = megabytes(policy.services.capacity.keepDisk)
    if (growMb > 0 && probe.imageDirFreeMb - growMb < keepMb) reasons.push(`the runners' disk image needs ${gb(caps.diskMb)} (${runner.capacity.diskPerJob} per runner and ${runner.capacity.keepDisk} for their Docker), ${gb(growMb)} more than it holds; the disk under ${parentOf(runner.image)} has ${gb(probe.imageDirFreeMb)} free and keeps ${policy.services.capacity.keepDisk}`)
    return reasons
}

const step = (id: string, summary: string, script: string, secrets: PlanStep["secrets"] = []): PlanStep => ({ id, summary, root: true, script: script.trim(), secrets })

/** Writes `content` to the file the shell variable `$F` names (as `owner`, mode `mode`) only when it differs, and sets C=changed then. */
const writeFile = (content: string, mode: string, owner: string): string => {
    const marker = "STARCI_EOF"
    if (content.includes(marker)) throw new Refusal("VPS_PLAN_INVALID", `a file the plan writes holds ${marker}`)
    return [`install -d -o ${owner} -g ${owner} "$(dirname "$F")"`, `cat > "$F.starci-new" <<'${marker}'`, content.trimEnd(), marker, `if cmp -s "$F.starci-new" "$F"; then rm -f "$F.starci-new"; else install -m ${mode} -o ${owner} -g ${owner} "$F.starci-new" "$F"; rm -f "$F.starci-new"; C=changed; fi`].join("\n")
}

/** The runner's user, its uid and runtime folder, and `US`: a command as that user against its own user manager (systemctl --user, its Docker). */
const userPrelude = (policy: RunnerPolicy): string => `
U=${shellQuote(policy.user)}; H=${shellQuote(policy.home)}
UID_=$(id -u "$U"); RT="/run/user/$UID_"
US() { runuser -u "$U" -- env XDG_RUNTIME_DIR="$RT" DBUS_SESSION_BUS_ADDRESS="unix:path=$RT/bus" HOME="$H" PATH=/usr/local/bin:/usr/bin:/bin DOCKER_HOST="unix://$RT/docker.sock" "$@"; }`

/** The user: password locked, out of the host's docker group and every sudo group, created without a home (its home is the disk image). */
const userStep = (policy: RunnerPolicy): PlanStep =>
    step(
        "runner-user",
        `the runner's user ${policy.user}: password locked, never in the host's docker group or a sudo group, no authorized_keys`,
        `
U=${shellQuote(policy.user)}; H=${shellQuote(policy.home)}
C=unchanged
if ! id -u "$U" >/dev/null 2>&1; then useradd --no-create-home --home-dir "$H" --shell /bin/bash "$U"; C=changed; fi
if [ "$(getent passwd "$U" | cut -d: -f6)" != "$H" ]; then systemctl stop "user@$(id -u "$U").service" >/dev/null 2>&1 || true; usermod -d "$H" "$U"; C=changed; fi
passwd -l "$U" >/dev/null 2>&1 || true
for G in docker sudo wheel admin; do if id -nG "$U" | tr ' ' '\\n' | grep -qx "$G"; then gpasswd -d "$U" "$G" >/dev/null; C=changed; fi; done
echo "$C"`,
    )

/** The home as an ext4 image of its own, loop-mounted nodev,nosuid: the user's disk quota, grown to the caps and never shrunk. */
const diskStep = (policy: RunnerPolicy, caps: RunnerCaps): PlanStep =>
    step(
        "runner-disk",
        `${policy.home} is the ext4 image ${policy.image} of ${gb(caps.diskMb)} (the user's disk quota), loop-mounted nodev,nosuid; grown when the caps grow`,
        `
U=${shellQuote(policy.user)}; H=${shellQuote(policy.home)}; IMG=${shellQuote(policy.image)}; WANT=${String(caps.diskMb)}
C=unchanged
if [ -f "$IMG" ]; then chmod 600 "$IMG"; fi; for D in "$(dirname "$IMG")" "$(dirname "$H")"; do if [ -d "$D" ] && [ "$(stat -c %a "$D")" != 755 ]; then chmod 755 "$D"; C=changed; fi; done
OLD=$(awk -v img="$IMG" -v h="$H" '$1 == img && $2 != h {print $2}' /etc/fstab)
for P in $OLD; do if mountpoint -q "$P"; then umount "$P"; fi; sed -i "\\|^$IMG $P ext4 |d" /etc/fstab; rmdir "$P" 2>/dev/null || true; C=changed; done
if ! mountpoint -q "$H"; then
if [ -d "$H" ] && [ -n "$(ls -A "$H" 2>/dev/null)" ] && [ ! -f "$IMG" ]; then echo "$H holds files and is not the runner's disk image; move them away by hand" >&2; exit 8; fi
install -d -m 755 "$(dirname "$IMG")"
if [ ! -f "$IMG" ]; then fallocate -l "\${WANT}M" "$IMG"; mkfs.ext4 -q -F -m 0 -L starci-runner "$IMG"; fi
install -d "$H"
grep -qF " $H ext4 " /etc/fstab || printf '%s %s ext4 loop,nodev,nosuid 0 2\\n' "$IMG" "$H" >> /etc/fstab
mount "$H"; C=changed
fi
HAVE=$(( $(stat -c %s "$IMG") / 1048576 ))
if [ "$HAVE" -lt "$WANT" ]; then truncate -s "\${WANT}M" "$IMG"; L=$(losetup -j "$IMG" | cut -d: -f1 | head -1); losetup -c "$L"; resize2fs "$L" >/dev/null 2>&1; C=changed; fi
if [ "$(stat -c %U "$H")" != "$U" ]; then chown "$U:$U" "$H"; cp -rn /etc/skel/. "$H"/ 2>/dev/null || true; chown -R "$U:$U" "$H"; C=changed; fi
chmod 750 "$H"
if [ -s "$H/.ssh/authorized_keys" ]; then echo "$U has authorized_keys; nobody logs in as the runner's user" >&2; exit 8; fi
echo "$C"`,
    )

/** The slice caps of the user, cgroup delegation for its containers, its subordinate ids and lingering (its user manager runs at boot). */
const sliceStep = (policy: RunnerPolicy, caps: RunnerCaps): PlanStep => {
    const weight = String(policy.capacity.weight)
    const slice = [
        "# Written by `starci host up` (ci.gh-runners): every process of the runner's user, its rootless Docker and its job containers.",
        "[Slice]",
        `MemoryHigh=${String(Math.floor(caps.memoryMb * 0.9))}M`,
        `MemoryMax=${String(caps.memoryMb)}M`,
        `CPUQuota=${String(Math.round(caps.cpus * 100))}%`,
        `CPUWeight=${weight}`,
        `IOWeight=${weight}`,
        "TasksMax=16384",
    ].join("\n")
    const delegate = ["# Written by `starci host up` (ci.gh-runners): rootless Docker sets a container's limits only in a delegated cgroup.", "[Service]", "Delegate=cpu cpuset io memory pids"].join("\n")
    return step(
        "runner-slice",
        `the user's slice capped at ${gb(caps.memoryMb)} memory (high at 90%) and ${String(caps.cpus)} CPUs, weight ${weight} below the apps; cgroup delegation, subordinate ids, lingering`,
        `${userPrelude(policy)}
C=unchanged
F="/etc/systemd/system/user-$UID_.slice.d/50-starci-runner.conf"
${writeFile(slice, "644", "root")}
F="/etc/systemd/system/user@$UID_.service.d/50-starci-delegate.conf"
${writeFile(delegate, "644", "root")}
[ "$C" = changed ] && systemctl daemon-reload
grep -q "^$U:" /etc/subuid || { usermod --add-subuids "$(( 100000 + UID_ * ${String(policy.rootless.subids)} ))-$(( 100000 + (UID_ + 1) * ${String(policy.rootless.subids)} - 1 ))" "$U"; C=changed; }
grep -q "^$U:" /etc/subgid || { usermod --add-subgids "$(( 100000 + UID_ * ${String(policy.rootless.subids)} ))-$(( 100000 + (UID_ + 1) * ${String(policy.rootless.subids)} - 1 ))" "$U"; C=changed; }
if [ ! -f "/var/lib/systemd/linger/$U" ]; then loginctl enable-linger "$U"; C=changed; fi
if [ ! -S "$RT/bus" ]; then systemctl start "user@$UID_.service"; C=changed; fi
for I in $(seq 1 30); do [ -S "$RT/bus" ] && break; sleep 1; done
[ -S "$RT/bus" ] || { echo "the user manager of $U did not start" >&2; exit 7; }
echo "$C"`,
    )
}

/** Installs the package of every required command that is missing, from the family's package manager. */
const toolsStep = (policy: RunnerPolicy, server: Pick<ManagedServer, "family">): PlanStep => {
    const commands = Object.entries(policy.tools.commands)
    const install = server.family === "debian" ? `apt-get update -qq >/dev/null\nDEBIAN_FRONTEND=noninteractive apt-get install -y -qq $M >/dev/null` : "dnf install -y -q $M >/dev/null"
    return step(
        "runner-tools",
        `the commands a job finds on PATH (${commands.map(([command]) => command).join(", ")}), each installed from its ${server.family} package only when missing`,
        `
M=""
${commands.map(([command, packages]) => `command -v ${command} >/dev/null 2>&1 || M="$M ${packages[server.family]}"`).join("\n")}
if [ -z "$M" ]; then echo unchanged; exit 0; fi
${install}
echo changed`,
    )
}

/** Downloads a pinned release tarball to "$T/a" and checks its sha256 before anything uses it. */
const fetchChecked = (pin: RunnerPolicy["release"]): string => `
curl -fsSL --retry 3 -o "$T/a" ${shellQuote(pin.url)}
echo ${shellQuote(`${pin.sha256}  `)}"$T/a" | sha256sum -c --quiet - >/dev/null || { echo ${shellQuote(`sha256 of ${pin.url} is not the pinned ${pin.sha256}`)} >&2; exit 5; }`

/** A pinned tarball unpacked under /usr/local/lib and its binaries linked into /usr/local/bin. */
const pinnedTool = (id: string, summary: string, pin: RunnerPolicy["release"], dir: string, unpack: string, binaries: readonly string[]): PlanStep =>
    step(
        id,
        summary,
        `
D=${shellQuote(dir)}
if [ -x "$D/bin/${binaries[0] ?? ""}" ] && [ "$(readlink /usr/local/bin/${binaries[0] ?? ""} 2>/dev/null || true)" = "$D/bin/${binaries[0] ?? ""}" ]; then echo unchanged; exit 0; fi
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT${fetchChecked(pin)}
install -d "$D"; tar ${unpack} "$T/a" -C "$D" --strip-components=1
for B in ${binaries.join(" ")}; do ln -sfn "$D/bin/$B" "/usr/local/bin/$B"; done
echo changed`,
    )

/** Docker's rootless extras at the engine pin, the family's user-namespace tools, and the user's own rootless Docker as its user unit. */
const rootlessStep = (policy: RunnerPolicy, server: Pick<ManagedServer, "family">, dockerVersion: string): PlanStep => {
    const extras = policy.rootless.extras
    const packages = policy.rootless.packages[server.family].join(" ")
    const install =
        server.family === "debian"
            ? `apt-get update -qq >/dev/null
P=$(apt-cache madison ${extras} | awk -v v="$V" '$3 ~ ("^([0-9]+:)?" v "-") {print $3; exit}')
[ -n "$P" ] || { echo "${extras} $V is not in the repository" >&2; exit 6; }
DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --allow-downgrades "${extras}=$P" ${packages} >/dev/null`
            : `P=$(dnf -q list --showduplicates ${extras} 2>/dev/null | awk -v v="$V" '$2 ~ ("^([0-9]+:)?" v "-") {print $2; exit}')
[ -n "$P" ] || { echo "${extras} $V is not in the repository" >&2; exit 6; }
P=\${P#*:}
dnf install -y -q "${extras}-$P" ${packages} >/dev/null`
    return step(
        "runner-docker",
        `rootless Docker for the runner's user (${extras} ${dockerVersion}, ${packages}): its own daemon and socket, its data on the disk image, never the host's Docker`,
        `${userPrelude(policy)}
V=${shellQuote(dockerVersion)}
C=unchanged
if ! command -v dockerd-rootless-setuptool.sh >/dev/null 2>&1; then
${install}
C=changed
fi
if ! US systemctl --user is-active --quiet docker; then
US dockerd-rootless-setuptool.sh install >/dev/null
US systemctl --user enable --now docker >/dev/null 2>&1
C=changed
fi
US docker info --format '{{.SecurityOptions}}' | grep -q rootless || { echo "the runner's Docker does not run rootless" >&2; exit 9; }
echo "$C"`,
    )
}

/** Where the checked runner tarball is kept on the box, and the stamp of its system dependencies. */
export const RUNNER_CACHE = "/var/cache/starci-runner"

const releaseFile = (policy: RunnerPolicy): string => `${RUNNER_CACHE}/actions-runner-linux-x64-${policy.release.version}.tar.gz`

/** The runner release, sha256 checked once and kept; its system dependencies installed once per version by the release's own script. */
const releaseStep = (policy: RunnerPolicy): PlanStep => {
    const pin = policy.release
    const stamp = `${RUNNER_CACHE}/deps-${pin.version}`
    return step(
        "runner-release",
        `the runner ${pin.version} (sha256 checked, kept in ${RUNNER_CACHE}) and its system dependencies (bin/installdependencies.sh)`,
        `
F=${shellQuote(releaseFile(policy))}; S=${shellQuote(`${pin.sha256}  `)}
C=unchanged
install -d -m 755 ${RUNNER_CACHE}
if ! { [ -f "$F" ] && echo "$S$F" | sha256sum -c --quiet - >/dev/null 2>&1; }; then
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT${fetchChecked(pin)}
install -m 644 "$T/a" "$F"; C=changed
fi
if [ ! -f ${shellQuote(stamp)} ]; then
X=$(mktemp -d); tar xzf "$F" -C "$X"; "$X/bin/installdependencies.sh" >/dev/null; rm -rf "$X"
touch ${shellQuote(stamp)}; C=changed
fi
echo "$C"`,
    )
}

/** The user unit of one runner: its folder's run.sh, against the user's rootless Docker, restarted when it stops. */
export const runnerUnitFile = (policy: RunnerPolicy, slot: RunnerSlot): string =>
    [
        "# Written by `starci host up` (ci.gh-runners); a later edit is overwritten.",
        "[Unit]",
        `Description=GitHub Actions runner ${slot.name} of ${slot.repo}`,
        "After=docker.service",
        "Wants=docker.service",
        "",
        "[Service]",
        `WorkingDirectory=${policy.home}/${slot.folder}`,
        "Environment=DOCKER_HOST=unix://%t/docker.sock",
        // Each runner its own Docker client config: the runners share one user, and one job's `docker logout` emptied another's login (nivoos v0.0.24).
        `Environment=DOCKER_CONFIG=${policy.home}/${slot.folder}/.docker`,
        `ExecStart=${policy.home}/${slot.folder}/run.sh`,
        "Restart=always",
        "RestartSec=10",
        "KillMode=process",
        "KillSignal=SIGINT",
        "TimeoutStopSec=300",
        "",
        "[Install]",
        "WantedBy=default.target",
    ].join("\n")

/**
 * One runner: unpacked into its folder as the user, registered as `<id>-<n>` with the token on its environment (config.sh reads
 * ACTIONS_RUNNER_INPUT_TOKEN, so the token is in no argv), its user unit written, enabled and running. A folder registered to another
 * repository is refused; one GitHub no longer lists (`reregister`) drops its local registration and registers again; a dead unit restarts.
 */
export const runnerSlotStep = (policy: RunnerPolicy, slot: RunnerSlot, labels: readonly string[], reregister: boolean): PlanStep =>
    step(
        `runner-${slot.folder.replace(/^actions-runner-/, "")}`,
        `runner ${slot.name} of ${slot.repo} in ${policy.home}/${slot.folder}: registered with the labels ${labels.join(",")}, the user unit ${slot.unit}, running${reregister ? " (GitHub no longer lists it: registered again)" : ""}`,
        `${userPrelude(policy)}
D="$H"/${shellQuote(slot.folder)}; URL=${shellQuote(repoUrl(slot.repo))}; UNIT=${shellQuote(slot.unit)}
C=unchanged
if [ -f "$D/.runner" ]; then
HAVE=$(sed '1s/^\\xEF\\xBB\\xBF//' "$D/.runner" | jq -r '.gitHubUrl // empty' 2>/dev/null || true)
if [ "$HAVE" != "$URL" ]; then echo "$D is registered to \${HAVE:-an unknown repository}, not $URL" >&2; exit 10; fi
fi
if [ ! -x "$D/config.sh" ]; then install -d -m 750 -o "$U" -g "$U" "$D"; runuser -u "$U" -- tar xzf ${shellQuote(releaseFile(policy))} -C "$D"; C=changed; fi
if [ ${reregister ? "1" : "0"} = 1 ] && [ -f "$D/.runner" ]; then
US systemctl --user stop "$UNIT" >/dev/null 2>&1 || true
rm -f "$D/.runner" "$D/.credentials" "$D/.credentials_rsaparams"; C=changed
fi
if [ ! -f "$D/.runner" ]; then
(cd "$D" && ACTIONS_RUNNER_INPUT_TOKEN="$RUNNER_TOKEN" US ./config.sh --unattended --replace --url "$URL" --name ${shellQuote(slot.name)} --labels ${shellQuote(labels.join(","))} --work ${shellQuote(policy.work)} >/dev/null)
C=changed
fi
F="$H/.config/systemd/user/$UNIT"
B=$C
${writeFile(runnerUnitFile(policy, slot), "644", '"$U"')}
[ "$C" = "$B" ] || US systemctl --user daemon-reload
US systemctl --user is-enabled --quiet "$UNIT" || { US systemctl --user enable "$UNIT" >/dev/null 2>&1; C=changed; }
US systemctl --user is-active --quiet "$UNIT" || { US systemctl --user restart "$UNIT"; C=changed; }
echo "$C"`,
        ["RUNNER_TOKEN"],
    )

/** The weekly prune of the user's own rootless Docker (never the host's), as a user timer. */
const pruneStep = (policy: RunnerPolicy): PlanStep => {
    const service = ["# Written by `starci host up` (ci.gh-runners): prunes the runner's own rootless Docker, never the host's.", "[Unit]", "Description=Prune the runners' rootless Docker", "", "[Service]", "Type=oneshot", "Environment=DOCKER_HOST=unix://%t/docker.sock", ...policy.prune.commands.map((command) => `ExecStart=/usr/bin/${command}`)].join("\n")
    const timer = ["# Written by `starci host up` (ci.gh-runners).", "[Unit]", "Description=Prune the runners' rootless Docker weekly", "", "[Timer]", `OnCalendar=${policy.prune.onCalendar}`, "Persistent=true", "", "[Install]", "WantedBy=timers.target"].join("\n")
    return step(
        "runner-prune",
        `a user timer (${policy.prune.onCalendar}) prunes the runners' rootless Docker: ${policy.prune.commands.join("; ")}`,
        `${userPrelude(policy)}
C=unchanged
F="$H/.config/systemd/user/starci-runner-prune.service"
${writeFile(service, "644", '"$U"')}
F="$H/.config/systemd/user/starci-runner-prune.timer"
${writeFile(timer, "644", '"$U"')}
[ "$C" = changed ] && US systemctl --user daemon-reload
US systemctl --user is-enabled --quiet starci-runner-prune.timer || { US systemctl --user enable --now starci-runner-prune.timer >/dev/null 2>&1; C=changed; }
echo "$C"`,
    )
}

/** The steps every repository's runners stand on: the user, its disk image and slice, the tools, gh, Node, rootless Docker and the release. */
export const runnerBaseSteps = (policy: VpsPolicy, server: Pick<ManagedServer, "family">, caps: RunnerCaps, dockerVersion: string): PlanStep[] => {
    const runner = policy.runner
    const gh = runner.tools.gh
    const node = runner.tools.node
    return [
        userStep(runner),
        toolsStep(runner, server),
        diskStep(runner, caps),
        sliceStep(runner, caps),
        pinnedTool("runner-gh", `the GitHub CLI ${gh.version} (sha256 checked) in /usr/local/bin`, gh, `/usr/local/lib/gh-${gh.version}`, "xzf", ["gh"]),
        pinnedTool("runner-node", `Node ${node.version} (sha256 checked) in /usr/local/bin, the fallback beside actions/setup-node`, node, `/usr/local/lib/nodejs/node-v${node.version}-linux-x64`, "xJf", ["node", "npm", "npx", "corepack"]),
        rootlessStep(runner, server, dockerVersion),
        releaseStep(runner),
    ]
}

/** The steps of one repository's runners; `reregister` names those GitHub no longer lists. */
export const runnerRepoSteps = (policy: RunnerPolicy, id: string, settings: RunnerSettings, repo: string, reregister: readonly string[]): PlanStep[] =>
    runnerSlots(policy, id, settings)
        .filter((slot) => slot.repo === repo)
        .map((slot) => runnerSlotStep(policy, slot, settings.labels, reregister.includes(slot.name)))

/** The closing step: the prune timer. */
export const runnerFinalSteps = (policy: RunnerPolicy): PlanStep[] => [pruneStep(policy)]

/** Retires runner folders (a repository no longer set, a number over the count): unit stopped and removed, runner unregistered with the remove token, folder deleted. */
export const runnerRetireStep = (policy: RunnerPolicy, url: string, folders: readonly string[]): PlanStep =>
    step(
        `runner-retire-${String(folders.length)}`,
        `retire ${folders.join(", ")} (registered to ${url}): unit stopped and removed, the runner removed from GitHub, the folder deleted`,
        `${userPrelude(policy)}
C=unchanged
for N in ${folders.map((folder) => shellQuote(folder)).join(" ")}; do
D="$H/$N"; [ -d "$D" ] || continue
US systemctl --user disable --now "starci-$N.service" >/dev/null 2>&1 || true
rm -f "$H/.config/systemd/user/starci-$N.service"
if [ -f "$D/.runner" ]; then (cd "$D" && ACTIONS_RUNNER_INPUT_TOKEN="$RUNNER_TOKEN" US ./config.sh remove >/dev/null); fi
rm -rf "$D"; C=changed
done
US systemctl --user daemon-reload
echo "$C"`,
        ["RUNNER_TOKEN"],
    )

/** The rollback of a deploy that never turned healthy: every runner unit stopped and disabled; registrations, folders and the user stay. */
export const runnerStopScript = (policy: RunnerPolicy): string =>
    `${userPrelude(policy)}
for D in "$H"/actions-runner-*; do [ -d "$D" ] || continue; US systemctl --user disable --now "starci-$(basename "$D").service" >/dev/null 2>&1 || true; done
echo stopped`.trim()

/** One runner folder of the box as the observation reads it. */
export interface ObservedRunner {
    readonly folder: string
    readonly name: string
    readonly url: string
    readonly state: string
}

/** The runner half of a machine's observation. */
export interface RunnerObservation {
    readonly rootless: string
    readonly runners: readonly ObservedRunner[]
}

/** The read-only lines `host status|up|doctor` add to a server's observation: the user's rootless Docker and each runner folder with its unit's state. */
export const runnerObserveScript = (policy: VpsPolicy): string =>
    `if id -u ${shellQuote(policy.runner.user)} >/dev/null 2>&1; then
${userPrelude(policy.runner).trim()}
echo "runner.rootless=$(US systemctl --user is-active docker 2>/dev/null)"
for D in "$H"/actions-runner-*; do
[ -d "$D" ] || continue
N=$(sed '1s/^\\xEF\\xBB\\xBF//' "$D/.runner" 2>/dev/null | jq -r '.agentName // empty' 2>/dev/null || true)
R=$(sed '1s/^\\xEF\\xBB\\xBF//' "$D/.runner" 2>/dev/null | jq -r '.gitHubUrl // empty' 2>/dev/null || true)
echo "runner.folder $(basename "$D")|$N|$R|$(US systemctl --user is-active "starci-$(basename "$D").service" 2>/dev/null)"
done
fi`

/** Reads the runner lines of an observation (none when the user does not exist). */
export const readRunnerObservation = (stdout: string): RunnerObservation => {
    const lines = stdout.split(/\r?\n/).map((line) => line.trim())
    const rootless = lines.find((line) => line.startsWith("runner.rootless="))?.slice("runner.rootless=".length) ?? ""
    const runners = lines
        .filter((line) => line.startsWith("runner.folder "))
        .map((line) => {
            const [folder = "", name = "", url = "", state = ""] = line.slice("runner.folder ".length).split("|")
            return { folder, name, url, state }
        })
    return { rootless, runners }
}

/** The observed folders the settings no longer ask for (a repository no longer set, a number over the count), grouped by the URL they are registered to. */
export const retiredFolders = (slots: readonly RunnerSlot[], observation: RunnerObservation): Map<string, string[]> => {
    const wanted = new Set(slots.map((slot) => slot.folder))
    const out = new Map<string, string[]>()
    for (const runner of observation.runners) {
        if (wanted.has(runner.folder)) continue
        out.set(runner.url, [...(out.get(runner.url) ?? []), runner.folder])
    }
    return out
}

/** The repository `<owner>/<name>` of a registered URL, or undefined for none. */
export const repoOfUrl = (url: string): string | undefined => {
    const match = /^https:\/\/github\.com\/([^/]+\/[^/]+)$/.exec(url)
    return match?.[1] !== undefined && REPO.test(match[1]) ? match[1] : undefined
}

/**
 * Judges the service on a server from its observation: running when its rootless Docker and every runner of the settings are active, registered
 * to their repository, and no folder is left over; missing otherwise (a deploy tops up, repairs and retires); unsupported while no repository is
 * set, with the command that sets one.
 */
export const judgeRunners = (summary: string, placement: Placement, settings: RunnerSettings, slots: readonly RunnerSlot[], observation: RunnerObservation, machine: string): ServiceState => {
    const found = observation.runners.map((runner) => ({ as: runner.folder, image: "", replicas: runner.state }))
    const base = { id: RUNNER_SERVICE, summary, kind: placement.kind, via: placement.via, images: [], endpoint: null, found, drift: [], configDrift: [] }
    if (settings.repos.length === 0) {
        return { ...base, state: "unsupported", evidence: observation.runners.length === 0 ? `no repository is set: \`starci vps set ${machine} --setting ${RUNNER_SERVICE}.repos=<owner>/<name>\`, then host up` : `no repository is set, yet ${String(observation.runners.length)} runner folders remain: set the repositories again, or \`--setting ${RUNNER_SERVICE}.count=0\` and host up retires them` }
    }
    const gaps: string[] = []
    if (observation.rootless !== "active") gaps.push(`the runners' rootless Docker is ${observation.rootless === "" ? "not set up" : observation.rootless}`)
    for (const slot of slots) {
        const runner = observation.runners.find((one) => one.folder === slot.folder)
        if (runner === undefined) gaps.push(`${slot.name} of ${slot.repo} is not installed`)
        else if (runner.url !== repoUrl(slot.repo)) gaps.push(`${slot.folder} is not registered to ${slot.repo}`)
        else if (runner.state !== "active") gaps.push(`${slot.unit} is ${runner.state === "" ? "unknown" : runner.state}`)
    }
    const wanted = new Set(slots.map((slot) => slot.folder))
    const extra = observation.runners.filter((runner) => !wanted.has(runner.folder))
    if (extra.length > 0) gaps.push(`${extra.map((runner) => runner.folder).join(", ")} ${extra.length === 1 ? "is" : "are"} no longer asked for`)
    if (gaps.length > 0) return { ...base, state: "missing", evidence: `${gaps.join("; ")}: host up tops up, repairs and retires` }
    return { ...base, state: "running", evidence: `${String(slots.length)} runners active (${slots.map((slot) => slot.name).join(", ")} of ${settings.repos.join(", ")}), rootless Docker active` }
}

/** One runner of GitHub's list. */
export interface GhRunner {
    readonly id: number
    readonly name: string
    readonly status: string
    readonly busy: boolean
    readonly labels: readonly string[]
}

const ghRunnerShape = (value: unknown): value is GhRunner => {
    if (typeof value !== "object" || value === null) return false
    const row = value as Record<string, unknown>
    return typeof row.id === "number" && typeof row.name === "string" && typeof row.status === "string" && typeof row.busy === "boolean" && Array.isArray(row.labels) && row.labels.every((label) => typeof label === "string")
}

/** The jq filter GitHub's list is read with: one JSON object per runner and line. */
export const GH_RUNNER_JQ = ".runners[] | {id, name, status, busy, labels: [.labels[].name]}"

/** Reads `gh api --paginate repos/<repo>/actions/runners --jq GH_RUNNER_JQ`; a line that is not a runner is refused. */
export const readGhRunners = (stdout: string): GhRunner[] =>
    stdout
        .split(/\r?\n/)
        .filter((line) => line.trim() !== "")
        .map((line) => {
            let parsed: unknown
            try {
                parsed = JSON.parse(line)
            } catch {
                parsed = undefined
            }
            if (!ghRunnerShape(parsed)) throw new Refusal("VPS_RUNNER_GH", "GitHub's runner list printed a line that is no runner")
            return parsed
        })

/** The runners of GitHub's list this machine registered (`<id>-<n>`) past the count: to delete once their folders are retired. */
export const leftoverRunners = (rows: readonly GhRunner[], id: string, count: number): GhRunner[] =>
    rows.filter((row) => {
        if (!row.name.startsWith(`${id}-`)) return false
        const n = row.name.slice(id.length + 1)
        return /^\d+$/.test(n) && Number(n) > count && row.status !== "online"
    })

/** The names GitHub does not list at all (to register again). */
export const absentOnGitHub = (rows: readonly GhRunner[], names: readonly string[]): string[] => names.filter((name) => !rows.some((row) => row.name === name))

/** How GitHub sees the runners asked for: online with every label, offline, missing, or online without a label. */
export interface OnlineJudgement {
    readonly online: readonly string[]
    readonly offline: readonly string[]
    readonly missing: readonly string[]
    readonly mislabelled: readonly string[]
}

/** Judges GitHub's list against the names and labels asked for (labels compared without case, as runs-on does). */
export const judgeOnline = (rows: readonly GhRunner[], names: readonly string[], labels: readonly string[]): OnlineJudgement => {
    const wanted = [...BUILT_IN_LABELS, ...labels].map((label) => label.toLowerCase())
    const online: string[] = []
    const offline: string[] = []
    const missing: string[] = []
    const mislabelled: string[] = []
    for (const name of names) {
        const row = rows.find((candidate) => candidate.name === name)
        if (row === undefined) missing.push(name)
        else if (row.status !== "online") offline.push(name)
        else if (!wanted.every((label) => row.labels.some((have) => have.toLowerCase() === label))) mislabelled.push(name)
        else online.push(name)
    }
    return { online, offline, missing, mislabelled }
}

/** True when every runner asked for is online with its labels. */
export const allOnline = (judgement: OnlineJudgement): boolean => judgement.offline.length + judgement.missing.length + judgement.mislabelled.length === 0
