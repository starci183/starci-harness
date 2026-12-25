import type { RunNats } from "../contracts"
import { httpOk, waitUntil } from "../health"
import type { ServiceDefinition, ServiceNet, ServiceTarget } from "./definition"

/** The client port of the NATS image: the port the app under test connects to, through toxiproxy. */
export const NATS_CLIENT_PORT = 4222
/** The monitoring port of the NATS image: read by the world directly, for readiness only. */
export const NATS_MONITOR_PORT = 8222
/** JetStream keeps its files in the container's own `/dev/shm`, which a restart empties. */
const STORE_DIR = "/dev/shm/jetstream"
const RESTART_TIMEOUT_MS = 60_000

const healthy = (net: ServiceNet, port: number): Promise<boolean> => httpOk(net.fetch, `http://127.0.0.1:${String(port)}/healthz?js-enabled-only=true`)

/**
 * Restarts the slot's NATS without any stream, consumer, bucket or message, and waits until JetStream answers: every client loses its connection, as when
 * a server comes back on an empty disk. A restart may publish other host ports, so they are read anew; the proxy reaches the container by its name.
 */
export const restartNatsEmpty = async (net: ServiceNet, container: string): Promise<void> => {
    await net.docker.run(["restart", "--time", "2", container])
    await waitUntil(
        `nats (${container}) after it lost its data`,
        async () => {
            const port = await net.docker.hostPort(container, NATS_MONITOR_PORT)
            return port !== null && healthy(net, port)
        },
        { timeoutMs: RESTART_TIMEOUT_MS, intervalMs: 100, pause: net.pause },
    )
}

/** What a run and every spec file start from; a server without a stream (a bucket is one too) is left as it is, so only a spec that used it costs a restart. */
const ensureEmpty = async (target: ServiceTarget): Promise<void> => {
    const { net, container } = target
    const port = await net.docker.hostPort(container, NATS_MONITOR_PORT)
    if (port !== null) {
        const response = await net.fetch(`http://127.0.0.1:${String(port)}/jsz`)
        const state: unknown = response.ok ? await response.json() : null
        if (typeof state === "object" && state !== null && "streams" in state && state.streams === 0) return
    }
    await restartNatsEmpty(net, container)
}

/**
 * NATS with JetStream: the stack definition's image, one container per data slot, because subjects, streams and a loss of data are global to a server. The
 * client port is the proxied endpoint; every spec file starts on an empty server.
 */
export const natsService: ServiceDefinition<RunNats> = {
    name: "nats",
    port: NATS_CLIENT_PORT,
    extraPorts: [NATS_MONITOR_PORT],
    scope: "namespace",
    newSecrets: () => ({}),
    spec: () => ({ env: {}, command: ["nats-server", "--jetstream", "--store_dir", STORE_DIR, "--http_port", String(NATS_MONITOR_PORT)] }),
    ready: async (target) => {
        const port = target.extraPorts?.[NATS_MONITOR_PORT]
        return port !== undefined && healthy(target.net, port)
    },
    provision: async (target) => {
        await ensureEmpty(target)
        return { run: {} }
    },
    reset: (target) => ensureEmpty(target),
    deprovision: (target) => target.net.docker.remove(target.container),
}
