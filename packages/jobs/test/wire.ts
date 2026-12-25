import { connect, createServer } from "node:net"
import type { AddressInfo, Socket } from "node:net"
import { DataSource } from "typeorm"
import type { ProofStore } from "./world.ts"

/** A wire between an app and a server that a proof can cut or hold. */
export interface Wire {
    /** The port the app connects to. */
    readonly port: number
    /** Ends every connection and takes no new one, as a server that is gone. */
    cut(): void
    /** Lets everything through again. */
    mend(): void
    /** Called with each chunk that goes to the server; true: the answer to it never comes back, and the connection ends. */
    swallowAnswer: ((chunk: string) => boolean) | undefined
    /** Ends it for good. */
    close(): void
}

/** Lays a wire to a port of this computer. */
export const wireTo = async (target: number): Promise<Wire> => {
    const sockets = new Set<Socket>()
    const state = { open: true }
    const cutAll = (): void => { for (const socket of sockets) socket.destroy() }
    const server = createServer((from) => {
        if (!state.open) {
            from.destroy()
            return
        }
        const to = connect(target, "127.0.0.1")
        let swallow = false
        for (const socket of [from, to]) {
            sockets.add(socket)
            socket.on("error", () => undefined)
            socket.on("close", () => { sockets.delete(socket); from.destroy(); to.destroy() })
        }
        from.on("data", (chunk) => {
            if (wire.swallowAnswer?.(chunk.toString("latin1")) === true) swallow = true
            to.write(chunk)
        })
        // the server has answered, so what was asked is done; the one who asked never hears it
        to.on("data", (chunk) => { if (swallow) from.destroy(); else from.write(chunk) })
    })
    await new Promise<void>((resolve) => { server.listen(0, "127.0.0.1", resolve) })
    const wire: Wire = {
        port: (server.address() as AddressInfo).port,
        cut: () => { state.open = false; cutAll() },
        mend: () => { state.open = true },
        swallowAnswer: undefined,
        close: () => { state.open = false; cutAll(); server.close() },
    }
    return wire
}

/** A connection of the app's role to the store through a wire. */
export const throughWire = async (store: ProofStore, port: number): Promise<DataSource> => {
    const source = new DataSource({ ...store.manager.connection.options, port, extra: { max: 10 } } as ConstructorParameters<typeof DataSource>[0])
    await source.initialize()
    return source
}
