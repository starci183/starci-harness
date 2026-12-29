import { createHash } from "node:crypto"
import type { CursorLookup, CursorPosition } from "./pagination.contracts"

/** Upper bound on visible rows in one request. */
export const MAX_PAGE_SIZE: number = 100

/** Bounds the input before decoding the timestamp, UUID and list fingerprint. */
export const MAX_CURSOR_LENGTH: number = 256

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u

/** Binds both keys to their list without including the owner id. Queries still enforce ownership. */
export const encodeCursor = (scope: string, position: CursorPosition): string => {
    const keys = `${position.createdAt.toISOString()}|${position.id}`
    const fingerprint = createHash("sha256").update(`${scope}|${keys}`).digest("base64url")
    return Buffer.from(`${keys}|${fingerprint}`).toString("base64url")
}

/** Returns null for another list, malformed keys or noncanonical encodings. */
export const decodeCursor = (scope: string, cursor: string): CursorLookup => {
    if (cursor.length > MAX_CURSOR_LENGTH) return null
    const [timestamp, id] = Buffer.from(cursor, "base64url").toString().split("|")
    if (timestamp === undefined || id === undefined || !UUID.test(id)) return null
    const createdAt = new Date(timestamp)
    if (!Number.isFinite(createdAt.getTime())) return null
    const position = { createdAt, id }
    return encodeCursor(scope, position) === cursor ? position : null
}
