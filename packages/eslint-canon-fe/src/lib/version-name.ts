/**
 * Where a version hides in a name, for `no-version-in-name`. The back-end and the front-end canon each hold a copy, and
 * version-name.spec.ts refuses a difference between them: the two share no package of their own.
 *
 * Every test here prefers a miss to a false alarm, so a vendor's own word (`uuidV4`, `sigV4`, `/drive/v3/files`) passes. So does the
 * version of a vendor the app declares by its mark in `statics/vendors/`: an app that simulates that vendor's API names it as the vendor does.
 */
import { existsSync, readdirSync } from "node:fs"
import { dirname, isAbsolute, join } from "node:path"

/** Words whose own spelling ends in a version: a standard's or a vendor's, never ours to rename. */
const FOREIGN_BEFORE = ["uuid", "guid", "ip", "sig", "signature", "markdown", "captcha", "objects", "oauth", "tls"]

/** `v8` is the engine. */
const ENGINE = "8"

const FOREIGN_IN_IDENTIFIER = new RegExp(`(?:${FOREIGN_BEFORE.join("|")})_?v[0-9]+`, "gi")

const IDENTIFIER_VERSION = new RegExp(`(?:^|[a-z])V(?!${ENGINE}(?![0-9]))[0-9]+(?:$|[A-Z_])|_[Vv](?!${ENGINE}(?![0-9]))[0-9]+(?![a-z0-9])`)

/** Whether an identifier carries a version: `OrderV2`, `PLAN_V3`, `rows_v2`. */
export const identifierHasVersion = (name: string): boolean => IDENTIFIER_VERSION.test(name.replace(FOREIGN_IN_IDENTIFIER, ""))

const VERSION_WORD = /^v[0-9]{1,3}$/i

/** Whether one of these words is a version of ours: not the engine, not a semver (`v2.0`), not after a foreign word. */
const wordsHaveVersion = (text: string): boolean => {
  const parts = text.split(/([./:_\-#|])/)
  return parts.some((word, index) => {
    if (index % 2 !== 0 || !VERSION_WORD.test(word) || word.slice(1) === ENGINE) return false
    if (parts[index + 1] === "." && /^[0-9]+$/.test(parts[index + 2] ?? "")) return false
    return !FOREIGN_BEFORE.includes((parts[index - 2] ?? "").toLowerCase())
  })
}

/**
 * The vendors the app declares by their marks: the file names of `statics/vendors/` beside the `hfs.json` above the linted file. The walk
 * ends one folder above `cwd`, the side the lint runs in: nothing farther is the app's.
 */
export const declaredVendors = (file: string, cwd: string): string[] => {
  if (!isAbsolute(file)) return []
  for (let folder = dirname(file); ; folder = dirname(folder)) {
    if (existsSync(join(folder, "hfs.json"))) {
      const marks = join(folder, "statics", "vendors")
      return existsSync(marks) ? readdirSync(marks).map((name) => name.split(".")[0] ?? "").filter(Boolean) : []
    }
    if (folder === dirname(cwd) || dirname(folder) === folder) return []
  }
}

/** Whether a word starts here: not in the middle of another word, unless a capital opens it (`getSepayV2`). */
const startsWord = (text: string, at: number): boolean =>
  at === 0 || !/[a-z]/i.test(text.charAt(at - 1)) || (/[A-Z]/.test(text.charAt(at)) && /[a-z]/.test(text.charAt(at - 1)))

/** The text without each version that stands right after a declared vendor's name: `sepayV2Account` is judged as `sepayAccount`. */
export const withoutVendorVersions = (text: string, vendors: readonly string[]): string =>
  vendors.reduce((left, vendor) => {
    const words = vendor.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
    if (words.length === 0) return left
    const versioned = new RegExp(`(${words.join("[-_.:/]?")})[-_.:/]?v[0-9]+`, "gi")
    return left.replace(versioned, (all: string, name: string, at: number) => (startsWord(left, at) ? name : all))
  }, text)

/** A migration keeps the name it was applied under. */
const APPLIED_FOLDERS = new Set(["migrations", "node_modules", "__generated__"])

/**
 * The first part of a path, written from the folder the lint runs in, that carries a version: a folder (`v2/`, `home-v2/`)
 * or the file (`prices.v2.ts`, `CardV2.tsx`). Null when none does.
 */
export const versionedPathPart = (path: string): string | null => {
  const parts = path.split(/[\\/]/)
  if (parts.some((part) => APPLIED_FOLDERS.has(part))) return null
  return parts.find((part) => wordsHaveVersion(part) || part.split(/[.\-]/).some(identifierHasVersion)) ?? null
}

/** A picture or a film the app keeps: the key is judged by its file name, whatever folder it lies in. */
const MEDIA_KEY = /\.(?:png|jpe?g|webp|avif|gif|svg|mp4|webm)$/i

/** An address of somebody's host, a package name, or a sentence: none of them is a key the app declares. */
const NOT_A_KEY = /:\/\/|^@|\s|^[\w-]+(?:\.[\w-]+)*\.(?:com|io|org|net|ai|dev|vn)(?:[/:]|$)/

/** Whether a media key names a second version of a picture: `customers-v2.png`. */
export const mediaKeyHasVersion = (value: string): boolean =>
  !NOT_A_KEY.test(value) && MEDIA_KEY.test(value) && wordsHaveVersion((value.split("/").pop() ?? "").replace(MEDIA_KEY, ""))

/** Whether a string the app declares as a name (an event, a queue, a key, a route) carries a version. */
export const declaredNameHasVersion = (value: string): boolean => !NOT_A_KEY.test(value) && wordsHaveVersion(value)

/** The words of a name: `ORDER_PAID_EVENT`, `cacheKeyOf` and `jobName` split alike. */
const wordsOf = (name: string): string[] =>
  name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)

const DECLARES = new Set(["event", "events", "topic", "topics", "queue", "queues", "job", "jobs", "channel", "channels", "stream", "streams", "key", "keys"])

/** A name in the chain that says the value is somebody else's: a model id, a path or an address of a vendor, a header. */
const FOREIGN_HOLDER = new Set(["api", "apiversion", "model", "models", "version", "url", "uri", "path", "paths", "pattern", "endpoint", "host", "image", "header", "headers", "vendor"])

/**
 * Whether the names around a literal, nearest first, declare it as a name of the app's own. A path is not declared this way:
 * an app writes a vendor's paths as often as its own, so a route is judged where a decorator or a folder declares it.
 */
export const namesDeclare = (names: readonly string[], value: string): boolean => {
  if (value.startsWith("/")) return false
  const words = names.flatMap(wordsOf)
  return !words.some((word) => FOREIGN_HOLDER.has(word)) && words.some((word) => DECLARES.has(word))
}

/** Calls and decorators whose text argument is a route, an event, a queue or a job of the app's own. */
const DECLARING_DECORATORS = new Set(["Controller", "Get", "Post", "Put", "Patch", "Delete", "All", "Sse", "Processor", "InjectQueue", "OnEvent", "EventPattern", "MessagePattern", "SubscribeMessage", "WebSocketGateway"])
const DECLARING_CALLS = /^(?:emit|emitAsync|publish|registerQueue|registerFlowProducer|define\w*(?:Event|Queue|Job|Topic|Channel)s?)$/

/** Whether a call or a decorator of this name declares its text. */
export const calleeDeclares = (name: string, isDecorator: boolean): boolean => (isDecorator ? DECLARING_DECORATORS.has(name) : DECLARING_CALLS.test(name))
