import type { KubernetesApis, LogQuery } from "./client.ts"
import { mapApiFailure } from "./errors.ts"

/** The most characters of one line held while its end has not come; a longer line is handed on in pieces of this size. */
export const MAX_LOG_LINE_LENGTH = 1_048_576

/**
 * The lines of a followed log, one per iteration, without their line ends. An aborted signal returns; a stream lost before the pod
 * ended it throws the mapped failure (`KUBERNETES_UNAVAILABLE` for a dropped connection).
 */
export async function* followLog(apis: KubernetesApis, query: LogQuery): AsyncIterable<string> {
    const context = { namespace: query.namespace, name: query.pod }
    const aborted = (): boolean => query.signal?.aborted === true
    try {
        const stream = await apis.log.open(query)
        stream.setEncoding("utf8")
        let rest = ""
        for await (const chunk of stream) {
            const lines = `${rest}${String(chunk)}`.split("\n")
            rest = lines.pop() ?? ""
            yield* lines
            while (rest.length > MAX_LOG_LINE_LENGTH) {
                yield rest.slice(0, MAX_LOG_LINE_LENGTH)
                rest = rest.slice(MAX_LOG_LINE_LENGTH)
            }
        }
        if (rest !== "") yield rest
    } catch (error) {
        if (aborted()) return
        throw mapApiFailure(error, { operation: "pods.follow", sensitive: false, context })
    }
}
