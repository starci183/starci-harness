import { createCipheriv, createDecipheriv, createHash } from "node:crypto"
import { types } from "node:util"
import { VendorCryptoError, type VendorCryptoErrorCode } from "./error.ts"

/** Who demands the weak format, why, and where the vendor says so. */
export interface VendorCryptoUse {
    /** The outside vendor whose API demands the format. */
    readonly vendor: string
    /** What of that API needs it, for example the field. */
    readonly reason: string
    /** The https address of the vendor's document that demands it. */
    readonly docs: string
}

/**
 * Bytes, or a string read as its UTF-8 bytes. A string is never decoded from hex or base64, so a 32-character hex string is 32 bytes: an
 * AES-256 key, which is what some vendor documents mean. To use the bytes a hex or base64 text stands for, decode it first
 * (`Buffer.from(text, "hex")`).
 */
export type VendorBytes = string | Uint8Array

/** The values of one AES-CBC call. Lengths count bytes, after a string is read as UTF-8. Encoding an answer is the caller's. */
export interface AesCbcInput {
    /** 16, 24 or 32 bytes, for AES-128, AES-192 or AES-256. */
    readonly key: VendorBytes
    /** Exactly 16 bytes. */
    readonly iv: VendorBytes
    /** Plaintext to encrypt, or ciphertext to decrypt (ciphertext received as base64 or hex is decoded by the caller first). */
    readonly data: VendorBytes
}

/**
 * The formats of one vendor. Use them only for what that vendor's API demands, never for passwords, tokens, signatures or data of our own.
 * MD5 is broken as a hash, and CBC gives no integrity: a changed ciphertext can decrypt without an error.
 */
export interface VendorCrypto {
    /** The 16-byte MD5 digest of `data`; a string is its UTF-8 bytes. */
    readonly md5: (data: VendorBytes) => Buffer
    /** AES-CBC with PKCS#7 padding. */
    readonly encryptAesCbc: (input: AesCbcInput) => Buffer
    /** The reverse of `encryptAesCbc`. Every failure to decrypt is the one code `VENDOR_CRYPTO_DECRYPT_FAILED`. */
    readonly decryptAesCbc: (input: AesCbcInput) => Buffer
}

const KEY_BYTES: readonly number[] = [16, 24, 32]
const IV_BYTES = 16

const refuse = (code: VendorCryptoErrorCode): never => {
    throw new VendorCryptoError({ code })
}

const isText = (value: unknown): boolean => typeof value === "string" && value.trim() !== ""

const isHttps = (value: unknown): boolean => typeof value === "string" && URL.canParse(value) && new URL(value).protocol === "https:"

const assertUse = (use: VendorCryptoUse): void => {
    // A JavaScript caller may pass anything, so the declaration is read as unknown.
    const given = (use as Partial<Record<keyof VendorCryptoUse, unknown>> | null | undefined) ?? {}
    const checks = { vendor: isText(given.vendor), reason: isText(given.reason), docs: isHttps(given.docs) }
    for (const [field, valid] of Object.entries(checks)) {
        if (!valid) throw new VendorCryptoError({ code: "VENDOR_CRYPTO_USE_INVALID", params: { field } })
    }
}

// node:crypto quotes a value of a wrong type in its own error text, so every value is checked and read before it gets there.
const bytesOf = (value: unknown, code: VendorCryptoErrorCode, lengths?: readonly number[]): Uint8Array => {
    const bytes = typeof value === "string" ? Buffer.from(value, "utf8") : value
    if (!types.isUint8Array(bytes) || (lengths !== undefined && !lengths.includes(bytes.byteLength))) return refuse(code)
    return bytes
}

const read = (input: AesCbcInput): { algorithm: string; key: Uint8Array; iv: Uint8Array; data: Uint8Array } => {
    const key = bytesOf(input.key, "VENDOR_CRYPTO_KEY_INVALID", KEY_BYTES)
    const iv = bytesOf(input.iv, "VENDOR_CRYPTO_IV_INVALID", [IV_BYTES])
    const data = bytesOf(input.data, "VENDOR_CRYPTO_DATA_INVALID")
    return { algorithm: `aes-${String(key.byteLength * 8)}-cbc`, key, iv, data }
}

const methods: VendorCrypto = Object.freeze({
    md5: (data: VendorBytes): Buffer => createHash("md5").update(bytesOf(data, "VENDOR_CRYPTO_DATA_INVALID")).digest(),
    encryptAesCbc: (input: AesCbcInput): Buffer => {
        const { algorithm, key, iv, data } = read(input)
        const cipher = createCipheriv(algorithm, key, iv)
        return Buffer.concat([cipher.update(data), cipher.final()])
    },
    decryptAesCbc: (input: AesCbcInput): Buffer => {
        const { algorithm, key, iv, data } = read(input)
        const decipher = createDecipheriv(algorithm, key, iv)
        try {
            return Buffer.concat([decipher.update(data), decipher.final()])
        } catch {
            // No cause: what node:crypto says about padding would be an oracle.
            return refuse("VENDOR_CRYPTO_DECRYPT_FAILED")
        }
    },
})

/**
 * MD5 and AES-CBC for a format an outside vendor's API demands; it throws `VENDOR_CRYPTO_USE_INVALID` at once unless the vendor, the reason
 * and the https address of the vendor's document are given. Never use it for passwords, tokens, signatures or data of our own.
 *
 * ```ts
 * const acme = vendorCrypto({ vendor: "Acme Pay", reason: "the checksum field of a payment request", docs: "https://docs.acme.example/checksum" })
 * const checksum = acme.md5(body).toString("hex")
 * ```
 */
export function vendorCrypto(use: VendorCryptoUse): VendorCrypto {
    assertUse(use)
    return methods
}
