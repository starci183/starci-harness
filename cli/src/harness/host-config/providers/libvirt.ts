import { shellQuote } from "../../vps/ssh.js"
import { unchanged } from "../model.js"
import type { AddonProvider, ApplyStep, Change, PlatformProvider, ProviderContext } from "../model.js"
import { mebibytes } from "../schema.js"
import type { Addon, HostConfig, K3sPlatform, LibvirtPlatform, Machine } from "../schema.js"
import { vmShellSteps } from "./k3s.js"

/**
 * The libvirt providers: the `libvirt` platform (the hypervisor, its NAT bridge, and the forward and firewall rules file of the VMs) and the
 * `machines` addon (VM shells: size, network, an SSH forward port and domains). A machine handed to a customer is a shell only here: what runs
 * inside it is the customer's, managed through the launch service, never by this file. The rules file is owned whole by the platform; the host's
 * other rules are never read or written.
 */

const q = shellQuote
const DOCKER_SOURCES = "10.0.0.0/8,172.16.0.0/12"
const PRIVATE = "10.0.0.0/8,172.16.0.0/12,192.168.0.0/16"

const subnetOf = (ip: string): string => `${ip.split(".").slice(0, 3).join(".")}.0/24`

/** The libvirt platform's (one) name and declaration. */
const libvirtEntry = (config: HostConfig): [string, LibvirtPlatform] | undefined => Object.entries(config.platforms).find((entry): entry is [string, LibvirtPlatform] => entry[1].kind === "libvirt")

/** Every machine of the host's machines addons, in file order. */
export const machinesOf = (config: HostConfig): { readonly addon: Addon; readonly name: string; readonly machine: Machine }[] =>
    config.addons.filter((addon) => addon.kind === "machines").flatMap((addon) => Object.entries(addon.machines ?? {}).map(([name, machine]) => ({ addon, name, machine })))

/**
 * The rules file, `<table> <chain> <iptables spec>` per line, applied in file order at the top of each chain by the platform's apply script:
 * the SSH forwards, the uplink's SSH to each VM, the shared Docker networks into each VM network (the edge's forwarders), and for an isolated
 * network: public 80/443 back in, every other private address refused, and of the host only DNS, DHCP and 80/443.
 */
export const firewallRules = (config: HostConfig, bridgeCidrs: Readonly<Record<string, string>>): string[] => {
    const entry = libvirtEntry(config)
    if (entry === undefined) return []
    const [, lv] = entry
    const machines = machinesOf(config)
    const isolated = machines.filter((m) => m.machine.net === "isolated")
    const nivoMachines = machines.filter((m) => m.machine.net === "nivo")
    const k3sVms = Object.values(config.platforms).filter((p): p is K3sPlatform => p.kind === "k3s" && p.vm !== undefined)
    const observedCidr = bridgeCidrs[lv.bridge]
    const firstIp = nivoMachines[0]?.machine.ip ?? k3sVms[0]?.vm?.ip
    const nivoSubnet = observedCidr === undefined ? (firstIp === undefined ? undefined : subnetOf(firstIp)) : subnetOf(observedCidr.split("/")[0] ?? "")
    const pub = `${config.publicIp}/32`
    const rules: string[] = []
    for (const { machine } of machines) rules.push(`nat PREROUTING -d ${pub} -p tcp --dport ${String(machine.ssh)} -j DNAT --to-destination ${machine.ip}:22`)
    if (nivoMachines.length > 0 && nivoSubnet !== undefined) rules.push(`filter DOCKER-USER -i ${lv.uplink} -d ${nivoSubnet} -o ${lv.bridge} -p tcp --dport 22 -j ACCEPT`)
    for (const { machine } of isolated) rules.push(`filter DOCKER-USER -i ${lv.uplink} -d ${machine.ip}/32 -o ${machine.bridge ?? ""} -p tcp --dport 22 -j ACCEPT`)
    if (nivoSubnet !== undefined && (nivoMachines.length > 0 || k3sVms.length > 0)) rules.push(`filter DOCKER-USER -s ${DOCKER_SOURCES} -d ${nivoSubnet} -o ${lv.bridge} -j ACCEPT`)
    for (const { machine } of isolated) rules.push(`filter DOCKER-USER -s ${DOCKER_SOURCES} -d ${subnetOf(machine.ip)} -o ${machine.bridge ?? ""} -j ACCEPT`)
    for (const { machine } of isolated) {
        rules.push(`filter DOCKER-USER -p tcp -m multiport --dports 80,443 -m conntrack --ctstate DNAT --ctorigdst ${pub} -i ${machine.bridge ?? ""} -j ACCEPT`)
        rules.push(`filter DOCKER-USER -i ${machine.bridge ?? ""} -d ${PRIVATE} -m conntrack --ctstate NEW -j REJECT`)
    }
    for (const { machine } of isolated) {
        const bridge = machine.bridge ?? ""
        rules.push(
            `filter INPUT -i ${bridge} -m conntrack --ctstate RELATED,ESTABLISHED -j ACCEPT`,
            `filter INPUT -i ${bridge} -p udp -m multiport --dports 53,67 -j ACCEPT`,
            `filter INPUT -i ${bridge} -p tcp -m multiport --dports 53,80,443 -j ACCEPT`,
            `filter INPUT -i ${bridge} -j REJECT`,
        )
    }
    return rules
}

/** The apply script of the rules file: every listed rule removed (all copies), then inserted at the top in file order. Installed only when absent. */
export const FIREWALL_APPLY = [
    "#!/bin/sh",
    "# Applies the rules file in exact file order at the top of each chain: every listed rule is first removed (all copies), then inserted.",
    'RULES="${1:-/etc/nivo-vm-fw.rules}"',
    'while read -r t chain spec; do while iptables -t "$t" -D "$chain" $spec 2>/dev/null; do :; done; done < "$RULES"',
    'tac "$RULES" | while read -r t chain spec; do iptables -t "$t" -I "$chain" 1 $spec; done',
    "exit 0",
    "",
].join("\n")

const firewallStep = (lv: LibvirtPlatform, rules: readonly string[]): ApplyStep => ({
    id: "platform.libvirt.firewall",
    summary: `write ${lv.firewall.rules} (${String(rules.length)} rules) and apply it through ${lv.firewall.apply}`,
    root: true,
    script: [
        "set -euo pipefail",
        `[ -x ${q(lv.firewall.apply)} ] || { cat > ${q(lv.firewall.apply)} <<'STARCI_FW'`,
        FIREWALL_APPLY.trimEnd(),
        "STARCI_FW",
        `chmod 0755 ${q(lv.firewall.apply)}; }`,
        `cat > ${q(`${lv.firewall.rules}.new`)} <<'STARCI_RULES'`,
        ...rules,
        "STARCI_RULES",
        `if cmp -s ${q(`${lv.firewall.rules}.new`)} ${q(lv.firewall.rules)}; then rm ${q(`${lv.firewall.rules}.new`)}; echo unchanged; exit 0; fi`,
        `mv ${q(`${lv.firewall.rules}.new`)} ${q(lv.firewall.rules)}`,
        `${q(lv.firewall.apply)} ${q(lv.firewall.rules)}`,
        `systemctl is-enabled ${q(lv.firewall.unit)} >/dev/null 2>&1 || echo "note: ${lv.firewall.unit} is not enabled; the rules are not re-applied at boot"`,
        "echo changed",
    ].join("\n"),
})

export const libvirtPlatform: PlatformProvider<LibvirtPlatform> = {
    kind: "libvirt",
    plan: (name, platform, context) => {
        const subject = `platform ${name} (libvirt, bridge ${platform.bridge})`
        const { observed, config } = context
        const cidr = observed.bridges[platform.bridge]
        if (cidr === undefined) return { subject, action: "blocked", detail: [`no bridge ${platform.bridge}: libvirt and its default network are installed by the owner`], steps: [] }
        const detail = [`bridge ${platform.bridge} ${cidr}, ${String(observed.vms.length)} VM(s) running`]
        if (!observed.firewall.readable) return { subject, action: "blocked", detail: [...detail, `${platform.firewall.rules} is not readable by this login`], steps: [] }
        const want = firewallRules(config, observed.bridges)
        const have = observed.firewall.rules
        if (want.join("\n") === have.join("\n")) return unchanged(subject, ...detail, `${platform.firewall.rules}: ${String(have.length)} rules as declared`, `${platform.firewall.unit} ${observed.firewall.unitEnabled}`)
        const added = want.filter((rule) => !have.includes(rule))
        const dropped = have.filter((rule) => !want.includes(rule))
        const change: Change = {
            subject,
            action: "update",
            detail: [...detail, `${platform.firewall.rules}:`, ...added.map((rule) => `  + ${rule}`), ...dropped.map((rule) => `  - ${rule}`), ...(added.length === 0 && dropped.length === 0 ? ["  same rules, another order"] : [])],
            steps: [firewallStep(platform, want)],
        }
        return change
    },
    status: (name, platform, context) => ({
        subject: `platform ${name}`,
        up: context.observed.bridges[platform.bridge] !== undefined,
        detail: `${String(context.observed.vms.length)} VM(s) running, forward unit ${context.observed.firewall.unitEnabled || "unknown"}`,
        usage: context.observed.vms.length === 0 ? null : context.observed.vms.reduce((sum, vm) => ({ cpuPercent: sum.cpuPercent + vm.cpuPercent, memoryMib: sum.memoryMib + vm.rssMib }), { cpuPercent: 0, memoryMib: 0 }),
        limits: null,
    }),
}

/** The isolated network of one machine: its own bridge and /24 with libvirt's NAT, nothing shared with another VM. */
const networkSteps = (machineName: string, machine: Machine): ApplyStep[] => {
    const net = machineName.replaceAll("-", "")
    const gateway = `${machine.ip.split(".").slice(0, 3).join(".")}.1`
    const xml = `<network><name>${net}</name><forward mode='nat'/><bridge name='${machine.bridge ?? ""}' stp='on' delay='0'/><ip address='${gateway}' netmask='255.255.255.0'><dhcp><range start='${machine.ip}' end='${machine.ip}'/></dhcp></ip></network>`
    return [
        {
            id: `machine.${machineName}.network`,
            summary: `make the isolated network ${net} (bridge ${machine.bridge ?? ""}, ${subnetOf(machine.ip)})`,
            root: true,
            script: ["set -euo pipefail", `virsh net-info ${q(net)} >/dev/null 2>&1 && { echo unchanged; exit 0; }`, `printf '%s\\n' ${q(xml)} > /tmp/starci-net-${net}.xml`, `virsh net-define /tmp/starci-net-${net}.xml`, `virsh net-autostart ${q(net)}`, `virsh net-start ${q(net)}`, `rm -f /tmp/starci-net-${net}.xml`].join("\n"),
        },
    ]
}

export const machinesAddon: AddonProvider = {
    kind: "machines",
    plan: (addon, context) => {
        const subject = `addon ${addon.name} (VM shells on ${addon.on})`
        const platform = context.config.platforms[addon.on]
        const lv = platform?.kind === "libvirt" ? platform : undefined
        const detail: string[] = []
        const steps: ApplyStep[] = []
        let action: Change["action"] = "none"
        for (const [machineName, machine] of Object.entries(addon.machines ?? {})) {
            const domain = machine.domain ?? machineName
            const vm = context.observed.vms.find((entry) => entry.name === domain)
            const ramMib = mebibytes(machine.ram)
            const bridge = machine.net === "nivo" ? (lv?.bridge ?? "virbr0") : (machine.bridge ?? "")
            const label = domain === machineName ? machineName : `${machineName} (VM ${domain})`
            if (vm === undefined) {
                action = action === "none" || action === "update" ? "create" : action
                detail.push(`${label}: add (${String(machine.cpu)} vCPU, ${machine.ram}, ${machine.disk}, net ${machine.net}, ${machine.ip}, ssh :${String(machine.ssh)})`)
                if (machine.net === "isolated") steps.push(...networkSteps(machineName, machine))
                steps.push(...vmShellSteps({ id: `machine.${machineName}.vm`, name: domain, cpu: machine.cpu, ramMib, disk: machine.disk, ip: machine.ip, network: machine.net === "nivo" ? "default" : machineName.replaceAll("-", ""), baseImage: lv?.baseImage ?? "/var/lib/libvirt/images/noble-base.img", userData: "#cloud-config\n" }))
                continue
            }
            const problems: string[] = []
            if (vm.cpus !== machine.cpu || vm.memoryMib !== ramMib) problems.push(`size ${String(vm.cpus)} vCPU/${String(vm.memoryMib)} MiB -> ${String(machine.cpu)}/${String(ramMib)} MiB (next boot)`)
            if (!vm.bridges.includes(bridge)) problems.push(`on ${vm.bridges.join(", ") || "no bridge"}, declared ${bridge}: a network move is done by hand (the VM is stopped)`)
            if (machine.net === "isolated" && context.observed.vms.some((other) => other.name !== domain && other.bridges.includes(bridge))) problems.push(`its bridge ${bridge} is shared with another VM; an isolated network is its own`)
            if (problems.length === 0) {
                detail.push(`${label}: ${String(vm.cpus)} vCPU, ${String(vm.memoryMib)} MiB, on ${bridge}, ssh :${String(machine.ssh)}`)
                continue
            }
            detail.push(`${label}: ${problems.join("; ")}`)
            if (problems.some((problem) => problem.startsWith("on ") || problem.startsWith("its bridge"))) action = "blocked"
            else {
                if (action === "none") action = "update"
                steps.push({ id: `machine.${machineName}.resize`, summary: `resize ${domain}`, root: true, script: ["set -euo pipefail", `virsh setvcpus ${q(domain)} ${String(machine.cpu)} --config --maximum`, `virsh setvcpus ${q(domain)} ${String(machine.cpu)} --config`, `virsh setmaxmem ${q(domain)} ${String(ramMib)}M --config`, `virsh setmem ${q(domain)} ${String(ramMib)}M --config`].join("\n") })
            }
        }
        detail.push("disk sizes: read as root only (not judged by this login); the SSH forwards and isolation are the platform's rules file")
        const added = Object.entries(addon.machines ?? {}).filter(([machineName, machine]) => !context.observed.vms.some((vm) => vm.name === (machine.domain ?? machineName))).reduce((sum, [, machine]) => sum + mebibytes(machine.ram), 0)
        return action === "none" ? unchanged(subject, ...detail) : { subject, action, detail, steps: action === "blocked" ? [] : steps, ...(added > 0 ? { memoryMib: added } : {}) }
    },
    status: (addon, context) => {
        const machines = Object.entries(addon.machines ?? {})
        const up = machines.filter(([name, machine]) => context.observed.vms.some((vm) => vm.name === (machine.domain ?? name)))
        const vms = context.observed.vms.filter((vm) => machines.some(([name, machine]) => vm.name === (machine.domain ?? name)))
        const cpus = machines.reduce((sum, [, machine]) => sum + machine.cpu, 0)
        const ram = machines.reduce((sum, [, machine]) => sum + mebibytes(machine.ram), 0)
        return {
            subject: `addon ${addon.name}`,
            up: up.length === machines.length,
            detail: `${String(up.length)}/${String(machines.length)} VMs running${up.length === machines.length ? "" : ` (down: ${machines.filter(([name]) => !up.some(([u]) => u === name)).map(([name]) => name).join(", ")})`}`,
            usage: vms.length === 0 ? null : vms.reduce((sum, vm) => ({ cpuPercent: sum.cpuPercent + vm.cpuPercent, memoryMib: sum.memoryMib + vm.rssMib }), { cpuPercent: 0, memoryMib: 0 }),
            limits: { cpus, memory: `${String(ram)}m` },
        }
    },
}

