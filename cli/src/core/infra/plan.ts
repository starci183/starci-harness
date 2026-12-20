import { Refusal } from "../../shared/errors.js"
import type { DesiredFile } from "./drift.js"
import { forServer } from "./policy.js"
import type { ManagedServer, VpsPins, VpsPolicy } from "./policy.js"
import { unitSlug } from "../../shared/stack-units.js"
import { shellQuote } from "./ssh.js"

/**
 * The dry-run planners of `starci vps`: each acting verb is a list of steps, each one idempotent bash that runs on the server
 * (as root through `sudo -n` when the login is not root) and prints `changed` or `unchanged`. A plan is printed as it is by a dry
 * run and run step by step by `--execute`. A step names the secrets it reads from its environment; their values are put on the
 * script's stdin at run time (ssh.ts), so a plan, its print and its argv never hold one. Nothing here reaches a server.
 */

/** A secret a step reads from its environment, resolved by the verb at run time. */
export type StepSecret =
    | "OPS_PUBLIC_KEY"
    | "DEPLOY_PUBLIC_KEY"
    | "TUNNEL_TOKEN"
    | "CLOUDFLARE_API_TOKEN"
    | "MONITOR_TELEGRAM_TOKEN"
    | "MONITOR_GRAFANA_PASSWORD"
    | "MONITOR_GLITCHTIP_DB_PASSWORD"
    | "MONITOR_GLITCHTIP_SECRET_KEY"
    | "CI_JENKINS_PASSWORD"
    | "SERVICE_KEY"
    | "BUILD_PUBLIC_KEY"
    | "RUNNER_TOKEN"

/** One step of a plan. */
export interface PlanStep {
    readonly id: string
    readonly summary: string
    readonly root: boolean
    readonly script: string
    readonly secrets: readonly StepSecret[]
    /** How to undo the step by hand, printed with the plan; absent where there is nothing to undo. */
    readonly rollback?: string
}

/** The plan of one verb on one server. */
export interface VpsPlan {
    readonly verb: string
    readonly server: string
    readonly steps: readonly PlanStep[]
    readonly notes: readonly string[]
}

const step = (id: string, summary: string, script: string, secrets: readonly StepSecret[] = []): PlanStep => ({ id, summary, root: true, script: script.trim(), secrets })

/** Writes `content` to `file` only when it differs, then runs `then` (a reload); prints changed or unchanged. */
const writeIfChanged = (file: string, content: string, mode: string, then: string): string => {
    const marker = "STARCI_EOF"
    if (content.includes(marker)) throw new Refusal("VPS_PLAN_INVALID", `a file the plan writes holds ${marker}`)
    const quoted = shellQuote(file)
    return [
        `cat > ${quoted}.starci-new <<'${marker}'`,
        content.trimEnd(),
        marker,
        `if cmp -s ${quoted}.starci-new ${quoted}; then rm -f ${quoted}.starci-new; echo unchanged; else install -m ${mode} ${quoted}.starci-new ${quoted}; rm -f ${quoted}.starci-new; ${then} echo changed; fi`,
    ].join("\n")
}

/** The ports a firewall opens: the policy's list with `ssh` read as the server's sshPort. */
export const openPorts = (policy: VpsPolicy, server: ManagedServer): string[] => [...new Set(policy.bootstrap.firewall.openPorts.map((port) => (port === "ssh" ? `${String(server.sshPort)}/tcp` : port)))]

const install = (server: ManagedServer, packages: string): string =>
    server.family === "debian" ? `DEBIAN_FRONTEND=noninteractive apt-get install -y -qq ${packages} >/dev/null` : `dnf install -y -q ${packages} >/dev/null`

const aptUpdate = (server: ManagedServer): string => (server.family === "debian" ? "apt-get update -qq >/dev/null" : "true")

/**
 * What else runs on the box, read-only, as shell variables every bootstrap step reads before it acts: PANELS (the control panels of
 * ops/vps.yaml `bootstrap.coexist` found by their folders, comma-joined), LISTEN (what listens on its ports and is not Docker) and FW
 * (the firewall already active: csf, firewalld, ufw or none). The harness owns only the stacks it installs: these facts make a step
 * adapt (adopt the firewall, keep the panel's logins), never refuse.
 */
export const coexistFacts = (policy: VpsPolicy): string => {
    const { panels, ports } = policy.bootstrap.coexist
    const filter = ports.map((port) => `sport = :${String(port)}`).join(" or ")
    return [
        `P=""`,
        ...Object.entries(panels).map(([name, dir]) => `if [ -d ${shellQuote(dir)} ]; then P="$P,${name}"; fi`),
        `PANELS=\${P#,}`,
        `LISTEN=$( (ss -Htlnp '( ${filter} )' 2>/dev/null || true) | (grep -vE 'docker-proxy|dockerd' || true) | awk '{print $4}' | sort -u | paste -sd, -)`,
        `if [ -f /etc/csf/csf.conf ] && { systemctl is-active --quiet csf || systemctl is-active --quiet lfd; }; then FW=csf`,
        `elif systemctl is-active --quiet firewalld 2>/dev/null; then FW=firewalld`,
        `elif command -v ufw >/dev/null 2>&1 && ufw status 2>/dev/null | grep -q '^Status: active'; then FW=ufw`,
        `else FW=none; fi`,
    ].join("\n")
}

/**
 * Prints `clean.panels=<names>` and `clean.listeners=<addresses>` (coexistFacts' PANELS and LISTEN); both empty on a box that runs
 * nothing but the harness's stacks. Read-only; doctor and the runner report them as facts.
 */
export const cleanScript = (policy: VpsPolicy): string => [coexistFacts(policy), `echo "clean.panels=$PANELS"`, `echo "clean.listeners=$LISTEN"`].join("\n")

/**
 * The preflight of bootstrap: the OS its file names and systemd (the only refusals), then what else runs on the box, reported as its
 * detail. A panel, another web server on 80/443 or an active firewall is a fact the later steps adapt to, never a refusal.
 */
const preflight = (policy: VpsPolicy, server: ManagedServer): PlanStep => {
    const edge = server.ingressMode === "edge" && server.ingress?.edgeAddress === undefined
    return step(
        "preflight",
        `the server runs ${server.os} (its file's os) and systemd; reports what else runs there (a panel, a listener on ${policy.bootstrap.coexist.ports.join("/")}, an active firewall) for the steps after it to adapt to`,
        `
. /etc/os-release
if [ "$ID" != ${shellQuote(server.os)} ]; then echo "the server runs $ID, its file says ${server.os}" >&2; exit 3; fi
command -v systemctl >/dev/null || { echo "no systemd" >&2; exit 3; }
${coexistFacts(policy)}
if [ -z "$PANELS$LISTEN" ] && [ "$FW" = none ]; then echo unchanged; exit 0; fi
N="unchanged: beside panel \${PANELS:-none}, firewall $FW, ${policy.bootstrap.coexist.ports.join("/")} held by \${LISTEN:-nothing else}"
${edge ? `if [ -n "$LISTEN" ]; then N="$N; the edge needs an address nothing else holds: starci vps edge address ${server.id} <secondary ip> --execute"; fi\n` : ""}echo "$N"`,
    )
}

/** The ops user: key login with the sealed key's public half only, sudo without a password, its password locked. */
const opsUser = (policy: VpsPolicy): PlanStep => {
    const user = policy.bootstrap.opsUser
    const sudoers = `/etc/sudoers.d/90-${user}`
    return {
        ...step(
            "ops-user",
            `the ops user ${user}: key login with the sealed key, sudo without a password, password locked`,
            `
U=${shellQuote(user)}
C=unchanged
if ! id -u "$U" >/dev/null 2>&1; then useradd --create-home --shell /bin/bash "$U"; C=changed; fi
passwd -l "$U" >/dev/null 2>&1 || true
H=$(getent passwd "$U" | cut -d: -f6)
install -d -m 700 -o "$U" -g "$U" "$H/.ssh"
touch "$H/.ssh/authorized_keys"
if ! grep -qxF "$OPS_PUBLIC_KEY" "$H/.ssh/authorized_keys"; then printf '%s\\n' "$OPS_PUBLIC_KEY" >> "$H/.ssh/authorized_keys"; C=changed; fi
chown "$U:$U" "$H/.ssh/authorized_keys"; chmod 600 "$H/.ssh/authorized_keys"
printf '%s ALL=(ALL) NOPASSWD:ALL\\n' "$U" > ${sudoers}.starci-new
if cmp -s ${sudoers}.starci-new ${sudoers}; then rm -f ${sudoers}.starci-new; else visudo -cf ${sudoers}.starci-new >/dev/null && install -m 440 ${sudoers}.starci-new ${sudoers} && rm -f ${sudoers}.starci-new; C=changed; fi
echo "$C"`,
            ["OPS_PUBLIC_KEY"],
        ),
        rollback: `userdel -r ${user} && rm ${sudoers}`,
    }
}

/**
 * sshd hardening in a drop-in that wins over the main file; `sshd -t` must accept it or the previous file comes back. The drop-in
 * never sets the port. On a box with a control panel the keys of `bootstrap.coexist.sshdKeep` (password and root login, auth tries)
 * are left to the box, so the panel's users keep their password and SFTP logins; the ops user logs in by key either way (its password
 * is locked).
 */
const sshd = (policy: VpsPolicy): PlanStep => {
    const file = "/etc/ssh/sshd_config.d/00-starci.conf"
    const keep = new Set(policy.bootstrap.coexist.sshdKeep)
    const lines = (entries: [string, string][]): string[] => entries.map(([key, value]) => `${key} ${value}`)
    const all = Object.entries(policy.bootstrap.sshd)
    const safe = all.filter(([key]) => !keep.has(key))
    const head = "# Written by `starci vps bootstrap` (ops/vps.yaml bootstrap.sshd); a later edit is overwritten."
    const write = (content: string): string =>
        writeIfChanged(file, content, "644", `if ! sshd -t; then if [ -f ${file}.starci-prev ]; then mv ${file}.starci-prev ${file}; else rm -f ${file}; fi; echo "sshd -t refused the settings; the previous file is back" >&2; exit 4; fi; systemctl reload ssh 2>/dev/null || systemctl reload sshd;`)
    return {
        ...step(
            "sshd",
            `${lines(all).join(", ")}, in a drop-in sshd -t validates; beside a control panel only ${lines(safe).join(", ")} (${[...keep].join(", ")} stay the box's, so the panel's password and SFTP users keep their logins)`,
            `
${coexistFacts(policy)}
install -d -m 755 /etc/ssh/sshd_config.d
grep -qE '^[[:space:]]*Include[[:space:]]+/etc/ssh/sshd_config.d/\\*\\.conf' /etc/ssh/sshd_config || sed -i '1i Include /etc/ssh/sshd_config.d/*.conf' /etc/ssh/sshd_config
if [ -f ${file} ]; then cp -p ${file} ${file}.starci-prev; else rm -f ${file}.starci-prev; fi
if [ -n "$PANELS" ]; then
R=$(
${write([head, "# A control panel runs here: password and root logins stay the box's (ops/vps.yaml bootstrap.coexist.sshdKeep).", ...lines(safe)].join("\n"))}
)
rm -f ${file}.starci-prev
R=$(printf '%s\\n' "$R" | tail -n 1)
echo "$R: panel $PANELS keeps ${[...keep].join(", ")} as the box sets them"
exit 0
fi
${write([head, ...lines(all)].join("\n"))}
rm -f ${file}.starci-prev`,
        ),
        rollback: `rm ${file} && systemctl reload sshd (the box's own sshd_config takes over again)`,
    }
}

/** The CSF fragment that adds the TCP ports `$PORTS_TCP` to csf.conf TCP_IN (idempotent); sets A to the ports it added. */
const csfTcpIn = `A=""
for P in $PORTS_TCP; do
  if ! grep -qE "^TCP_IN = \\"([^\\"]*,)?$P(,[^\\"]*)?\\"" /etc/csf/csf.conf; then sed -i -E "s/^TCP_IN = \\"([^\\"]*)\\"/TCP_IN = \\"\\1,$P\\"/" /etc/csf/csf.conf; A="$A $P"; fi
done`

/** The csfpost.sh that restarts Docker after every csf restart (csf flushes iptables, Docker's chains with it), one line per entry. */
const CSF_POST = ["#!/bin/sh", "# Written by starci vps bootstrap: csf flushes iptables, so Docker restarts to rebuild its chains.", "if systemctl is-active --quiet docker; then systemctl restart docker; fi"]

/** The printf that writes CSF_POST, one quoted argument per line. */
const csfPostPrintf = `printf '%s\\n' ${CSF_POST.map(shellQuote).join(" ")}`

/** The firewall a box with nothing else gets: the server file's kind (its family default unless it names csf), default-deny with only the policy's ports. */
const managedFirewall = (server: ManagedServer, ports: readonly string[], tcp: readonly string[]): string => {
    if (server.firewallKind === "ufw")
        return `
command -v ufw >/dev/null || { ${aptUpdate(server)}; ${install(server, "ufw")}; }
B=$(ufw status verbose 2>/dev/null | md5sum)
${ports.map((port) => `ufw allow ${port} >/dev/null`).join("\n")}
ufw default deny incoming >/dev/null
ufw default allow outgoing >/dev/null
ufw --force enable >/dev/null
if [ "$B" = "$(ufw status verbose | md5sum)" ]; then echo unchanged; else echo changed; fi`
    if (server.firewallKind === "firewalld")
        return `
command -v firewall-cmd >/dev/null || ${install(server, "firewalld")}
systemctl enable --now firewalld >/dev/null 2>&1
B=$(firewall-cmd --list-all | md5sum)
${ports.map((port) => `firewall-cmd --permanent --add-port=${port} >/dev/null`).join("\n")}
firewall-cmd --permanent --remove-service=cockpit >/dev/null 2>&1 || true
firewall-cmd --reload >/dev/null
if [ "$B" = "$(firewall-cmd --list-all | md5sum)" ]; then echo unchanged; else echo changed; fi`
    return `
[ -f /etc/csf/csf.conf ] || { echo "csf is not installed: a server whose file names csf has CSF installed by the owner first, or names no firewall and gets its family default" >&2; exit 5; }
B=$(md5sum < /etc/csf/csf.conf)
PORTS_TCP=${shellQuote(tcp.join(" "))}
${csfTcpIn}
sed -i -E 's/^TESTING = "1"/TESTING = "0"/; s/^DOCKER = "1"/DOCKER = "0"/' /etc/csf/csf.conf
${csfPostPrintf} > /etc/csf/csfpost.sh.starci-new
if ! cmp -s /etc/csf/csfpost.sh.starci-new /etc/csf/csfpost.sh; then install -m 700 /etc/csf/csfpost.sh.starci-new /etc/csf/csfpost.sh; B=changed; fi
rm -f /etc/csf/csfpost.sh.starci-new
if [ "$B" = "$(md5sum < /etc/csf/csf.conf)" ] && [ ! -f /etc/csf/csf.error ] && systemctl is-active --quiet lfd; then echo unchanged; exit 0; fi
D=0; if systemctl is-active --quiet docker; then systemctl stop docker docker.socket; D=1; fi
rm -f /etc/csf/csf.error
systemctl restart csf lfd
if [ "$D" = 1 ]; then systemctl start docker; fi
echo changed`
}

/**
 * The firewall a box already runs ($FW), adopted: the policy's ports are added to it and nothing else changes (no default policy, no
 * removed rule or service, no reload that drops what others opened). CSF is never restarted here: a `csf -r` flushes iptables and with
 * it Docker's chains (a running swarm, Traefik on the edge address), so each port goes into csf.conf TCP_IN for the next restart and
 * is opened live now with one inserted iptables rule; DOCKER="0" is set for that next restart, and a csfpost.sh that restarts Docker
 * is written only where the box has none (one of the box's own is left and reported).
 */
const adoptedFirewall = (ports: readonly string[], tcp: readonly string[]): string => `
case "$FW" in
csf)
  PORTS_TCP=${shellQuote(tcp.join(" "))}
  ${csfTcpIn.replaceAll("\n", "\n  ")}
  for P in $A; do
    iptables -C INPUT -p tcp --dport "$P" -m conntrack --ctstate NEW -j ACCEPT 2>/dev/null || iptables -I INPUT -p tcp --dport "$P" -m conntrack --ctstate NEW -j ACCEPT
    if grep -qE '^IPV6 = "1"' /etc/csf/csf.conf && command -v ip6tables >/dev/null; then ip6tables -C INPUT -p tcp --dport "$P" -m conntrack --ctstate NEW -j ACCEPT 2>/dev/null || ip6tables -I INPUT -p tcp --dport "$P" -m conntrack --ctstate NEW -j ACCEPT; fi
  done
  C=unchanged; [ -z "$A" ] || C=changed
  if grep -qE '^DOCKER = "1"' /etc/csf/csf.conf; then sed -i -E 's/^DOCKER = "1"/DOCKER = "0"/' /etc/csf/csf.conf; C=changed; fi
  N="the box's CSF kept, not restarted (Docker's chains stay)"
  [ -z "$A" ] || N="$N; added to TCP_IN and opened live:$A"
  if [ ! -f /etc/csf/csfpost.sh ]; then
    ${csfPostPrintf} > /etc/csf/csfpost.sh; chmod 700 /etc/csf/csfpost.sh; C=changed; N="$N; csfpost.sh restarts Docker after a csf restart"
  elif ! grep -q 'Written by starci vps bootstrap' /etc/csf/csfpost.sh; then N="$N; the box's own csfpost.sh is left: a csf restart drops Docker's chains unless it restarts Docker"
  fi
  echo "$C: $N" ;;
firewalld)
  C=unchanged
  for P in ${ports.join(" ")}; do
    firewall-cmd --permanent --query-port="$P" >/dev/null 2>&1 || { firewall-cmd --permanent --add-port="$P" >/dev/null; C=changed; }
    firewall-cmd --query-port="$P" >/dev/null 2>&1 || { firewall-cmd --add-port="$P" >/dev/null; C=changed; }
  done
  echo "$C: the box's firewalld kept: ${ports.join(", ")} added live and permanent, no reload, its other rules untouched" ;;
ufw)
  B=$(ufw status verbose | md5sum)
  for P in ${ports.join(" ")}; do ufw allow "$P" >/dev/null; done
  C=changed; [ "$B" != "$(ufw status verbose | md5sum)" ] || C=unchanged
  echo "$C: the box's ufw kept: ${ports.join(", ")} allowed, its defaults and other rules untouched" ;;
*)
  echo "unchanged: no firewall is active beside panel \${PANELS:-none} and \${LISTEN:-no other listener}; bootstrap imposes no default-deny that would cut that software, so the box stays as open as it was" ;;
esac`

/**
 * The firewall. A box that runs nothing else gets the server file's kind, default-deny with only the policy's ports. A box that already
 * runs a firewall or other software keeps what it has: an active CSF, firewalld or ufw is adopted (the ports added, never replaced), and
 * a box with other software and no firewall is left as open as it was.
 */
const firewall = (policy: VpsPolicy, server: ManagedServer): PlanStep => {
    const ports = openPorts(policy, server)
    const tcp = ports.filter((port) => port.endsWith("/tcp")).map((port) => port.slice(0, -"/tcp".length))
    const kind = server.firewallKind === "csf" ? `csf (CSF's TCP_IN; DOCKER="0" and a csfpost.sh that restarts Docker, so csf and Docker live together)` : server.firewallKind
    return {
        ...step(
            "firewall",
            `on a box with nothing else, firewall ${kind}: only ${ports.join(", ")} open; a firewall the box already runs (CSF, firewalld, ufw) is adopted: ${ports.join(", ")} added to it, never replaced, CSF never restarted under Docker`,
            `
${coexistFacts(policy)}
if [ -z "$PANELS$LISTEN" ] && { [ "$FW" = none ] || [ "$FW" = ${shellQuote(server.firewallKind)} ]; }; then
${managedFirewall(server, ports, tcp).trim()}
exit 0
fi
${adoptedFirewall(ports, tcp).trim()}`,
        ),
        rollback: "an adopted firewall: remove the added ports from it (CSF: TCP_IN, then `iptables -D INPUT -p tcp --dport <port> -m conntrack --ctstate NEW -j ACCEPT`); a managed one: `ufw disable` or `systemctl disable --now firewalld`",
    }
}

/** The brute-force guard: CSF's lfd where CSF is (the box's or the file's), else fail2ban's sshd jail (added beside any jails the box has). */
const intrusion = (policy: VpsPolicy, server: ManagedServer): PlanStep => {
    const guard = policy.bootstrap.intrusion
    const lfd = `if systemctl is-active --quiet lfd; then echo "unchanged: CSF's lfd guards ssh logins"; exit 0; fi
systemctl enable --now lfd >/dev/null 2>&1
echo "changed: CSF's lfd started to guard ssh logins"`
    if (server.firewallKind === "csf") return { ...step("intrusion", "CSF's lfd guards ssh logins", lfd), rollback: "none: lfd is CSF's own" }
    const jail = ["[sshd]", "enabled = true", `port = ${String(server.sshPort)}`, `maxretry = ${String(guard.maxRetry)}`, `findtime = ${String(guard.findTimeMinutes)}m`, `bantime = ${String(guard.banTimeMinutes)}m`, "backend = systemd"].join("\n")
    const packages = server.family === "debian" ? "fail2ban" : "epel-release && dnf install -y -q fail2ban fail2ban-systemd"
    return {
        ...step(
            "intrusion",
            `fail2ban's sshd jail: ${String(guard.maxRetry)} failures in ${String(guard.findTimeMinutes)} min ban for ${String(guard.banTimeMinutes)} min; skipped where CSF's lfd already guards the box`,
            `
if [ -f /etc/csf/csf.conf ]; then
${lfd}
exit 0
fi
command -v fail2ban-client >/dev/null || { ${aptUpdate(server)}; ${install(server, packages)}; }
install -d -m 755 /etc/fail2ban/jail.d
${writeIfChanged("/etc/fail2ban/jail.d/starci-sshd.local", jail, "644", "systemctl restart fail2ban;")}
systemctl enable --now fail2ban >/dev/null 2>&1`,
        ),
        rollback: "rm /etc/fail2ban/jail.d/starci-sshd.local && systemctl restart fail2ban",
    }
}

const autoUpdates = (server: ManagedServer): PlanStep =>
    server.family === "debian"
        ? step(
              "auto-updates",
              "security updates install by themselves (unattended-upgrades)",
              `
dpkg -s unattended-upgrades >/dev/null 2>&1 || { ${aptUpdate(server)}; ${install(server, "unattended-upgrades")}; }
${writeIfChanged("/etc/apt/apt.conf.d/20auto-upgrades", 'APT::Periodic::Update-Package-Lists "1";\nAPT::Periodic::Unattended-Upgrade "1";', "644", "")}`,
          )
        : step(
              "auto-updates",
              "security updates install by themselves (dnf-automatic, security only)",
              `
rpm -q dnf-automatic >/dev/null 2>&1 || ${install(server, "dnf-automatic")}
B=$(md5sum < /etc/dnf/automatic.conf)
sed -i -E 's/^upgrade_type *=.*/upgrade_type = security/; s/^apply_updates *=.*/apply_updates = yes/' /etc/dnf/automatic.conf
systemctl enable --now dnf-automatic.timer >/dev/null 2>&1
[ "$B" = "$(md5sum < /etc/dnf/automatic.conf)" ] && echo unchanged || echo changed`,
          )

const DOCKER_ROLLBACK = "an adopted engine: nothing was changed but the ops user's docker group; an installed one: remove docker-ce, docker-ce-cli and containerd.io with the family's package manager"

/**
 * Docker Engine at the pinned version from the vendor repository, held there, on a box that has none; an engine the box already has
 * (any version, a running swarm on it) is adopted as it is and reported when off the pin, never reinstalled. The ops user joins the
 * docker group either way.
 */
const docker = (policy: VpsPolicy, server: ManagedServer, pins: VpsPins): PlanStep => {
    const repo = policy.docker.repository[server.family]
    const user = shellQuote(policy.bootstrap.opsUser)
    const summary = `Docker Engine ${pins.docker} from ${repo}, held at that version, where the box has no engine; an engine the box already runs is adopted as it is, never reinstalled`
    const head = `
V=${shellQuote(pins.docker)}
if command -v dockerd >/dev/null 2>&1; then
  HAVE=$(docker version --format '{{.Server.Version}}' 2>/dev/null || true)
  C=unchanged
  if getent group docker >/dev/null && ! id -nG ${user} | grep -qw docker; then usermod -aG docker ${user}; C=changed; fi
  if [ "$HAVE" = "$V" ]; then echo "$C"; else echo "$C: the box's Docker \${HAVE:-(not running)} adopted as it is, not reinstalled; the pin is $V"; fi
  exit 0
fi`
    const tail = `
systemctl enable --now docker >/dev/null 2>&1
usermod -aG docker ${user}
echo changed`
    if (server.family === "debian") {
        return {
            ...step(
                "docker",
                summary,
                `${head}
. /etc/os-release
apt-get update -qq >/dev/null
${install(server, "ca-certificates curl")}
install -m 0755 -d /etc/apt/keyrings
curl -fsSL ${shellQuote(repo)}/$ID/gpg -o /etc/apt/keyrings/docker.asc
chmod a+r /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] ${repo}/$ID $VERSION_CODENAME stable" > /etc/apt/sources.list.d/docker.list
apt-get update -qq >/dev/null
P=$(apt-cache madison docker-ce | awk -v v="$V" '$3 ~ ("^([0-9]+:)?" v "-") {print $3; exit}')
[ -n "$P" ] || { echo "docker-ce $V is not in the repository" >&2; exit 6; }
apt-mark unhold docker-ce docker-ce-cli >/dev/null 2>&1 || true
DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --allow-downgrades "docker-ce=$P" "docker-ce-cli=$P" containerd.io docker-buildx-plugin docker-compose-plugin >/dev/null
apt-mark hold docker-ce docker-ce-cli >/dev/null${tail}`,
            ),
            rollback: DOCKER_ROLLBACK,
        }
    }
    return {
        ...step(
            "docker",
            summary,
            `${head}
curl -fsSL ${shellQuote(`${repo}/centos/docker-ce.repo`)} -o /etc/yum.repos.d/docker-ce.repo
P=$(dnf -q list --showduplicates docker-ce 2>/dev/null | awk -v v="$V" '$2 ~ ("^([0-9]+:)?" v "-") {print $2; exit}')
[ -n "$P" ] || { echo "docker-ce $V is not in the repository" >&2; exit 6; }
P=\${P#*:}
dnf install -y -q --allowerasing "docker-ce-$P" "docker-ce-cli-$P" containerd.io docker-buildx-plugin docker-compose-plugin >/dev/null
grep -q '^exclude=docker-ce' /etc/dnf/dnf.conf || echo 'exclude=docker-ce docker-ce-cli' >> /etc/dnf/dnf.conf${tail}`,
        ),
        rollback: DOCKER_ROLLBACK,
    }
}

/**
 * `vps bootstrap <id>`: the ops user, sshd, firewall, intrusion guard, automatic security updates and Docker, in this order. The harness
 * owns only the stacks it installs: whatever else the box runs (a control panel, a web server on 80/443, its own firewall, an engine) is
 * observed by each step and worked around, never a refusal. Only the wrong OS or no systemd stops it.
 */
export const bootstrapPlan = (policy: VpsPolicy, server: ManagedServer, pins: VpsPins): VpsPlan => ({
    verb: "bootstrap",
    server: server.id,
    steps: [preflight(policy, server), opsUser(policy), sshd(policy), firewall(policy, server), intrusion(policy, server), ...(policy.bootstrap.autoUpdates ? [autoUpdates(server)] : []), docker(policy, server, pins)],
    notes: [
        `after ops-user the CLI logs in again as ${policy.bootstrap.opsUser} with the sealed key and checks sudo before sshd hardens logins; the sealed login becomes ${policy.bootstrap.opsUser}`,
        "root keeps key login (prohibit-password) for recovery; no password is ever set, sent or stored",
        "every step reads what else runs on the box first and adapts: a control panel keeps its users' password and SFTP logins, an active firewall is adopted (never replaced, CSF never restarted under Docker), an existing Docker engine is kept",
        ...(server.panel.kind === "none" ? [] : [`the server file names a ${server.panel.kind} panel: bootstrap works beside it and changes none of its files, ports or logins`]),
        ...(server.ingressMode === "edge"
            ? [server.ingress?.edgeAddress === undefined ? `an edge server whose 80/443 another web server holds needs a secondary address for Traefik: \`starci vps edge address ${server.id} <ip> --execute\`` : `the edge answers on ${server.ingress.edgeAddress} (ingress.edgeAddress), beside whatever holds 80/443 on the box's other addresses`]
            : []),
    ],
})

/** `vps swarm init <id>`: a one-manager swarm advertised on the server's address, and the shared overlay network. */
export const swarmInitPlan = (policy: VpsPolicy, server: ManagedServer): VpsPlan => {
    if (server.swarm.role !== "manager") throw new Refusal("VPS_SWARM_ROLE", `${server.id} is a swarm ${server.swarm.role}; only a manager inits a swarm (a worker joins one, a design of its own)`)
    const network = shellQuote(policy.swarm.network)
    return {
        verb: "swarm init",
        server: server.id,
        steps: [
            step(
                "swarm",
                `a swarm advertised on ${server.host}${policy.swarm.autolock ? ", autolocked" : ""}`,
                `
S=$(docker info --format '{{.Swarm.LocalNodeState}}')
if [ "$S" = active ]; then echo unchanged; exit 0; fi
A=${shellQuote(server.host)}
case "$A" in *[!0-9.]*) A=$(hostname -I | awk '{print $1}');; esac
docker swarm init --advertise-addr "$A"${policy.swarm.autolock ? " --autolock" : ""} >/dev/null
echo changed`,
            ),
            step("network", `the attachable overlay network ${policy.swarm.network}`, `docker network inspect ${network} >/dev/null 2>&1 && { echo unchanged; exit 0; }\ndocker network create --driver overlay --attachable ${network} >/dev/null\necho changed`),
        ],
        notes: ["swarm's 2377, 7946 and 4789 stay closed in the firewall while the swarm has one node"],
    }
}

/** The Swarm UI stack file: Portainer CE on the shared network, its agent global, no port published. */
export const uiStackFile = (policy: VpsPolicy, pins: VpsPins): string =>
    [
        "# Written by `starci vps ui up` (ops/vps.yaml ui): no port is published; the server's tunnel or proxy is the only door.",
        'version: "3.8"',
        "services:",
        "  agent:",
        `    image: ${pins.uiAgent}`,
        "    volumes:",
        "      - /var/run/docker.sock:/var/run/docker.sock",
        "      - /var/lib/docker/volumes:/var/lib/docker/volumes",
        "    networks: [agent]",
        "    deploy:",
        "      mode: global",
        "      placement: {constraints: [node.platform.os == linux]}",
        "  portainer:",
        `    image: ${pins.uiServer}`,
        "    command: -H tcp://tasks.agent:9001 --tlsskipverify",
        "    volumes: [data:/data]",
        "    networks: [agent, public]",
        "    deploy:",
        "      replicas: 1",
        "      placement: {constraints: [node.role == manager]}",
        "networks:",
        "  agent: {driver: overlay, attachable: true}",
        `  public: {external: true, name: ${policy.swarm.network}}`,
        "volumes:",
        "  data: {}",
    ].join("\n")

/** The fully qualified name of a subdomain label of the owner's domain. */
/**
 * The `dns_search` of every service a managed stack renders (monitor, shared services): the root alone. A container inherits the host's
 * resolv.conf, and a short name the embedded DNS does not answer would be completed with the host's search domain, which a provider
 * wildcard answers with the server's public IP. In-stack addresses are full swarm names (`<stack>_<component>`) besides.
 */
export const SWARM_DNS_SEARCH: readonly string[] = ["."]

export const fqdnOf = (policy: VpsPolicy, label: string): string => `${label}.${policy.ingress.domain}`

/** The UI's public name for a server. */
export const uiHost = (policy: VpsPolicy, server: Pick<ManagedServer, "id">): string => fqdnOf(policy, forServer(policy.ui.subdomain, server.id))

/** Where `vps ui up` writes the Portainer stack file on a server. */
export const UI_STACK_FILE = "/opt/starci/ui/stack.yml"

/** The files `vps ui up` writes before it redeploys, for the read-only config drift of `host up|status|doctor --host` (drift.ts). */
export const uiDesiredFiles = (policy: VpsPolicy, pins: VpsPins): DesiredFile[] => [{ path: UI_STACK_FILE, label: "ui/stack.yml", content: uiStackFile(policy, pins) }]

/** `vps ui up <id>`: the Portainer stack, deployed (again) only when its file changed. */
export const uiUpPlan = (policy: VpsPolicy, server: ManagedServer, pins: VpsPins): VpsPlan => ({
    verb: "ui up",
    server: server.id,
    steps: [
        step(
            "ui-stack",
            `the ${policy.ui.stack} stack: ${pins.uiServer} and ${pins.uiAgent} (global)`,
            `
[ "$(docker info --format '{{.Swarm.LocalNodeState}}')" = active ] || { echo "no swarm: run starci vps swarm init first" >&2; exit 7; }
install -d -m 700 /opt/starci/ui
${writeIfChanged(UI_STACK_FILE, uiStackFile(policy, pins), "600", `docker stack deploy --quiet -c ${UI_STACK_FILE} ${shellQuote(policy.ui.stack)} >/dev/null;`)}`,
        ),
    ],
    notes: [
        `the UI publishes no port: \`starci vps domain add ${server.id} ${forServer(policy.ui.subdomain, server.id)} --to ui --execute\` opens https://${uiHost(policy, server)}`,
        "Portainer asks for its admin within minutes of its first start; open it once the domain answers, or `docker service update --force " + `${policy.ui.stack}_portainer\` restarts the window`,
    ],
})

/** The deploy user of a project and environment on a server. */
export const deployUser = (policy: VpsPolicy, project: string, environment: string): string => {
    const name = `${policy.grant.userPrefix}${project}-${unitSlug(environment)}`.toLowerCase().replaceAll(/[^a-z0-9-]/g, "-")
    if (name.length > 32) throw new Refusal("VPS_GRANT_NAME", `the deploy user ${name} is longer than 32 characters; shorten the project or environment name`)
    return name
}

/** `vps grant`: the deploy user with exactly the generated key, in the policy's groups, with no password and no sudo. */
export const grantPlan = (policy: VpsPolicy, server: ManagedServer, project: string, environment: string): VpsPlan => {
    if (!server.projects.includes(project)) throw new Refusal("VPS_GRANT_PROJECT", `${server.id} allows the projects ${server.projects.join(", ") || "(none)"}; add ${project} to its file's projects first`)
    const user = deployUser(policy, project, environment)
    const groups = policy.grant.groups.join(",")
    return {
        verb: "grant",
        server: server.id,
        steps: [
            step(
                "deploy-user",
                `the deploy user ${user} (groups ${groups || "none"}, no sudo, password locked) with the new key alone`,
                `
U=${shellQuote(user)}
C=unchanged
if ! id -u "$U" >/dev/null 2>&1; then useradd --create-home --shell /bin/bash${groups === "" ? "" : ` --groups ${shellQuote(groups)}`} "$U"; C=changed; fi
${groups === "" ? "" : `usermod -aG ${shellQuote(groups)} "$U"`}
passwd -l "$U" >/dev/null 2>&1 || true
H=$(getent passwd "$U" | cut -d: -f6)
install -d -m 700 -o "$U" -g "$U" "$H/.ssh"
printf '%s\\n' "$DEPLOY_PUBLIC_KEY" > "$H/.ssh/authorized_keys.starci-new"
if cmp -s "$H/.ssh/authorized_keys.starci-new" "$H/.ssh/authorized_keys"; then rm -f "$H/.ssh/authorized_keys.starci-new"; else install -m 600 -o "$U" -g "$U" "$H/.ssh/authorized_keys.starci-new" "$H/.ssh/authorized_keys"; rm -f "$H/.ssh/authorized_keys.starci-new"; C=changed; fi
echo "$C"`,
                ["DEPLOY_PUBLIC_KEY"],
            ),
        ],
        notes: [
            `a new ed25519 key is made on this machine for ${user}; a grant again replaces it (rotation), and the old key stops working`,
            `the app's .starcistacks/${environment}/secrets/${policy.grant.member}.enc.yaml receives VPS_HOST, VPS_USER, privateKey and knownHosts through \`starci app secret set\` (PROJECT-STACKS-5)`,
            ...(server.sshPort === 22 ? [] : [`the server listens on ${String(server.sshPort)}: the app's deploy target names that port`]),
        ],
    }
}

/** `vps revoke`: the deploy user and its home are removed; its key no longer logs in. */
export const revokePlan = (policy: VpsPolicy, server: ManagedServer, project: string, environment: string): VpsPlan => {
    const user = deployUser(policy, project, environment)
    return {
        verb: "revoke",
        server: server.id,
        steps: [step("deploy-user", `remove the deploy user ${user} and its home`, `U=${shellQuote(user)}\nid -u "$U" >/dev/null 2>&1 || { echo unchanged; exit 0; }\npkill -KILL -u "$U" 2>/dev/null || true\nuserdel -r "$U" 2>/dev/null || userdel "$U"\necho changed`)],
        notes: [`the app keeps its ${policy.grant.member} member until the owner removes it (\`starci app secret remove --env ${environment} ${policy.grant.member} --execute\` in the app); the key in it no longer logs in`],
    }
}

/** The service name of the tunnel connector and its swarm secret's name for one tunnel. */
export const connectorNames = (tunnelId: string): { readonly service: string; readonly secret: string } => ({ service: "starci-tunnel", secret: `starci_tunnel_${tunnelId.replaceAll("-", "").slice(0, 12)}` })

/** The connector of a server's tunnel: one cloudflared swarm service on the shared network, its token a swarm secret. */
export const connectorStep = (policy: VpsPolicy, pins: VpsPins, tunnelId: string): PlanStep => {
    const names = connectorNames(tunnelId)
    const network = shellQuote(policy.swarm.network)
    return step(
        "tunnel-connector",
        `the ${names.service} service (${pins.connector}) runs the server's tunnel, its token the swarm secret ${names.secret}`,
        `
[ "$(docker info --format '{{.Swarm.LocalNodeState}}')" = active ] || { echo "no swarm: run starci vps swarm init first" >&2; exit 7; }
C=unchanged
if ! docker secret inspect ${names.secret} >/dev/null 2>&1; then printf '%s' "$TUNNEL_TOKEN" | docker secret create ${names.secret} - >/dev/null; C=changed; fi
GW=$(docker network inspect docker_gwbridge --format '{{(index .IPAM.Config 0).Gateway}}')
if docker service inspect ${names.service} >/dev/null 2>&1; then
  if [ "$(docker service inspect ${names.service} --format '{{.Spec.TaskTemplate.ContainerSpec.Image}}')" != ${shellQuote(pins.connector)} ] || ! docker service inspect ${names.service} --format '{{range .Spec.TaskTemplate.ContainerSpec.Secrets}}{{.SecretName}} {{end}}' | grep -qw ${names.secret}; then
    docker service rm ${names.service} >/dev/null; sleep 5
  else echo "$C"; exit 0; fi
fi
docker service create --quiet --detach --name ${names.service} --replicas 1 --network ${network} --secret ${names.secret} --host "host.starci.internal:$GW" ${shellQuote(pins.connector)} tunnel --no-autoupdate run --token-file /run/secrets/${names.secret} >/dev/null
echo changed`,
        ["TUNNEL_TOKEN"],
    )
}

/** Where a domain's traffic goes: through the server's tunnel to an origin URL, or through the edge proxy to a swarm service's port. */
export type DomainRoute = { readonly via: "tunnel"; readonly origin: string } | { readonly via: "edge"; readonly service: string; readonly port: number }

/**
 * The route of a `--to` target. The UI and SSH always go through the tunnel (no admin port is public); an app service goes through the
 * tunnel on a tunnel server and through Traefik on an edge server; a bare host port only through the tunnel.
 */
export const routeOf = (policy: VpsPolicy, server: ManagedServer, to: string): DomainRoute => {
    if (to === "ssh") return { via: "tunnel", origin: `ssh://host.starci.internal:${String(server.sshPort)}` }
    if (to === "ui") return { via: "tunnel", origin: `http://${policy.ui.stack}_portainer:${String(policy.ui.port)}` }
    const service = /^([a-z0-9][a-z0-9_.-]*):(\d{1,5})$/.exec(to)
    if (service !== null) {
        const [, name = "", port = ""] = service
        return server.ingressMode === "edge" ? { via: "edge", service: name, port: Number(port) } : { via: "tunnel", origin: `http://${name}:${port}` }
    }
    if (/^\d{1,5}$/.test(to) && server.ingressMode === "tunnel") return { via: "tunnel", origin: `http://host.starci.internal:${to}` }
    throw new Refusal("VPS_DOMAIN_TARGET", `--to takes <service>:<port> (a swarm service on the ${policy.swarm.network} network), ${server.ingressMode === "tunnel" ? "<port> (on the host), " : ""}ui or ssh; ${to} is neither`)
}

/** The Traefik router (and service) name of a domain. */
export const routerOf = (fqdn: string): string => fqdn.replaceAll(".", "-")

/** The edge proxy's stack file; the Cloudflare token secret's name comes from the deploy's environment (it changes with the token). */
export const edgeStackFile = (policy: VpsPolicy, pins: VpsPins): string => {
    const resolver = policy.edge.resolver
    const flags = [
        "--providers.swarm.endpoint=unix:///var/run/docker.sock",
        "--providers.swarm.exposedByDefault=false",
        `--providers.swarm.network=${policy.swarm.network}`,
        "--entrypoints.web.address=:80",
        "--entrypoints.web.http.redirections.entryPoint.to=websecure",
        "--entrypoints.web.http.redirections.entryPoint.scheme=https",
        "--entrypoints.websecure.address=:443",
        `--certificatesresolvers.${resolver}.acme.dnschallenge=true`,
        `--certificatesresolvers.${resolver}.acme.dnschallenge.provider=cloudflare`,
        `--certificatesresolvers.${resolver}.acme.storage=/acme/acme.json`,
        // Prometheus metrics on an entrypoint published on no port: only the monitoring stack's Prometheus on the same network reads it.
        "--entrypoints.metrics.address=:8082",
        "--metrics.prometheus=true",
        "--metrics.prometheus.entryPoint=metrics",
    ]
    return [
        "# Written by `starci vps edge up` (ops/vps.yaml edge): Traefik on 80 and 443 of the box, routing to labelled swarm services.",
        'version: "3.8"',
        "services:",
        "  proxy:",
        `    image: ${pins.edge}`,
        "    command:",
        ...flags.map((flag) => `      - ${flag}`),
        "    environment:",
        "      CF_DNS_API_TOKEN_FILE: /run/secrets/cf_dns_token",
        "    secrets:",
        "      - {source: cf_dns_token, target: cf_dns_token}",
        "    ports:",
        "      - {target: 80, published: 80, protocol: tcp, mode: host}",
        "      - {target: 443, published: 443, protocol: tcp, mode: host}",
        "    volumes:",
        "      - /var/run/docker.sock:/var/run/docker.sock:ro",
        "      - acme:/acme",
        "    networks: [public]",
        "    deploy:",
        "      mode: global",
        "      placement: {constraints: [node.role == manager]}",
        "networks:",
        `  public: {external: true, name: ${policy.swarm.network}}`,
        "volumes:",
        "  acme: {}",
        "secrets:",
        '  cf_dns_token: {external: true, name: "${STARCI_CF_SECRET}"}',
    ].join("\n")
}

/** Where `vps edge up` writes the Traefik stack file on a server. */
export const EDGE_STACK_FILE = "/opt/starci/edge/stack.yml"

/** The files `vps edge up` writes before it redeploys, for the read-only config drift of `host up|status|doctor --host` (drift.ts). */
export const edgeDesiredFiles = (policy: VpsPolicy, pins: VpsPins): DesiredFile[] => [{ path: EDGE_STACK_FILE, label: "edge/stack.yml", content: edgeStackFile(policy, pins) }]

/** `vps edge up <id>`: the Cloudflare token as a swarm secret named by its hash, and the Traefik stack, deployed again only on a change. */
export const edgeUpPlan = (policy: VpsPolicy, server: ManagedServer, pins: VpsPins): VpsPlan => {
    const marker = "STARCI_EOF"
    const stack = shellQuote(policy.edge.stack)
    return {
        verb: "edge up",
        server: server.id,
        steps: [
            step(
                "edge-stack",
                `the ${policy.edge.stack} stack: ${pins.edge} on 80 and 443 (host mode), certificates by DNS-01 through Cloudflare (resolver ${policy.edge.resolver})`,
                `
[ "$(docker info --format '{{.Swarm.LocalNodeState}}')" = active ] || { echo "no swarm: run starci vps swarm init first" >&2; exit 7; }
docker network inspect ${shellQuote(policy.swarm.network)} >/dev/null 2>&1 || { echo "no ${policy.swarm.network} network: run starci vps swarm init first" >&2; exit 7; }
C=unchanged
export STARCI_CF_SECRET="starci_cf_dns_$(printf '%s' "$CLOUDFLARE_API_TOKEN" | sha256sum | cut -c1-12)"
if ! docker secret inspect "$STARCI_CF_SECRET" >/dev/null 2>&1; then printf '%s' "$CLOUDFLARE_API_TOKEN" | docker secret create "$STARCI_CF_SECRET" - >/dev/null; C=changed; fi
install -d -m 700 /opt/starci/edge
cat > ${EDGE_STACK_FILE}.starci-new <<'${marker}'
${edgeStackFile(policy, pins)}
${marker}
if ! cmp -s ${EDGE_STACK_FILE}.starci-new ${EDGE_STACK_FILE}; then install -m 600 ${EDGE_STACK_FILE}.starci-new ${EDGE_STACK_FILE}; C=changed; fi
rm -f ${EDGE_STACK_FILE}.starci-new
docker stack ls --format '{{.Name}}' | grep -qx ${stack} || C=changed
if [ "$C" = changed ]; then docker stack deploy --quiet -c ${EDGE_STACK_FILE} ${stack} >/dev/null; fi
echo "$C"`,
                ["CLOUDFLARE_API_TOKEN"],
            ),
        ],
        notes: [
            `an app name reaches a swarm service by \`starci vps domain add ${server.id} <sub> --to <service>:<port> --execute\` (a DNS-only A record and the service's Traefik labels)`,
            "a rotated Cloudflare token makes a new swarm secret and redeploys the stack; the old secret stays until the owner removes it",
        ],
    }
}

/** `vps domain add` on an edge server: the swarm service joins the edge network and carries the Traefik labels of the name. */
export const edgeRouteStep = (policy: VpsPolicy, fqdn: string, service: string, port: number): PlanStep => {
    const router = routerOf(fqdn)
    const rule = `Host(\`${fqdn}\`)`
    const network = shellQuote(policy.swarm.network)
    return step(
        "edge-route",
        `Traefik routes https://${fqdn} to ${service}:${String(port)} (labels on the service, certificate by resolver ${policy.edge.resolver})`,
        `
S=${shellQuote(service)}
docker service inspect "$S" >/dev/null 2>&1 || { echo "no swarm service $S" >&2; exit 8; }
NA=""
NET=$(docker network inspect ${network} --format '{{.Id}}')
docker service inspect "$S" --format '{{range .Spec.TaskTemplate.Networks}}{{.Target}} {{end}}' | grep -q "$NET" || NA="--network-add ${policy.swarm.network}"
HAVE=$(docker service inspect "$S" --format '{{index .Spec.Labels "traefik.http.routers.${router}.rule"}}|{{index .Spec.Labels "traefik.http.services.${router}.loadbalancer.server.port"}}')
if [ "$HAVE" = ${shellQuote(`${rule}|${String(port)}`)} ] && [ -z "$NA" ]; then echo unchanged; exit 0; fi
docker service update --quiet --detach $NA --label-add traefik.enable=true --label-add ${shellQuote(`traefik.http.routers.${router}.rule=${rule}`)} --label-add traefik.http.routers.${router}.entrypoints=websecure --label-add traefik.http.routers.${router}.tls.certresolver=${policy.edge.resolver} --label-add traefik.http.routers.${router}.service=${router} --label-add traefik.http.services.${router}.loadbalancer.server.port=${String(port)} "$S" >/dev/null
echo changed`,
    )
}

/** `vps domain remove` on an edge server: every service that carries the name's router loses its labels. */
export const edgeUnrouteStep = (fqdn: string): PlanStep => {
    const router = routerOf(fqdn)
    const labels = ["rule", "entrypoints", "tls.certresolver", "service"].map((key) => `--label-rm traefik.http.routers.${router}.${key}`).join(" ")
    return step(
        "edge-route",
        `no service carries the Traefik router of ${fqdn}`,
        `
C=unchanged
for S in $(docker service ls -q --filter label=traefik.http.routers.${router}.rule); do
  docker service update --quiet --detach ${labels} --label-rm traefik.http.services.${router}.loadbalancer.server.port "$S" >/dev/null; C=changed
done
echo "$C"`,
    )
}

/** The script that lists the names the edge proxy serves: one `<service> <label>=<value>` line per Traefik rule or port label. */
export const edgeListScript = (): string =>
    `for S in $(docker service ls -q --filter label=traefik.enable=true); do docker service inspect "$S" --format '{{$n := .Spec.Name}}{{range $k, $v := .Spec.Labels}}{{$n}} {{$k}}={{$v}}{{"\\n"}}{{end}}'; done | grep -E ' traefik\\.http\\.(routers\\.[^.]+\\.rule|services\\.[^.]+\\.loadbalancer\\.server\\.port)=' || true`

/**
 * The script that prints the addresses Traefik answers 443 on, as `edge.binds=<a>,<b>`: the host address of every 443 binding of each
 * running container whose name or image says traefik (the `vps edge up` stack binds every address, 0.0.0.0; an adopted proxy may bind one).
 */
export const edgeBindScript = (): string =>
    `echo "edge.binds=$(for C in $(docker ps -q); do docker inspect "$C" --format '{{.Name}} {{.Config.Image}} {{range $p, $b := .NetworkSettings.Ports}}{{if eq $p "443/tcp"}}{{range $b}}{{if .HostIp}}{{.HostIp}}{{else}}0.0.0.0{{end}} {{end}}{{end}}{{end}}'; done | awk 'tolower($1 " " $2) ~ /traefik/ {for (i = 3; i <= NF; i++) print $i}' | sort -u | paste -sd, -)"`

/** Whether Traefik, bound to `binds` (edgeBindScript), answers on `address`: a bind of that address, or of every address. */
export const traefikServes = (binds: readonly string[], address: string): boolean =>
    binds.some((bind) => bind === address || bind === "0.0.0.0" || bind === "::")

/** The plan's print: one line per step and its secrets by name, then the notes; never a value. */
export const describePlan = (plan: VpsPlan, execute: boolean): string[] => [
    `${plan.verb} ${plan.server}: ${execute ? "executing" : "dry run (add --execute to apply)"}`,
    ...plan.steps.flatMap((entry, index) => [
        `  ${String(index + 1)}. ${entry.id}: ${entry.summary}${entry.secrets.length === 0 ? "" : ` [reads ${entry.secrets.join(", ")} from its environment]`}`,
        ...(entry.rollback === undefined ? [] : [`     rollback: ${entry.rollback}`]),
    ]),
    ...plan.notes.map((note) => `  note: ${note}`),
]
