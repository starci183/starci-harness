import { isUtf8 } from "node:buffer"
import { createHash } from "node:crypto"
import { gunzipSync, gzipSync } from "node:zlib"
import { Refusal } from "../errors.js"

const BLOCK = 512
const SIZE_AT = 124
const SIZE_LENGTH = 12
const CHECKSUM_AT = 148
const CHECKSUM_LENGTH = 8
const MANIFEST = "package/package.json"
const MANIFEST_PATH = "package.json"
const SPACE = 0x20

const field = (header: Buffer, start: number, length: number): string => {
    const text = header.subarray(start, start + length).toString("utf8")
    const end = text.indexOf("\0")
    return end === -1 ? text : text.slice(0, end)
}

/** A header whose size and checksum say a body of `size` bytes follows. */
const resized = (header: Buffer, size: number): Buffer => {
    const next = Buffer.from(header)
    next.fill(0, SIZE_AT, SIZE_AT + SIZE_LENGTH)
    next.write(`${size.toString(8).padStart(SIZE_LENGTH - 1, "0")}\0`, SIZE_AT, "latin1")
    next.fill(SPACE, CHECKSUM_AT, CHECKSUM_AT + CHECKSUM_LENGTH)
    const sum = next.reduce((total, byte) => total + byte, 0)
    next.write(`${sum.toString(8).padStart(CHECKSUM_LENGTH - 2, "0")}\0 `, CHECKSUM_AT, "latin1")
    return next
}

const padded = (body: Buffer): Buffer => Buffer.concat([body, Buffer.alloc((BLOCK - (body.length % BLOCK)) % BLOCK)])

const TABLE = "starci-files.json"
const invalid = (message: string): Refusal => new Refusal("PUBLISH_LOCAL_TARBALL_UNREADABLE", message)
const digest = (body: Buffer): string => createHash("sha256").update(body).digest("hex")
type Edit = (path: string, text: string) => string | undefined

interface Entry {
    readonly path: string
    readonly header: Buffer
    readonly extension: Buffer[]
    readonly directory: boolean
    body: Buffer
}

interface Extended {
    path?: string
    size?: number
    readonly blocks: Buffer[]
}

/** PAX lengths count bytes including the decimal length and newline. Keep the metadata, except for size
 * which we write into the following file header after editing the bytes. */
const pax = (header: Buffer, bytes: Buffer): Extended => {
    const result: Extended = { blocks: [] }
    const keep: Buffer[] = []
    for (let at = 0; at < bytes.length;) {
        const space = bytes.indexOf(SPACE, at)
        const length = Number(bytes.toString("latin1", at, space))
        const end = at + length
        if (space < at || !Number.isSafeInteger(length) || end <= space + 1 || end > bytes.length || bytes[end - 1] !== 10) throw invalid("invalid PAX field length")
        const line = bytes.toString("utf8", space + 1, end - 1)
        if (line.startsWith("path=")) {
            if (result.path !== undefined) throw invalid("duplicate PAX path")
            result.path = line.slice(5)
        }
        if (line.startsWith("size=")) {
            if (result.size !== undefined || !/^size=[0-9]+$/u.test(line)) throw invalid("invalid PAX size")
            result.size = Number(line.slice(5))
        } else keep.push(bytes.subarray(at, end))
        at = end
    }
    const body = Buffer.concat(keep)
    if (body.length > 0) result.blocks.push(resized(header, body.length), padded(body))
    return result
}

const packagePath = (name: string, directory: boolean): string => {
    const path = name.slice("package/".length)
    if (!name.startsWith("package/") || path.includes("\\") || path.includes("\0") || path.includes("\uFFFD")) throw invalid("invalid package entry name")
    if (directory && path === "") return path
    const relative = directory ? path.replace(/\/$/u, "") : path
    const parts = relative.split("/")
    if (parts.some((part) => part === "" || part === "." || part === "..")) throw invalid("invalid package entry path")
    const root = parts[0]?.toLowerCase()
    if (root === TABLE || (root === MANIFEST_PATH && (directory || relative !== MANIFEST_PATH))) throw invalid("reserved package entry name")
    return relative
}

/** Read ordinary npm files, USTAR prefixes, local PAX headers and GNU long names. Refuse unsupported
 * entries and collisions before a callback sees any file. */
const unpack = (archive: Buffer): Entry[] => {
    const tar = gunzipSync(archive)
    const files: Entry[] = []
    const seen = new Set<string>()
    let extra: Extended | undefined
    let offset = 0
    while (offset + BLOCK <= tar.length) {
        const header = tar.subarray(offset, offset + BLOCK)
        if (header.every((byte) => byte === 0)) {
            if (extra !== undefined || !tar.subarray(offset).every((byte) => byte === 0)) throw invalid("incomplete tar entry")
            return files
        }
        const type = field(header, 156, 1)
        const rawSize = field(header, SIZE_AT, SIZE_LENGTH).trim()
        if (!/^[0-7]+$/u.test(rawSize)) throw invalid("invalid tar size")
        const size = extra?.size ?? Number.parseInt(rawSize, 8)
        const body = tar.subarray(offset + BLOCK, offset + BLOCK + size)
        offset += BLOCK + Math.ceil(size / BLOCK) * BLOCK
        if (body.length !== size || offset > tar.length) throw invalid("truncated tar entry")
        if (type === "x" || type === "L") {
            if (extra !== undefined) throw invalid("ambiguous tar metadata")
            extra = type === "x" ? pax(header, body) : { path: field(body, 0, body.length), blocks: [header, padded(body)] }
            continue
        }
        const directory = type === "5"
        if (!directory && type !== "" && type !== "0") throw invalid("unsupported package entry type")
        const prefix = field(header, 345, header[475] === 0 ? 130 : 155)
        const name = field(header, 0, 100)
        const path = packagePath(extra?.path ?? (prefix === "" ? name : prefix + "/" + name), directory)
        const key = path.normalize("NFC").toLowerCase()
        if (seen.has(key)) throw invalid("duplicate package entry")
        seen.add(key)
        files.push({ path, header, directory, body, extension: extra?.blocks ?? [] })
        extra = undefined
    }
    throw invalid("missing tar end marker")
}

const pack = (files: readonly Entry[]): Buffer => {
    const blocks = files.flatMap(({ header, extension, body }) => [...extension, resized(header, body.length), padded(body)])
    return gzipSync(Buffer.concat([...blocks, Buffer.alloc(BLOCK * 2)]))
}

const rewrite = (files: readonly Entry[], edit: Edit): string[] => {
    const edited: string[] = []
    for (const file of files) {
        if (file.directory || file.body.includes(0) || !isUtf8(file.body)) continue
        const text = edit(file.path, file.body.toString("utf8"))
        if (text === undefined) continue
        file.body = Buffer.from(text)
        edited.push(file.path)
    }
    return edited
}

/** Edit the text files of a packed copy. Binary bytes pass through unchanged. */
export const withEntries = (archive: Buffer, edit: Edit): { readonly archive: Buffer; readonly edited: readonly string[] } => {
    const files = unpack(archive)
    const edited = rewrite(files, edit)
    return { archive: pack(files), edited }
}

/**
 * An npm tarball with its `package/package.json` replaced by `edit` of its text, and each other text entry `others` rewrites (undefined
 * keeps it); every other entry is copied byte for byte. PUBLISH_LOCAL_TARBALL_UNREADABLE when the archive holds no manifest.
 */
export const withManifest = (archive: Buffer, edit: (text: string) => string, others: (path: string, text: string) => string | undefined = () => undefined): Buffer => {
    const done = withEntries(archive, (path, text) => (path === MANIFEST_PATH ? edit(text) : others(path, text)))
    if (!done.edited.includes(MANIFEST_PATH)) throw new Refusal("PUBLISH_LOCAL_TARBALL_UNREADABLE", `the packed tarball holds no ${MANIFEST}`)
    return done.archive
}

/** Stamp the exact bytes of every file after the publish edits. The root manifest covers the table,
 * so neither the manifest nor the table itself can participate in the table. */
export const withFileManifest = (archive: Buffer, edit: (text: string, files: string) => string, others?: Edit): Buffer => {
    const files = unpack(archive)
    const manifest = files.find((file) => file.path === MANIFEST_PATH)
    if (manifest === undefined || !isUtf8(manifest.body)) throw invalid("the packed tarball needs a readable package/package.json")
    const shipped = files.filter((file) => file !== manifest && !file.directory)
    if (others !== undefined) rewrite(shipped, others)
    const rows = shipped.toSorted((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0)
        .map((file) => JSON.stringify(file.path) + ":" + JSON.stringify(digest(file.body)))
    const body = Buffer.from("{" + rows.join(",") + "}\n")
    manifest.body = Buffer.from(edit(manifest.body.toString("utf8"), digest(body)))
    const header = Buffer.from(manifest.header)
    header.fill(0, 0, 100)
    header.fill(0, 345, 500)
    header.write("package/" + TABLE, 0, "utf8")
    return pack([...files, { path: TABLE, header, body, directory: false, extension: [] }])
}
