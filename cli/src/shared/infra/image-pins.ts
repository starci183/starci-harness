import { parseAllDocuments } from "yaml"

/**
 * The image pins of a tree and what their registries say of them (`starci app images verify`). A pin is `name[:tag]@sha256:<hex>`, or a YAML
 * mapping holding `repository` and `digest` (with `registry` and `tag` where the chart splits them). Only manifests are asked for.
 */

export interface ImagePin {
    /** The reference as `[registry/]repository[:tag]@sha256:<hex>`. */
    readonly image: string
    readonly host: string
    readonly repository: string
    readonly tag: string | undefined
    readonly digest: string
    readonly files: readonly string[]
}

export type PinState = "ok" | "rebuilt" | "gone" | "unanswered"

export interface PinVerdict {
    readonly pin: ImagePin
    readonly state: PinState
    readonly why?: string | undefined
}

/** What a registry says of one reference: the digest it holds, that it holds none, or why the question got no answer. */
export type Answer = { readonly digest: string | undefined } | "absent" | { readonly unanswered: string }

export type Ask = (host: string, repository: string, reference: string) => Promise<Answer>

// Fixtures hold made-up digests; the check cache holds no image reference of the tree.
const SKIPPED = /(^|\/)(node_modules|tests?|fixtures|__snapshots__|dist)\/|^\.starcistacks\/cache\/|package-lock\.json$/

export const isPinFile = (file: string): boolean => file !== "" && !SKIPPED.test(file)

const REFERENCE = /(?<![\w./:@-])((?:[a-z0-9][a-z0-9.-]*(?::\d+)?\/)?[a-z0-9][a-z0-9._/-]*?)(?::([A-Za-z0-9_][\w.-]{0,127}))?@(sha256:[0-9a-f]{64})/g

/** A digest of one repeated character is a placeholder, never a published image. */
const placeholder = (digest: string): boolean => /^sha256:(.)\1{63}$/.test(digest)

/** A chart's `tag: <tag>@sha256:` names no image by itself: the mapping holds the repository, and `splitPins` reads it there. */
const bareVersion = (name: string): boolean => /^v?\d+(\.\d+)*(-[\w.-]+)?$/.test(name)

const pinOf = (name: string, tag: string | undefined, digest: string, file: string): ImagePin => {
    const [first = "", ...rest] = name.split("/")
    const hosted = rest.length > 0 && (first.includes(".") || first.includes(":") || first === "localhost")
    const named = hosted ? rest.join("/") : name
    const host = hosted && first !== "docker.io" ? first : "registry-1.docker.io"
    const repository = host === "registry-1.docker.io" && !named.includes("/") ? `library/${named}` : named
    return { image: `${name}${tag === undefined ? "" : `:${tag}`}@${digest}`, host, repository, tag, digest, files: [file] }
}

const text = (value: unknown): string | undefined => (typeof value === "string" && value !== "" ? value : undefined)

/** The pins of the mappings that split an image into `registry`, `repository`, `tag` and `digest`. */
const splitPins = (node: unknown, file: string, found: ImagePin[]): void => {
    if (typeof node !== "object" || node === null) return
    if (!Array.isArray(node)) {
        const map = node as Record<string, unknown>
        const repository = text(map.repository)
        const [tag, inTag] = text(map.tag)?.split("@") ?? []
        const digest = text(map.digest) ?? inTag
        if (repository !== undefined && digest !== undefined && /^sha256:[0-9a-f]{64}$/.test(digest) && !repository.includes("@")) {
            const registry = text(map.registry)
            found.push(pinOf(registry === undefined ? repository : `${registry}/${repository}`, tag, digest, file))
        }
    }
    for (const value of Object.values(node)) splitPins(value, file, found)
}

/** Every pin of `sources`, one per tag and digest of a repository, with all the files that hold it. */
export const pinsOf = (sources: readonly { readonly file: string; readonly text: string }[]): readonly ImagePin[] => {
    const found: ImagePin[] = []
    for (const source of sources) {
        for (const match of source.text.matchAll(REFERENCE)) {
            const name = match[1] ?? ""
            if (match[2] !== undefined || !bareVersion(name)) found.push(pinOf(name, match[2], match[3] ?? "", source.file))
        }
        if (!/\.ya?ml$/.test(source.file) || !source.text.includes("repository:")) continue
        // A Helm template is not YAML: its documents carry errors and are left to the text search above.
        for (const document of parseAllDocuments(source.text)) if ("errors" in document && document.errors.length === 0) splitPins(document.toJS(), source.file, found)
    }
    const merged = new Map<string, ImagePin>()
    for (const pin of found) {
        if (placeholder(pin.digest)) continue
        const key = `${pin.host}/${pin.repository}:${pin.tag ?? ""}@${pin.digest}`
        const held = merged.get(key)
        merged.set(key, held === undefined ? pin : { ...held, files: [...new Set([...held.files, ...pin.files])] })
    }
    return [...merged.values()]
}

const judge = async (pin: ImagePin, ask: Ask): Promise<PinVerdict> => {
    const pinned = await ask(pin.host, pin.repository, pin.digest)
    if (pinned === "absent") return { pin, state: "gone" }
    if ("unanswered" in pinned) return { pin, state: "unanswered", why: pinned.unanswered }
    if (pin.tag === undefined) return { pin, state: "ok" }
    const tagged = await ask(pin.host, pin.repository, pin.tag)
    const moved = tagged === "absent" || ("digest" in tagged && tagged.digest !== undefined && tagged.digest !== pin.digest)
    return { pin, state: moved ? "rebuilt" : "ok" }
}

export const judgePins = async (pins: readonly ImagePin[], ask: Ask): Promise<readonly PinVerdict[]> => {
    const verdicts: PinVerdict[] = []
    // One at a time: a burst of questions is what a registry limits.
    for (const pin of pins) verdicts.push(await judge(pin, ask))
    return verdicts
}

const ACCEPT = [
    "application/vnd.oci.image.index.v1+json",
    "application/vnd.oci.image.manifest.v1+json",
    "application/vnd.docker.distribution.manifest.list.v2+json",
    "application/vnd.docker.distribution.manifest.v2+json",
].join(", ")

/** The anonymous token the registry's own challenge names. */
const anonymousToken = async (challenge: string, get: typeof fetch): Promise<string | undefined> => {
    if (!/^bearer /i.test(challenge)) return undefined
    const fields = new Map<string, string>([...challenge.matchAll(/(\w+)="([^"]*)"/g)].map((match) => [match[1] ?? "", match[2] ?? ""]))
    const realm = fields.get("realm")
    if (!realm?.startsWith("https://")) return undefined
    const url = new URL(realm)
    for (const key of ["service", "scope"]) {
        const value = fields.get(key)
        if (value !== undefined) url.searchParams.set(key, value)
    }
    const response = await get(url, { signal: AbortSignal.timeout(20_000) })
    if (!response.ok) return undefined
    const body = (await response.json()) as { token?: unknown; access_token?: unknown }
    return text(body.token) ?? text(body.access_token)
}

/** Asks a registry's v2 API for one manifest with HEAD. Only a 404 says the manifest is absent; every other failure leaves the question open. */
export const registryAsk = (get: typeof fetch): Ask => async (host, repository, reference) => {
    const url = `https://${host}/v2/${repository}/manifests/${reference}`
    const head = (token?: string): Promise<Response> =>
        get(url, { method: "HEAD", headers: { accept: ACCEPT, ...(token === undefined ? {} : { authorization: `Bearer ${token}` }) }, signal: AbortSignal.timeout(20_000) })
    try {
        let response = await head()
        if (response.status === 401) {
            const token = await anonymousToken(response.headers.get("www-authenticate") ?? "", get)
            if (token === undefined) return { unanswered: `${host} gives no anonymous token` }
            response = await head(token)
        }
        if (response.status === 404) return "absent"
        if (!response.ok) return { unanswered: `${host} answered ${String(response.status)}` }
        return { digest: response.headers.get("docker-content-digest") ?? undefined }
    } catch {
        return { unanswered: `${host} did not answer` }
    }
}
