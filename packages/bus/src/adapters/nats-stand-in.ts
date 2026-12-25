import { createServer } from "node:net"
import type { AddressInfo, Server, Socket } from "node:net"

/** One pull consumer: where it stands, what it was handed and has not acknowledged, and the pull it waits on. */
interface StandInConsumer {
    readonly name: string
    readonly filter: string
    next: number
    readonly unacknowledged: Map<number, number>
    pull: { readonly socket: Socket; readonly sid: string; readonly inbox: string; left: number } | null
}

const HEARTBEAT_MS = 1_000
/** An event nobody acknowledged is delivered again after this (30 seconds in NATS). */
const ACK_WAIT_MS = 5_000

/**
 * A stand-in for a NATS server with JetStream, for specs: it speaks the part of the wire protocol `NatsJetStreamTransportAdapter` uses, keeps its stream
 * over `stop()` and `start()` as a file store does, and records every event it was sent. It is no NATS: `nats-outage.spec.ts` runs the real one.
 */
export class NatsStandIn {
    /** The message ids of every publish that reached the server, a repeated one included; a report has none. */
    readonly published: string[] = []
    /** Requests other than a publish or an acknowledgement, by subject. */
    readonly requests: string[] = []
    readonly #log: { readonly subject: string; readonly header: string; readonly data: string; readonly id: string }[] = []
    readonly #consumers = new Map<string, StandInConsumer>()
    readonly #sockets = new Map<Socket, Map<string, string>>()
    #subjects: string[] | null = null
    #server: Server | null = null
    #port = 0
    #beat: ReturnType<typeof setInterval> | null = null

    /** Where a client reaches it; the same over a stop and a start. */
    get url(): string {
        return `nats://127.0.0.1:${String(this.#port)}`
    }

    async start(): Promise<void> {
        const server = createServer((socket) => { this.#accept(socket) })
        await new Promise<void>((resolve) => server.listen(this.#port, "127.0.0.1", resolve))
        this.#port = (server.address() as AddressInfo).port
        this.#server = server
        this.#beat = setInterval(() => { this.#tick() }, HEARTBEAT_MS)
    }

    /** Ends every connection and listens no more: an outage. */
    async stop(): Promise<void> {
        const server = this.#server
        this.#server = null
        if (this.#beat !== null) clearInterval(this.#beat)
        for (const socket of this.#sockets.keys()) socket.destroy()
        this.#sockets.clear()
        for (const consumer of this.#consumers.values()) consumer.pull = null
        if (server !== null) await new Promise<void>((resolve) => server.close(() => { resolve() }))
    }

    #accept(socket: Socket): void {
        const subscriptions = new Map<string, string>()
        this.#sockets.set(socket, subscriptions)
        socket.on("error", () => undefined)
        socket.on("close", () => this.#sockets.delete(socket))
        socket.write(`INFO ${JSON.stringify({ server_id: "stand-in", version: "2.11.0", proto: 1, headers: true, jetstream: true, max_payload: 1_048_576 })}\r\n`)
        let buffer = Buffer.alloc(0)
        socket.on("data", (chunk) => {
            buffer = Buffer.concat([buffer, chunk])
            for (let end = buffer.indexOf("\r\n"); end !== -1; end = buffer.indexOf("\r\n")) {
                const words = buffer.toString("utf8", 0, end).split(" ")
                const verb = (words[0] ?? "").toUpperCase()
                const size = verb === "PUB" || verb === "HPUB" ? Number(words.at(-1)) : 0
                const whole = end + 2 + (size > 0 || verb.endsWith("PUB") ? size + 2 : 0)
                if (buffer.length < whole) return
                const body = buffer.toString("utf8", end + 2, end + 2 + size)
                buffer = buffer.subarray(whole)
                if (verb === "PING") socket.write("PONG\r\n")
                else if (verb === "SUB") subscriptions.set(words.at(-1) ?? "", words[1] ?? "")
                else if (verb === "UNSUB" && words.length === 2) subscriptions.delete(words[1] ?? "")
                else if (verb === "PUB") this.#message(socket, words[1] ?? "", words.length === 4 ? words[2] : undefined, "", body)
                else if (verb === "HPUB") {
                    const header = Number(words.at(-2))
                    this.#message(socket, words[1] ?? "", words.length === 5 ? words[2] : undefined, body.slice(0, header), body.slice(header))
                }
            }
        })
    }

    #message(socket: Socket, subject: string, reply: string | undefined, header: string, body: string): void {
        if (subject.startsWith("$JS.ACK.")) { this.#acknowledge(subject, body); return }
        if (subject.startsWith("$JS.API.CONSUMER.MSG.NEXT.")) { this.#pull(socket, subject, reply ?? "", body); return }
        if (reply === undefined) return
        if (subject.startsWith("$JS.API.")) {
            this.requests.push(subject)
            this.#send(socket, reply, JSON.stringify(this.#api(subject.slice("$JS.API.".length), body)))
            return
        }
        const id = /Nats-Msg-Id: *(.+)\r\n/iu.exec(header)?.[1] ?? ""
        if (id !== "") this.published.push(id)
        const held = id === "" ? -1 : this.#log.findIndex((entry) => entry.id === id)
        if (held === -1) this.#log.push({ subject, header, data: body, id })
        this.#send(socket, reply, JSON.stringify({ stream: "SPEC", seq: held === -1 ? this.#log.length : held + 1, duplicate: held !== -1 }))
        this.#deliver()
    }

    #api(call: string, body: string): unknown {
        const missing = (code: number, description: string): unknown => ({ error: { code: 404, err_code: code, description } })
        const parsed = body === "" ? {} : JSON.parse(body) as { subjects?: string[]; config?: { durable_name?: string; filter_subject?: string } }
        if (call === "INFO") return { memory: 0, storage: 0, streams: 1, consumers: 0, limits: {}, api: { total: 0, errors: 0 } }
        if (call.startsWith("STREAM.")) {
            if (!call.startsWith("STREAM.INFO.")) this.#subjects = parsed.subjects ?? []
            if (this.#subjects === null) return missing(10_059, "stream not found")
            return { config: { name: "SPEC", subjects: this.#subjects }, state: { messages: this.#log.length } }
        }
        if (call.startsWith("CONSUMER.INFO.")) {
            const consumer = this.#consumers.get(call.split(".").at(-1) ?? "")
            return consumer === undefined ? missing(10_014, "consumer not found") : this.#consumerInfo(consumer)
        }
        const name = parsed.config?.durable_name ?? ""
        const consumer: StandInConsumer = { name, filter: parsed.config?.filter_subject ?? "", next: 1, unacknowledged: new Map(), pull: null }
        this.#consumers.set(name, consumer)
        return this.#consumerInfo(consumer)
    }

    #consumerInfo(consumer: StandInConsumer): unknown {
        return { stream_name: "SPEC", name: consumer.name, config: { durable_name: consumer.name, filter_subject: consumer.filter, ack_policy: "explicit" } }
    }

    #pull(socket: Socket, subject: string, inbox: string, body: string): void {
        const consumer = this.#consumers.get(subject.split(".").at(-1) ?? "")
        const sid = this.#sidOf(socket, inbox)
        if (consumer === undefined || sid === undefined) return
        consumer.pull = { socket, sid, inbox, left: (JSON.parse(body) as { batch?: number }).batch ?? 1 }
        this.#deliver()
    }

    #acknowledge(subject: string, body: string): void {
        const [, , , name = "", , sequence = ""] = subject.split(".")
        const consumer = this.#consumers.get(name)
        if (consumer === undefined) return
        const delay = /^-NAK \{"delay":(\d+)\}$/u.exec(body)?.[1]
        if (delay !== undefined) consumer.unacknowledged.set(Number(sequence), Date.now() - ACK_WAIT_MS + Number(delay) / 1_000_000)
        else if (body === "-NAK") consumer.unacknowledged.set(Number(sequence), 0)
        else consumer.unacknowledged.delete(Number(sequence))
    }

    /** Hands every consumer with an open pull what it has not seen, and again what it left unacknowledged for too long. */
    #deliver(): void {
        for (const consumer of this.#consumers.values()) {
            for (const [sequence, since] of consumer.unacknowledged) if (Date.now() - since > ACK_WAIT_MS) this.#hand(consumer, sequence)
            while (consumer.next <= this.#log.length && this.#hand(consumer, consumer.next)) consumer.next += 1
        }
    }

    #hand(consumer: StandInConsumer, sequence: number): boolean {
        const entry = this.#log[sequence - 1]
        const pull = consumer.pull
        if (entry !== undefined && entry.subject !== consumer.filter) return true
        if (entry === undefined || pull === null || pull.left === 0) return false
        pull.left -= 1
        consumer.unacknowledged.set(sequence, Date.now())
        const at = String(sequence)
        const reply = `$JS.ACK.SPEC.${consumer.name}.1.${at}.${at}.${String(Date.now())}000000.0`
        const [header, data] = [entry.header === "" ? "NATS/1.0\r\n\r\n" : entry.header, entry.data]
        const [headerSize, size] = [Buffer.byteLength(header), Buffer.byteLength(header + data)]
        pull.socket.write(`HMSG ${entry.subject} ${pull.sid} ${reply} ${String(headerSize)} ${String(size)}\r\n${header}${data}\r\n`)
        return true
    }

    #tick(): void {
        const status = "NATS/1.0 100 Idle Heartbeat\r\n\r\n"
        const size = String(status.length)
        for (const { pull } of this.#consumers.values()) pull?.socket.write(`HMSG ${pull.inbox} ${pull.sid} ${size} ${size}\r\n${status}\r\n`)
        this.#deliver()
    }

    #sidOf(socket: Socket, subject: string): string | undefined {
        const matches = (pattern: string): boolean => pattern === subject || (pattern.endsWith("*") && subject.startsWith(pattern.slice(0, -1)))
        return [...(this.#sockets.get(socket) ?? [])].find(([, pattern]) => matches(pattern))?.[0]
    }

    #send(socket: Socket, subject: string, data: string): void {
        const sid = this.#sidOf(socket, subject)
        if (sid !== undefined) socket.write(`MSG ${subject} ${sid} ${String(Buffer.byteLength(data))}\r\n${data}\r\n`)
    }
}
