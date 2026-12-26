/**
 * A kubeconfig handed over as text, and a cluster reached through a tunnel. The text comes from a machine this process does not
 * trust: only inline certificates, keys and tokens are admitted, never a program to run, a file to read, a proxy or an unchecked
 * server, and nothing of the text reaches an error.
 */
import { isIP } from "node:net"
import { KubeConfig, loadYaml } from "@kubernetes/client-node"
import { isRecord } from "@starci/common"
import { KUBERNETES_ERROR_CODES, KubernetesError } from "./errors.ts"

/** Where the local end of a tunnel to the API server listens. */
export interface TunnelEndpoint {
    readonly host: string
    readonly port: number
}

/** A way to an API server that is not reachable directly: the caller's SSH forward. */
export interface ClusterTunnel {
    /** Asked before every call: reopen a dropped forward here and answer its local end. */
    endpoint(): Promise<TunnelEndpoint>
}

const CLUSTER_KEYS: ReadonlySet<string> = new Set(["server", "certificate-authority-data", "tls-server-name", "insecure-skip-tls-verify", "extensions"])
const USER_KEYS: ReadonlySet<string> = new Set(["client-certificate-data", "client-key-data", "token", "username", "password", "extensions"])

const refused = (detail: string, context: Readonly<Record<string, unknown>> = {}): KubernetesError =>
    new KubernetesError(KUBERNETES_ERROR_CODES.ConfigInvalid, { detail, context })

const entriesOf = (document: Record<string, unknown>, list: string, field: string): Record<string, unknown>[] => {
    const entries = document[list]
    if (!Array.isArray(entries)) throw refused(`the kubeconfig has no ${list}`)
    return entries.map((entry: unknown) => {
        const body = isRecord(entry) ? entry[field] : null
        if (!isRecord(body)) throw refused(`the kubeconfig holds a ${field} entry with nothing in it`)
        return body
    })
}

/** Refuses anything a text could use to reach outside itself. */
const requireInline = (text: string): void => {
    let document: unknown
    try {
        document = loadYaml(text)
    } catch {
        throw refused("the kubeconfig is not YAML")
    }
    if (!isRecord(document)) throw refused("the kubeconfig is not a document")
    for (const cluster of entriesOf(document, "clusters", "cluster")) {
        const other = Object.keys(cluster).find((key) => !CLUSTER_KEYS.has(key))
        if (other !== undefined) throw refused("a kubeconfig text may not hold this cluster field", { field: other })
        if (cluster["insecure-skip-tls-verify"] === true) throw refused("a kubeconfig text may not skip TLS verification", { field: "insecure-skip-tls-verify" })
        if (typeof cluster.server !== "string" || !cluster.server.startsWith("https://")) throw refused("the API server must be an https address", { field: "server" })
    }
    for (const user of entriesOf(document, "users", "user")) {
        const other = Object.keys(user).find((key) => !USER_KEYS.has(key))
        if (other !== undefined) throw refused("a kubeconfig text may hold only inline certificates, keys and tokens", { field: other })
    }
}

const withContext = (config: KubeConfig, context: string | undefined): KubeConfig => {
    if (context === undefined) return config
    if (config.getContextObject(context) === null) throw refused("the kubeconfig has no such context", { context })
    config.setCurrentContext(context)
    return config
}

/** The configuration of a kubeconfig text and, optionally, one of its contexts. */
export const loadKubeConfigText = (text: string, context?: string): KubeConfig => {
    requireInline(text)
    const config = new KubeConfig()
    try {
        config.loadFromString(text)
    } catch {
        throw refused("the kubeconfig could not be read")
    }
    return withContext(config, context)
}

/**
 * The same configuration pointed at a tunnel's local end. The server's certificate is still checked against the name the kubeconfig
 * gave the server; where that was an IP address, the certificate must hold the tunnel's host (k3s holds 127.0.0.1).
 */
export const throughEndpoint = (config: KubeConfig, endpoint: TunnelEndpoint): KubeConfig => {
    const cluster = config.getCurrentCluster()
    const user = config.getCurrentUser()
    if (cluster === null || user === null) throw refused("the kubeconfig's context names no cluster or user")
    const original = new URL(cluster.server).hostname.replace(/^\[|\]$/gu, "")
    const name = cluster.tlsServerName ?? (original !== endpoint.host && isIP(original) === 0 ? original : undefined)
    const host = isIP(endpoint.host) === 6 ? `[${endpoint.host}]` : endpoint.host
    const moved = new KubeConfig()
    moved.loadFromOptions({
        clusters: [{ ...cluster, server: `https://${host}:${String(endpoint.port)}`, ...(name === undefined ? {} : { tlsServerName: name }) }],
        users: [user],
        contexts: [{ name: config.getCurrentContext(), cluster: cluster.name, user: user.name }],
        currentContext: config.getCurrentContext(),
    })
    return moved
}
