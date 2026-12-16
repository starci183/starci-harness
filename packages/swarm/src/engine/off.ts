import { SWARM_ERROR_CODES, SwarmError } from "../errors.ts"
import type { EngineResponse, EngineStreamResponse, EngineTransport } from "./transport.ts"

/** The transport of `connection: { kind: "off" }`: every call refuses with SWARM_OFF and nothing is opened. */
export class OffEngineTransport implements EngineTransport {
    send(): Promise<EngineResponse> {
        return Promise.reject(new SwarmError(SWARM_ERROR_CODES.Off))
    }

    stream(): Promise<EngineStreamResponse> {
        return Promise.reject(new SwarmError(SWARM_ERROR_CODES.Off))
    }
}
