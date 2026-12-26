import { invalidSpec } from "./errors.ts"

const DNS_LABEL = /^[a-z0-9](?:[-a-z0-9]*[a-z0-9])?$/u
const DNS_SUBDOMAIN = /^[a-z0-9](?:[-a-z0-9]*[a-z0-9])?(?:\.[a-z0-9](?:[-a-z0-9]*[a-z0-9])?)*$/u
const QUALIFIED_NAME = /^[A-Za-z0-9](?:[-A-Za-z0-9_.]*[A-Za-z0-9])?$/u
const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/u
const SECRET_KEY = /^[-._a-zA-Z0-9]+$/u
const QUANTITY = /^(?:\d+(?:\.\d+)?|\.\d+)(?:m|k|M|G|T|P|E|Ki|Mi|Gi|Ti|Pi|Ei)?$/u
const DIGEST = /@sha256:[a-f0-9]{64}$/u
const IMAGE = /^[a-z0-9]+(?:[._-][a-z0-9]+)*(?::\d+)?(?:\/[a-z0-9]+(?:(?:[._]|__|-+)[a-z0-9]+)*)*(?::[\w][\w.-]{0,127})?(?:@sha256:[a-f0-9]{64})?$/u

/** True for an RFC 1123 label: 1 to 63 lowercase letters, digits and inner dashes (a namespace, a Job, a container, a volume). */
export const isDnsLabel = (value: string): boolean => value.length <= 63 && DNS_LABEL.test(value)

/** True for an RFC 1123 subdomain: up to 253 characters of dot-joined labels (a Secret, a Deployment, a ServiceAccount). */
export const isDnsSubdomain = (value: string): boolean => value.length <= 253 && DNS_SUBDOMAIN.test(value)

/** True for a label or annotation key: an optional DNS-subdomain prefix and `/`, then a name of 1 to 63 characters. */
export const isQualifiedKey = (key: string): boolean => {
    const slash = key.indexOf("/")
    const prefix = slash === -1 ? null : key.slice(0, slash)
    const name = slash === -1 ? key : key.slice(slash + 1)
    if (prefix !== null && (prefix === "" || !isDnsSubdomain(prefix))) return false
    return name.length >= 1 && name.length <= 63 && QUALIFIED_NAME.test(name)
}

/** True for a label value: empty, or 1 to 63 letters, digits, `-`, `_` and `.`, starting and ending alphanumeric. */
export const isLabelValue = (value: string): boolean => value === "" || (value.length <= 63 && QUALIFIED_NAME.test(value))

/** True for a key under a prefix Kubernetes reserves for itself (`kubernetes.io`, `k8s.io` and their subdomains), except the recommended `app.kubernetes.io`. */
export const isReservedKey = (key: string): boolean => {
    const slash = key.indexOf("/")
    if (slash === -1) return false
    const prefix = key.slice(0, slash)
    if (prefix === "app.kubernetes.io") return false
    return ["kubernetes.io", "k8s.io"].some((reserved) => prefix === reserved || prefix.endsWith(`.${reserved}`))
}

/** True for an image reference pinned by digest (`registry/name@sha256:<64 hex>`). */
export const hasDigest = (image: string): boolean => DIGEST.test(image)

/** True for a resource quantity of the forms this package admits (`250m`, `0.5`, `512Mi`, `2Gi`). */
export const isQuantity = (value: string): boolean => QUANTITY.test(value)

/** Refuses a name that is not an RFC 1123 label. */
export const requireDnsLabel = (field: string, value: string): string => {
    if (!isDnsLabel(value)) throw invalidSpec(`${field} must be an RFC 1123 label (lowercase letters, digits and inner dashes, at most 63)`, { field })
    return value
}

/** Refuses a name that is not an RFC 1123 subdomain. */
export const requireDnsSubdomain = (field: string, value: string): string => {
    if (!isDnsSubdomain(value)) throw invalidSpec(`${field} must be an RFC 1123 subdomain (lowercase letters, digits, dashes and dots, at most 253)`, { field })
    return value
}

/** Refuses labels whose keys or values break the Kubernetes rules, or whose keys sit under a reserved prefix. */
export const requireLabels = (field: string, labels: Readonly<Record<string, string>>): Readonly<Record<string, string>> => {
    for (const [key, value] of Object.entries(labels)) {
        if (!isQualifiedKey(key) || isReservedKey(key)) throw invalidSpec(`${field} key is not a label key this package sets`, { field, key })
        if (!isLabelValue(value)) throw invalidSpec(`${field} value must be empty or 1 to 63 letters, digits, '-', '_' and '.'`, { field, key })
    }
    return labels
}

/** The most bytes the annotations of one object may hold (keys and values together), as the API counts them. */
export const MAX_ANNOTATION_BYTES = 262_144

/** Refuses annotation keys that break the rules or sit under a reserved prefix, and annotations past 256 KiB. */
export const requireAnnotations = (field: string, annotations: Readonly<Record<string, string>>): Readonly<Record<string, string>> => {
    let bytes = 0
    for (const [key, value] of Object.entries(annotations)) {
        if (!isQualifiedKey(key) || isReservedKey(key)) throw invalidSpec(`${field} key is not an annotation key this package sets`, { field, key })
        bytes += Buffer.byteLength(key) + Buffer.byteLength(value)
    }
    if (bytes > MAX_ANNOTATION_BYTES) throw invalidSpec(`${field} exceed 256 KiB`, { field })
    return annotations
}

/** Refuses an environment variable name that is not a C identifier. */
export const requireEnvName = (name: string): string => {
    if (!ENV_NAME.test(name)) throw invalidSpec("an environment variable name must be a C identifier", { field: "env", key: name })
    return name
}

/** Refuses a Secret data key Kubernetes would reject (`[-._a-zA-Z0-9]+`, at most 253, not `.` or `..`). */
export const requireSecretKey = (key: string): string => {
    if (key.length > 253 || key === "." || key === ".." || !SECRET_KEY.test(key)) throw invalidSpec("a Secret key must be 1 to 253 of [-._a-zA-Z0-9]", { field: "key" })
    return key
}

/** Refuses a quantity of a form this package does not admit. */
export const requireQuantity = (field: string, value: string): string => {
    if (!isQuantity(value)) throw invalidSpec(`${field} must be a quantity such as 250m, 0.5, 512Mi or 2Gi`, { field })
    return value
}

/** Refuses a value that is not a whole number within the bounds. */
export const requireWhole = (field: string, value: number, min: number, max: number): number => {
    if (!Number.isInteger(value) || value < min || value > max) throw invalidSpec(`${field} must be a whole number from ${String(min)} to ${String(max)}`, { field })
    return value
}

/**
 * Refuses an image that is malformed, or not pinned by digest unless `allowTag` is set; with `allowTag` the image still names an explicit
 * tag or a digest, and the tag is never `latest`.
 */
export const requireImage = (image: string, allowTag: boolean): string => {
    if (image.length > 512 || !IMAGE.test(image)) throw invalidSpec("image is not a valid image reference", { field: "image" })
    if (hasDigest(image)) return image
    if (!allowTag) throw invalidSpec("image must be pinned by digest (name@sha256:...) unless allowTag is set", { field: "image" })
    const lastSegment = image.slice(image.lastIndexOf("/") + 1)
    const colon = lastSegment.indexOf(":")
    if (colon === -1) throw invalidSpec("image must name an explicit tag when it has no digest", { field: "image" })
    if (lastSegment.slice(colon + 1) === "latest") throw invalidSpec("image tag latest is refused", { field: "image" })
    return image
}

/** Refuses a mount path that is not absolute, is the root, or climbs with `..`. */
export const requireMountPath = (field: string, path: string): string => {
    if (!path.startsWith("/") || path === "/" || path.split("/").includes("..") || path.includes(":") || path.length > 4096) {
        throw invalidSpec(`${field} must be an absolute path below / without '..' or ':'`, { field })
    }
    return path
}

/** Refuses a label selector that is empty, over-long or spans lines; its grammar is the API's to judge. */
export const requireSelector = (selector: string): string => {
    if (selector.trim() === "" || selector.length > 1024 || /[\r\n]/u.test(selector)) throw invalidSpec("labelSelector must be one non-empty line of at most 1024 characters", { field: "labelSelector" })
    return selector
}
