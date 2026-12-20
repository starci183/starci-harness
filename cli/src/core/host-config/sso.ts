import { createHash } from "node:crypto"
import { stringify } from "yaml"
import { shellQuote } from "../infra/ssh.js"
import { componentEntry, toolHost } from "./catalog.js"
import type { CatalogEntry } from "./catalog.js"
import { authDir, authStep } from "./edge.js"
import type { ApplyStep, Change, ProviderContext } from "./model.js"
import { sealedPath, secretsDir } from "./providers/catalog.js"
import { catalogHosts, exposedHosts } from "./schema.js"
import type { Addon, HostConfig } from "./schema.js"

/**
 * Sign-in through Keycloak, an opt-in layer over the shared tools of a host (contexts/harness/host-config.md "Sign-in through Keycloak"). It
 * exists only when the host file picks Keycloak as its auth tool (`categories.auth.active: keycloak` and an addon `use: keycloak`); a host that
 * does not pick it keeps every tool's own login or the edge basic-auth, and nothing here renders, plans or runs. An app's own sign-in is never
 * touched: only the catalog's tools get clients.
 *
 * Picked, the realm `ops` of that Keycloak (apart from every product realm, which is never read or changed) holds the groups admin, operator and
 * viewer, OTP required for every user, and one confidential OIDC client per tool: a tool with its own login (`sso.mode: oidc`) gets a client
 * named as its addon (`<addon>-<component>` for a monitor component); the tools without one (`sso.mode: proxy`) get a client per addon, or per
 * `group` of one addon's components, and an oauth2-proxy of that client guards their hosts through the edge's forward-auth. Each client has the
 * roles admin, operator and viewer, each group mapped to its role, and a `roles` claim; a client whose addon left the file is disabled.
 *
 * Apply makes all of it with kcadm inside the Keycloak container, logged in with the admin the owner sealed once at
 * /etc/starci-host/sealed/<keycloak addon>/admin (two lines: the user, then the password), handed over in the environment, never in an argv or
 * a print; each client secret is written straight into a root-only file on the host. Until that seal exists the layer is not live: the plan
 * says so, and the edge keeps its basic-auth.
 */

const q = shellQuote
const sha12 = (text: string): string => createHash("sha256").update(text).digest("hex").slice(0, 12)
const RENDER = "starci.host-config.render"

/** The realm of the shared tools, apart from every product realm. */
export const SSO_REALM = "ops"
/** The groups of the realm, each mapped to the role of the same name on every client. */
export const SSO_GROUPS = ["admin", "operator", "viewer"] as const

/** One client of the realm: its id, how its tool signs in, the addon it follows, its hosts and the redirect URIs Keycloak allows. */
export interface SsoClient {
    readonly clientId: string
    readonly mode: "oidc" | "proxy"
    readonly addon: string
    readonly tools: readonly string[]
    readonly hosts: readonly string[]
    readonly redirectUris: readonly string[]
}

/** The layer of a host that picked Keycloak: the identity provider, the oauth2-proxy addon (absent: proxy-mode tools keep basic-auth), the clients. */
export interface SsoSetup {
    readonly provider: Addon
    readonly proxy: Addon | undefined
    readonly issuer: string
    readonly adminSeal: string
    readonly clients: readonly SsoClient[]
}

const plainHosts = (hosts: readonly string[]): string[] => [...new Set(hosts.filter((host) => !host.startsWith("*.")))]

const redirects = (sso: NonNullable<CatalogEntry["sso"]>, hosts: readonly string[]): string[] => hosts.map((host) => (sso.mode === "oidc" ? `https://${host}${sso.callback}` : `https://${host}/oauth2/callback`))

/** The clients the host's tools ask for: a catalog addon's UI (its tool host, a slice-1 kind's domains), a monitor's exposed components. */
const clientsOf = (config: HostConfig, withProxy: boolean): SsoClient[] => {
    const clients = new Map<string, { mode: "oidc" | "proxy"; addon: string; tools: string[]; hosts: string[]; sso: NonNullable<CatalogEntry["sso"]> }>()
    const add = (clientId: string, sso: NonNullable<CatalogEntry["sso"]>, addon: string, tool: string, hosts: readonly string[]): void => {
        if ((sso.mode !== "oidc" && sso.mode !== "proxy") || (sso.mode === "proxy" && !withProxy) || hosts.length === 0) return
        const found = clients.get(clientId) ?? { mode: sso.mode, addon, tools: [], hosts: [], sso }
        found.tools.push(tool)
        found.hosts.push(...hosts)
        clients.set(clientId, found)
    }
    for (const addon of config.addons) {
        const entryValue = addon.entry
        if (entryValue?.sso !== undefined && entryValue.ui !== undefined && entryValue.ui.auth !== "public") {
            const hosts = addon.kind === "catalog" ? catalogHosts(config, addon).filter((host) => host.auth !== "public" && host.scheme === "http").map((host) => host.host) : addon.domains
            add(addon.name, entryValue.sso, addon.name, entryValue.id, plainHosts(hosts))
        }
        if (addon.kind !== "monitor") continue
        for (const exposed of exposedHosts(addon)) {
            const known = componentEntry(config.catalog, addon.stack ?? addon.name, exposed.component)
            if (known?.sso === undefined || exposed.auth === "public") continue
            const id = known.sso.mode === "proxy" ? `${addon.name}-${known.sso.group ?? exposed.component}` : `${addon.name}-${exposed.component}`
            add(id, known.sso, addon.name, exposed.component, [exposed.host])
        }
    }
    return [...clients.entries()].map(([clientId, value]) => ({ clientId, mode: value.mode, addon: value.addon, tools: value.tools, hosts: [...new Set(value.hosts)], redirectUris: redirects(value.sso, [...new Set(value.hosts)]) })).sort((a, b) => a.clientId.localeCompare(b.clientId))
}

/** The layer, or undefined when the host has not picked Keycloak as its auth tool (then nothing of this module applies). */
export const ssoSetup = (config: HostConfig): SsoSetup | undefined => {
    if (config.categories.auth?.active !== "keycloak") return undefined
    const provider = config.addons.find((addon) => addon.entry?.id === "keycloak")
    if (provider?.entry === undefined) return undefined
    const proxy = config.addons.find((addon) => addon.entry?.id === "oauth2-proxy")
    // The issuer is the name Keycloak answers on: a domain the addon declares (an adopted Keycloak's own hostname), else its tool host.
    const base = provider.domains.find((domain) => !domain.startsWith("*.")) ?? toolHost(config.catalog, provider.entry, config.zone ?? "invalid")
    return { provider, proxy, issuer: `https://${base}/realms/${SSO_REALM}`, adminSeal: sealedPath(provider.name, "admin"), clients: clientsOf(config, proxy !== undefined) }
}

/** The swarm service the Keycloak addon runs as: the adopted one, else its stack's keycloak service. */
const providerService = (setup: SsoSetup): string => setup.provider.adopt ?? `${setup.provider.name}_keycloak`

/** The root-only file holding one client's secret on the host. */
export const clientSecretPath = (setup: SsoSetup, clientId: string): string => `${secretsDir(setup.provider.name)}/clients/${clientId}`

/** The marker the realm step leaves once the realm holds exactly these clients: its existence tells the plan nothing is to do. */
export const realmMarker = (setup: SsoSetup, host: string): string => `${secretsDir(setup.provider.name)}/ops-realm.${sha12(JSON.stringify({ host, issuer: setup.issuer, clients: setup.clients }))}`

/** The paths the probe checks for (existence only): the admin seal and the realm marker. */
export const ssoPaths = (config: HostConfig): string[] => {
    const setup = ssoSetup(config)
    return setup === undefined ? [] : [setup.adminSeal, realmMarker(setup, config.host)]
}

/** Whether the layer is live on this observation: picked, and the owner sealed the Keycloak admin. */
export const ssoLive = (config: HostConfig, context: Pick<ProviderContext, "observed">): SsoSetup | undefined => {
    const setup = ssoSetup(config)
    return setup !== undefined && context.observed.paths[setup.adminSeal] === true ? setup : undefined
}

/** What the edge puts in front of a proxy-mode host when the layer is live: the forward-auth middleware of its client's proxy. */
export interface SsoGuard {
    readonly clientId: string
    readonly middleware: string
    readonly address: string
    readonly proxyTarget: string
}

/** The service of one client's oauth2-proxy in the proxy addon's stack. */
const proxyService = (proxy: Addon, clientId: string): string => `${proxy.name}_${clientId}`

/** Per guarded host, its forward-auth; empty when the layer is not live or the host uses no oauth2-proxy. */
export const ssoGuards = (config: HostConfig, context: Pick<ProviderContext, "observed">): Map<string, SsoGuard> => {
    const setup = ssoLive(config, context)
    const guards = new Map<string, SsoGuard>()
    if (setup?.proxy === undefined) return guards
    for (const client of setup.clients.filter((entry) => entry.mode === "proxy")) {
        const target = `${proxyService(setup.proxy, client.clientId)}:4180`
        for (const host of client.hosts) guards.set(host, { clientId: client.clientId, middleware: `${client.clientId}-sso`, address: `http://${target}/`, proxyTarget: target })
    }
    return guards
}

/** The admin login every kcadm call of a step shares: the sealed user and password, the password in the environment only. */
const kcadmLines = (setup: SsoSetup): string[] => [
    `seal=${q(setup.adminSeal)}`,
    `[ -s "$seal" ] || { echo "HOST_NEEDS_SEAL: ${setup.provider.name}/admin (the Keycloak admin: its user, then its password)"; exit 4; }`,
    `cid=$(docker ps -q --filter label=com.docker.swarm.service.name=${q(providerService(setup))} | head -n1)`,
    `[ -n "$cid" ] || { echo ${q(`no running container of ${providerService(setup)}`)}; exit 3; }`,
    'kc_user=$(sed -n 1p "$seal")',
    'KC_CLI_PASSWORD=$(sed -n 2p "$seal"); export KC_CLI_PASSWORD',
    'kc_config="/tmp/starci-kcadm-$$.config"',
    // -e with no value hands the variable over from this environment: never in an argv, inside the container or here.
    'kc() { docker exec -e KC_CLI_PASSWORD "$cid" /opt/keycloak/bin/kcadm.sh "$@" --config "$kc_config"; }',
    "trap 'docker exec \"$cid\" rm -f \"$kc_config\" >/dev/null 2>&1 || true' EXIT",
    'kc config credentials --server http://localhost:8080 --realm master --user "$kc_user" >/dev/null',
    "unset KC_CLI_PASSWORD",
]

/** The script of the realm step: the realm, OTP, the groups, every client with its roles, mapper and sealed secret, the stale ones disabled. */
export const realmScript = (setup: SsoSetup, host: string): string => {
    const r = SSO_REALM
    const lines = [
        "set -euo pipefail",
        "umask 077",
        ...kcadmLines(setup),
        `kc get realms/${r} >/dev/null 2>&1 || { kc create realms -s realm=${r} -s enabled=true >/dev/null; echo "realm ${r} created"; }`,
        // OTP for every user: configuring it is a default required action, and the browser flow's conditional OTP then asks for it at each sign-in.
        `kc update authentication/required-actions/CONFIGURE_TOTP -r ${r} -s enabled=true -s defaultAction=true`,
        `groups=$(kc get groups -r ${r} --fields name --format csv --noquotes)`,
        ...SSO_GROUPS.map((group) => `printf '%s\\n' "$groups" | grep -qx ${group} || { kc create groups -r ${r} -s name=${group} >/dev/null; echo "group ${group} created"; }`),
        `install -d -m 0700 ${q(`${secretsDir(setup.provider.name)}/clients`)}`,
        // The mark of a client this host made: its description (a client attribute cannot be searched in Keycloak 26).
        `managed=${q(`managed by starci host ${host}`)}`,
        "client() {",
        "  local name=$1 uris=$2 id",
        `  id=$(kc get clients -r ${r} -q clientId="$name" --fields id --format csv --noquotes | head -n1)`,
        "  if [ -z \"$id\" ]; then",
        `    id=$(kc create clients -r ${r} -s clientId="$name" -s protocol=openid-connect -s publicClient=false -s standardFlowEnabled=true -s directAccessGrantsEnabled=false -s "redirectUris=$uris" -s 'webOrigins=["+"]' -s "description=\${managed}" -s 'attributes={"pkce.code.challenge.method":"S256"}' -i)`,
        '    echo "client $name created"',
        "  else",
        `    kc update "clients/$id" -r ${r} -s enabled=true -s "redirectUris=$uris" -s "description=\${managed}"`,
        '    echo "client $name updated"',
        "  fi",
        `  local roles; roles=$(kc get "clients/$id/roles" -r ${r} --fields name --format csv --noquotes)`,
        `  for role in ${SSO_GROUPS.join(" ")}; do`,
        `    printf '%s\\n' "$roles" | grep -qx "$role" || kc create "clients/$id/roles" -r ${r} -s name="$role" >/dev/null`,
        `    kc add-roles -r ${r} --gname "$role" --cclientid "$name" --rolename "$role" >/dev/null`,
        "  done",
        `  kc get "clients/$id/protocol-mappers/models" -r ${r} --fields name --format csv --noquotes | grep -qx roles || kc create "clients/$id/protocol-mappers/models" -r ${r} -s name=roles -s protocol=openid-connect -s protocolMapper=oidc-usermodel-client-role-mapper -s 'config={"claim.name":"roles","multivalued":"true","jsonType.label":"String","id.token.claim":"true","access.token.claim":"true","userinfo.token.claim":"true","usermodel.clientRoleMapping.clientId":"'"$name"'"}' >/dev/null`,
        `  local file=${q(`${secretsDir(setup.provider.name)}/clients`)}/"$name"`,
        `  kc get "clients/$id/client-secret" -r ${r} | sed -n 's/^ *"value" *: *"\\([^"]*\\)".*/\\1/p' | tr -d '\\n' > "$file.new"`,
        '  [ -s "$file.new" ] || { echo "no secret read for client $name"; exit 3; }',
        '  cmp -s "$file.new" "$file" 2>/dev/null && rm "$file.new" || mv "$file.new" "$file"',
        "}",
        ...setup.clients.map((client) => `client ${q(client.clientId)} ${q(JSON.stringify(client.redirectUris))}`),
        // A client this host made whose addon left the file: disabled, never deleted (its roles and mappings stay for a return).
        `wanted=${q(` ${setup.clients.map((client) => client.clientId).join(" ")} `)}`,
        `clients=$(kc get clients -r ${r} --fields clientId,description --format csv --noquotes)`,
        `for name in $(printf '%s
' "$clients" | grep -F ",$managed" | cut -d, -f1); do`,
        '  case "$wanted" in *" $name "*) continue ;; esac',
        `  id=$(kc get clients -r ${r} -q clientId="$name" --fields id --format csv --noquotes | head -n1)`,
        `  kc update "clients/$id" -r ${r} -s enabled=false && echo "client $name disabled"`,
        "done",
        `rm -f ${q(secretsDir(setup.provider.name))}/ops-realm.*`,
        `: > ${q(realmMarker(setup, host))}`,
        `echo "realm ${r}: ${String(setup.clients.length)} clients"`,
    ]
    return lines.join("\n")
}

const secretVariable = (clientId: string): string => `SECRET_${clientId.toUpperCase().replaceAll(/[^A-Z0-9]/g, "_")}`

/** The oauth2-proxy config of one proxy client, its two secrets filled on the host. */
export const proxyConfig = (setup: SsoSetup, client: SsoClient): string =>
    [
        'provider = "keycloak-oidc"',
        `oidc_issuer_url = "${setup.issuer}"`,
        `client_id = "${client.clientId}"`,
        'client_secret = "{{secret:client}}"',
        'cookie_secret = "{{secret:cookie}}"',
        `cookie_name = "_starci_${client.clientId.replaceAll("-", "_")}"`,
        `whitelist_domains = [${client.hosts.map((host) => `"${host}"`).join(", ")}]`,
        'email_domains = ["*"]',
        `allowed_roles = [${SSO_GROUPS.map((role) => `"${client.clientId}:${role}"`).join(", ")}]`,
        'code_challenge_method = "S256"',
        "reverse_proxy = true",
        "skip_provider_button = true",
        // Machines that send the addon's edge basic credentials (a monitor agent shipping metrics) still pass.
        'htpasswd_file = "/run/secrets/htpasswd"',
        `htpasswd_user_groups = ["role:${client.clientId}:viewer"]`,
        'http_address = "0.0.0.0:4180"',
        'upstreams = ["static://202"]',
        "",
    ].join("\n")

/** The proxies stack: one oauth2-proxy per proxy client on the edge network, each reading its rendered config and its addon's htpasswd. */
export const proxiesStack = (config: HostConfig, setup: SsoSetup, image: string): { readonly file: string; readonly render: string } => {
    const proxy = setup.proxy
    if (proxy === undefined) return { file: "", render: "" }
    const edge = config.edge?.network ?? "edge"
    const clients = setup.clients.filter((client) => client.mode === "proxy")
    const services = Object.fromEntries(
        clients.map((client) => [
            client.clientId,
            {
                image,
                command: ["--config=/run/secrets/proxy.cfg"],
                secrets: [
                    { source: `${client.clientId}-cfg`, target: "proxy.cfg" },
                    { source: `${client.clientId}-htpasswd`, target: "htpasswd" },
                ],
                networks: [edge],
                deploy: { replicas: 1, resources: { limits: { cpus: "0.2", memory: "64M" } }, restart_policy: { condition: "any", delay: "10s" }, labels: { [RENDER]: "RENDER" } },
            },
        ]),
    )
    const secrets = Object.fromEntries(clients.flatMap((client) => [[`${client.clientId}-cfg`, { external: true, name: `\${${secretVariable(client.clientId)}_CFG}` }], [`${client.clientId}-htpasswd`, { external: true, name: `\${${secretVariable(client.clientId)}_HTPASSWD}` }]]))
    const draft = stringify({ version: "3.8", services, secrets, networks: { [edge]: { external: true } } }, { lineWidth: 0 })
    const render = sha12(`${draft}${clients.map((client) => proxyConfig(setup, client)).join("")}`)
    return { file: draft.replaceAll("RENDER", render), render }
}

/** The step of the proxies: each client's cookie secret made once, its config rendered with its sealed client secret, its addon's htpasswd made, the stack deployed. */
const proxiesStep = (config: HostConfig, setup: SsoSetup, image: string, htpasswdImage: string): ApplyStep => {
    const proxy = setup.proxy
    if (proxy === undefined) throw new Error("the proxies step runs only for a setup with a proxy addon")
    const stack = proxiesStack(config, setup, image)
    const dir = secretsDir(proxy.name)
    const clients = setup.clients.filter((client) => client.mode === "proxy")
    const owners = [...new Set(clients.map((client) => client.addon))]
    const lines = ["set -euo pipefail", "umask 077", `install -d -m 0700 ${q(dir)}`]
    for (const owner of owners) lines.push(...authStep(owner, htpasswdImage).script.split("\n").filter((line) => line !== "set -euo pipefail" && line !== "echo auth ready"))
    for (const client of clients) {
        const secret = clientSecretPath(setup, client.clientId)
        const cookie = `${dir}/${client.clientId}.cookie`
        const cfg = `${dir}/${client.clientId}.cfg`
        const variable = secretVariable(client.clientId)
        lines.push(
            `[ -s ${q(secret)} ] || { echo "HOST_NEEDS_SEAL: ${client.clientId} has no client secret yet (the realm step makes it)"; exit 4; }`,
            `[ -s ${q(cookie)} ] || openssl rand -hex 16 | tr -d '\\n' > ${q(cookie)}`,
            "t=$(cat <<'STARCI_TEMPLATE'",
            proxyConfig(setup, client).trimEnd(),
            "STARCI_TEMPLATE",
            ")",
            `v=$(cat ${q(secret)}); t="\${t//"{{secret:client}}"/"$v"}"`,
            `v=$(cat ${q(cookie)}); t="\${t//"{{secret:cookie}}"/"$v"}"`,
            `printf '%s\\n' "$t" > ${q(cfg)}; unset t v`,
            `export ${variable}_CFG=${q(`${proxy.name}_${client.clientId}-cfg_`)}$(sha256sum < ${q(cfg)} | cut -c1-12); docker secret inspect "$${variable}_CFG" >/dev/null 2>&1 || docker secret create "$${variable}_CFG" - < ${q(cfg)} >/dev/null`,
            `export ${variable}_HTPASSWD=${q(`${proxy.name}_${client.clientId}-htpasswd_`)}$(sha256sum < ${q(`${authDir(client.addon)}/htpasswd`)} | cut -c1-12); docker secret inspect "$${variable}_HTPASSWD" >/dev/null 2>&1 || docker secret create "$${variable}_HTPASSWD" - < ${q(`${authDir(client.addon)}/htpasswd`)} >/dev/null`,
        )
    }
    lines.push(`docker network inspect ${q(config.edge?.network ?? "edge")} >/dev/null`, `docker stack deploy --prune -c - ${q(proxy.name)} <<'STARCI_STACK'`, stack.file.trimEnd(), "STARCI_STACK", `echo ${q(`${proxy.name} deployed at render ${stack.render}`)}`)
    return { id: `sso.${proxy.name}.deploy`, summary: `deploy the oauth2-proxies ${clients.map((client) => client.clientId).join(", ")} (stack ${proxy.name}) at render ${stack.render}`, root: true, script: lines.join("\n") }
}

const clientLines = (setup: SsoSetup): string[] => setup.clients.map((client) => `client ${client.clientId} (${client.mode === "oidc" ? "its own OIDC login" : "oauth2-proxy"}; ${client.addon}: ${client.tools.join(", ")}) redirect ${client.redirectUris.join(", ")}`)

/** The changes of the layer, after the addons and before the edge: the realm and its clients, then the proxies. None when not picked. */
export const planSso = (context: ProviderContext): Change[] => {
    const { config, observed, images } = context
    const setup = ssoSetup(config)
    if (setup === undefined) return []
    const subject = `sso ${setup.provider.name} realm ${SSO_REALM}`
    const head = [`issuer ${setup.issuer}; groups ${SSO_GROUPS.join(", ")} each mapped to the same role on every client; OTP required`, ...clientLines(setup)]
    const noProxy = setup.proxy === undefined ? ["no addon uses oauth2-proxy: the tools without a login of their own keep the edge basic-auth"] : []
    if (observed.paths[setup.adminSeal] !== true) {
        const fallback = `until then the edge keeps basic-auth on the tools without a login, and the tools with one keep their own local login`
        return [{ subject, action: "blocked", detail: [...head, ...noProxy, `needs owner seal: ${setup.provider.name}/admin, the Keycloak admin (its user, then its password): ssh ${config.ssh} 'sudo install -D -m 0600 /dev/stdin ${setup.adminSeal}' < <file holding the two lines>`, fallback], steps: [] }]
    }
    const changes: Change[] = []
    const marker = realmMarker(setup, config.host)
    if (observed.paths[marker] === true) changes.push({ subject, action: "none", detail: [...head, ...noProxy, "the realm holds these clients (applied)"], steps: [] })
    else changes.push({ subject, action: "update", detail: [...head, ...noProxy, `make the realm, its groups and these clients with kcadm in ${providerService(setup)}; each client secret sealed at ${secretsDir(setup.provider.name)}/clients/<client>, never printed; a client of this host whose addon left the file is disabled`], steps: [{ id: `sso.${setup.provider.name}.realm`, summary: `make the realm ${SSO_REALM} and its ${String(setup.clients.length)} clients in ${providerService(setup)} (kcadm; the admin from the seal, the secrets into root-only files)`, root: true, script: realmScript(setup, config.host) }] })
    const proxy = setup.proxy
    const proxyClients = setup.clients.filter((client) => client.mode === "proxy")
    if (proxy !== undefined && proxyClients.length > 0) {
        const image = images.oauth2Proxy ?? "quay.io/oauth2-proxy/oauth2-proxy:UNPINNED"
        const stack = proxiesStack(config, setup, image)
        const services = observed.services.filter((service) => service.stack === proxy.name)
        const rendered = services.length === proxyClients.length && services.every((service) => service.labels[RENDER] === stack.render && service.running >= Math.max(1, service.desired))
        const subjectProxy = `sso proxies ${proxy.name}`
        if (rendered) changes.push({ subject: subjectProxy, action: "none", detail: [`${String(services.length)} proxies at render ${stack.render}`], steps: [] })
        else changes.push({ subject: subjectProxy, action: services.length === 0 ? "create" : "update", ...(services.length === 0 ? { memoryMib: 64 * proxyClients.length } : {}), detail: [`one oauth2-proxy per proxy client: ${proxyClients.map((client) => client.clientId).join(", ")}`, services.length === 0 ? `no stack ${proxy.name}: deploy it at render ${stack.render}` : `render ${services[0]?.labels[RENDER] ?? "(none)"} -> ${stack.render}`], steps: [proxiesStep(config, setup, image, images.htpasswd)] })
    }
    return changes
}
