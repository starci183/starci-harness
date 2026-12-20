import { createHash } from "node:crypto"
import { shellQuote } from "../../infra/ssh.js"
import { unchanged } from "../model.js"
import type { AddonProvider, ApplyStep, PlatformProvider, ProviderContext } from "../model.js"
import type { ObservedK3s } from "../probe.js"
import { mebibytes } from "../schema.js"
import type { K3sPlatform, LibvirtPlatform } from "../schema.js"

/**
 * The k3s providers: the `k3s` platform (a k3s server in a libvirt VM of the host, or bare on the host) and the `apps` addon (the apps of one
 * Helm release in one namespace). The platform makes the VM shell and installs k3s at its pinned release; the apps themselves are deployed by
 * the app (`starci app stack deploy --env <k3s env>`), never by host apply, which only judges that each runs.
 */

const q = shellQuote

/** A stable MAC for a VM name, in libvirt's 52:54:00 range. */
export const macOf = (name: string): string => {
    const hex = createHash("sha256").update(name).digest("hex")
    return `52:54:00:${hex.slice(0, 2)}:${hex.slice(2, 4)}:${hex.slice(4, 6)}`
}

const libvirtOf = (context: ProviderContext): LibvirtPlatform | undefined => Object.values(context.config.platforms).find((p): p is LibvirtPlatform => p.kind === "libvirt")

/** The steps that make a VM shell: an overlay disk on the base image, a cloud-init seed, the domain, and a DHCP reservation on its network. */
export const vmShellSteps = (input: { readonly id: string; readonly name: string; readonly cpu: number; readonly ramMib: number; readonly disk: string; readonly ip: string; readonly network: string; readonly baseImage: string; readonly userData: string; readonly loginPubkey?: string }): ApplyStep[] => {
    const mac = macOf(input.name)
    const images = "/var/lib/libvirt/images"
    const script = [
        "set -euo pipefail",
        "for t in virsh virt-install qemu-img cloud-localds; do command -v $t >/dev/null || { echo \"HOST_LIBVIRT_TOOL_MISSING: $t\"; exit 3; }; done",
        `if virsh dominfo ${q(input.name)} >/dev/null 2>&1; then echo "${input.name} exists: unchanged"; exit 0; fi`,
        `test -f ${q(input.baseImage)} || { echo "HOST_LIBVIRT_BASE_MISSING: ${input.baseImage}"; exit 3; }`,
        `[ -f ${q(`${images}/${input.name}.qcow2`)} ] || qemu-img create -q -f qcow2 -F qcow2 -b ${q(input.baseImage)} ${q(`${images}/${input.name}.qcow2`)} ${q(input.disk.replace(/i$/, ""))}`,
        `tmp=$(mktemp -d); printf 'instance-id: %s\\nlocal-hostname: %s\\n' ${q(input.name)} ${q(input.name)} > "$tmp/meta"`,
        `cat > "$tmp/user" <<'STARCI_USERDATA'`,
        input.userData.trimEnd(),
        "STARCI_USERDATA",
        // The VM's login key is the PUBLIC half of a key file of the host login (sudo's caller); its private half never leaves that home.
        ...(input.loginPubkey === undefined ? [] : [`home=$(getent passwd "\${SUDO_USER:-$USER}" | cut -d: -f6)`, `pub=$(head -1 "$home"/${q(`${input.loginPubkey}.pub`)})`, `sed -i "s#STARCI_PUBKEY#$pub#" "$tmp/user"`]),
        `cloud-localds ${q(`${images}/${input.name}-seed.iso`)} "$tmp/user" "$tmp/meta"; rm -rf "$tmp"`,
        `virsh net-update ${q(input.network)} add ip-dhcp-host ${q(`<host mac='${mac}' name='${input.name}' ip='${input.ip}'/>`)} --live --config 2>/dev/null || true`,
        `virt-install --name ${q(input.name)} --vcpus ${String(input.cpu)} --memory ${String(input.ramMib)} --cpu host-passthrough --os-variant ubuntu24.04 --import --disk ${q(`path=${images}/${input.name}.qcow2,bus=virtio`)} --disk ${q(`path=${images}/${input.name}-seed.iso,device=cdrom`)} --network ${q(`network=${input.network},mac=${mac},model=virtio`)} --graphics none --noautoconsole --autostart`,
        `echo "${input.name} created"`,
    ].join("\n")
    return [{ id: input.id, summary: `make the VM ${input.name}: ${String(input.cpu)} vCPU, ${String(input.ramMib)} MiB, ${input.disk} disk on ${input.network}, ${input.ip}`, root: true, script }]
}

/** The steps that change a VM's size; libvirt takes them at its next boot, the disk is only ever grown. */
const resizeSteps = (id: string, name: string, cpu: number, ramMib: number): ApplyStep[] => [
    {
        id,
        summary: `set ${name} to ${String(cpu)} vCPU and ${String(ramMib)} MiB (applies at its next boot)`,
        root: true,
        script: ["set -euo pipefail", `virsh setvcpus ${q(name)} ${String(cpu)} --config --maximum`, `virsh setvcpus ${q(name)} ${String(cpu)} --config`, `virsh setmaxmem ${q(name)} ${String(ramMib)}M --config`, `virsh setmem ${q(name)} ${String(ramMib)}M --config`].join("\n"),
    },
]

/** The cluster's bundled Traefik as a NodePort on ingressPort: the host's edge forwards every k3s host name there, its Ingress routes it. */
export const traefikNodePort = (platform: K3sPlatform): string =>
    [
        "apiVersion: helm.cattle.io/v1",
        "kind: HelmChartConfig",
        "metadata: {name: traefik, namespace: kube-system}",
        "spec:",
        "  valuesContent: |-",
        "    service: {type: NodePort}",
        // the host's edge terminates TLS and forwards through the VM network: Traefik keeps its X-Forwarded-Proto: https, or apps that
        // force https (Rancher) redirect to themselves forever
        `    ports: {web: {nodePort: ${String(platform.ingressPort)}, forwardedHeaders: {trustedIPs: ["10.0.0.0/8", "172.16.0.0/12", "192.168.122.0/24"]}}}`,
    ].join("\n")

const k3sUserData = (platform: K3sPlatform): string =>
    [
        "#cloud-config",
        ...(platform.ssh === undefined ? [] : [`users:`, `  - name: ${platform.ssh.user}`, "    sudo: ALL=(ALL) NOPASSWD:ALL", "    shell: /bin/bash", "    ssh_authorized_keys:", "      - STARCI_PUBKEY"]),
        "write_files:",
        "  - path: /var/lib/rancher/k3s/server/manifests/traefik-config.yaml",
        "    content: |",
        ...traefikNodePort(platform).split("\n").map((line) => `      ${line}`),
        "runcmd:",
        `  - curl -sfL https://get.k3s.io | INSTALL_K3S_VERSION=${platform.version ?? "v1.37.3+k3s1"} sh -s - --disable servicelb --write-kubeconfig-mode 0640${platform.ssh === undefined ? "" : ` --write-kubeconfig-group ${platform.ssh.user}`}`,
        ...(platform.ssh === undefined ? [] : [`  - install -d -o ${platform.ssh.user} /home/${platform.ssh.user}/.kube`, `  - install -o ${platform.ssh.user} -m 0600 /etc/rancher/k3s/k3s.yaml /home/${platform.ssh.user}/.kube/config`]),
        "",
    ].join("\n")

const observedOf = (context: ProviderContext, name: string): ObservedK3s | undefined => context.observed.k3s.find((entry) => entry.platform === name)

export const k3sPlatform: PlatformProvider<K3sPlatform> = {
    kind: "k3s",
    plan: (name, platform, context) => {
        const subject = `platform ${name} (k3s${platform.vm === undefined ? ", bare" : ` in VM ${platform.vm.name ?? name}`})`
        const seen = observedOf(context, name)
        const ingress = seen?.ingress === null || seen === undefined ? "no answer" : `HTTP ${String(seen.ingress)}`
        if (platform.vm === undefined) {
            if (seen?.ingress !== null && seen !== undefined) return unchanged(subject, `ingress :${String(platform.ingressPort)} ${ingress}`)
            return {
                subject,
                action: "create",
                detail: [`no k3s answering on :${String(platform.ingressPort)}: install k3s ${platform.version ?? "v1.37.3+k3s1"} on the host`],
                steps: [{ id: `platform.${name}.k3s`, summary: `install k3s ${platform.version ?? ""} bare on the host`, root: true, script: ["set -euo pipefail", "command -v k3s >/dev/null && { echo 'k3s present: unchanged'; exit 0; }", `curl -sfL https://get.k3s.io | INSTALL_K3S_VERSION=${q(platform.version ?? "v1.37.3+k3s1")} sh -s - --disable servicelb`].join("\n") }],
            }
        }
        const vmName = platform.vm.name ?? name
        const vm = context.observed.vms.find((entry) => entry.name === vmName)
        const ramMib = mebibytes(platform.vm.ram)
        if (vm === undefined) {
            const libvirt = libvirtOf(context)
            const userData = k3sUserData(platform)
            const steps = vmShellSteps({ id: `platform.${name}.vm`, name: vmName, cpu: platform.vm.cpu, ramMib, disk: platform.vm.disk, ip: platform.vm.ip, network: "default", baseImage: libvirt?.baseImage ?? "/var/lib/libvirt/images/noble-base.img", userData, ...(platform.ssh === undefined ? {} : { loginPubkey: platform.ssh.key.slice(2) }) })
return { subject, action: "create", memoryMib: ramMib, detail: [`no VM ${vmName}: make it (${String(platform.vm.cpu)} vCPU, ${platform.vm.ram}, ${platform.vm.disk}, ${platform.vm.ip}) and install k3s ${platform.version ?? "v1.37.3+k3s1"}`], steps }
        }
        const detail = [`VM ${vmName}: ${String(vm.cpus)} vCPU, ${String(vm.memoryMib)} MiB, on ${vm.bridges.join(", ")}`, `ingress ${platform.vm.ip}:${String(platform.ingressPort)} ${ingress}`, "disk size: read as root only (not judged by this login)"]
        if (vm.cpus !== platform.vm.cpu || vm.memoryMib !== ramMib) return { subject, action: "update", detail: [...detail, `size ${String(vm.cpus)} vCPU/${String(vm.memoryMib)} MiB -> ${String(platform.vm.cpu)}/${String(ramMib)}`], steps: resizeSteps(`platform.${name}.resize`, vmName, platform.vm.cpu, ramMib) }
        if (seen?.ingress === null) return { subject, action: "blocked", detail: [...detail, "the VM runs but k3s's ingress does not answer: look inside the VM"], steps: [] }
        return unchanged(subject, ...detail)
    },
    status: (name, platform, context) => {
        const seen = observedOf(context, name)
        const vm = platform.vm === undefined ? undefined : context.observed.vms.find((entry) => entry.name === (platform.vm?.name ?? name))
        return {
            subject: `platform ${name}`,
            up: seen?.ingress !== null && seen !== undefined,
            detail: `ingress ${seen?.ingress === null || seen === undefined ? "down" : `HTTP ${String(seen.ingress)}`}${vm === undefined ? "" : `, VM ${vm.name} ${String(vm.cpus)} vCPU`}`,
            usage: vm === undefined ? null : { cpuPercent: vm.cpuPercent, memoryMib: vm.rssMib },
            limits: platform.vm === undefined ? null : { cpus: platform.vm.cpu, memory: `${String(mebibytes(platform.vm.ram))}m` },
        }
    },
}

/** The workload an app runs as: `<release>-<app>` in the namespace, a Deployment or StatefulSet. */
const workloadOf = (seen: ObservedK3s | undefined, namespace: string, release: string, app: string): ObservedK3s["workloads"][number] | undefined =>
    seen?.workloads.find((entry) => entry.namespace === namespace && entry.name === `${release}-${app}`)

export const appsAddon: AddonProvider = {
    kind: "apps",
    plan: (addon, context) => {
        const subject = `addon ${addon.name} (apps on ${addon.on}, release ${addon.release ?? ""} in ${addon.namespace ?? ""})`
        const seen = observedOf(context, addon.on)
        if (!seen?.reached) return { subject, action: "blocked", detail: [`the cluster of ${addon.on} was not read (declare its ssh: { user, key } so the host reaches its kubectl)`], steps: [] }
        const detail: string[] = []
        const missing: string[] = []
        for (const app of addon.apps ?? []) {
            const workload = workloadOf(seen, addon.namespace ?? "", addon.release ?? "", app)
            if (workload === undefined) missing.push(app)
            else detail.push(`${app}: ${workload.kind} ${String(workload.ready)}/${String(workload.wanted)}`)
        }
        if (missing.length > 0) return { subject, action: "blocked", detail: [...detail, `not deployed: ${missing.join(", ")}; the app deploys them (starci app stack deploy --env <its k3s environment>), host apply never does`], steps: [] }
        return unchanged(subject, ...detail)
    },
    status: (addon, context) => {
        const seen = observedOf(context, addon.on)
        const apps = (addon.apps ?? []).map((app) => [app, workloadOf(seen, addon.namespace ?? "", addon.release ?? "", app)] as const)
        const ready = apps.filter(([, workload]) => workload !== undefined && workload.ready >= Math.max(1, workload.wanted))
        return {
            subject: `addon ${addon.name}`,
            up: seen?.reached === true ? ready.length === apps.length : null,
            detail: seen?.reached === true ? `${String(ready.length)}/${String(apps.length)} apps ready${ready.length === apps.length ? "" : ` (not ready: ${apps.filter(([app]) => !ready.some(([r]) => r === app)).map(([app]) => app).join(", ")})`}` : "cluster not read",
            usage: null,
            limits: addon.limits ?? null,
        }
    },
}
