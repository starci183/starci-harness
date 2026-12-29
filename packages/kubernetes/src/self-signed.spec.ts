import { generateKeyPairSync, randomBytes, sign } from "node:crypto"

/** One DER value: the tag, the length and the content. */
const der = (tag: number, ...content: readonly Buffer[]): Buffer => {
    const body = Buffer.concat(content)
    const length: number[] = []
    for (let rest = body.byteLength; rest > 0; rest >>= 8) length.unshift(rest & 0xff)
    const head = body.byteLength < 128 ? [body.byteLength] : [0x80 | length.length, ...length]
    return Buffer.concat([Buffer.from([tag, ...head]), body])
}

const sequence = (...content: readonly Buffer[]): Buffer => der(0x30, ...content)
const set = (...content: readonly Buffer[]): Buffer => der(0x31, ...content)
const integer = (value: Buffer): Buffer => der(0x02, value)
const yes = der(0x01, Buffer.from([0xff]))
const bitString = (value: Buffer): Buffer => der(0x03, Buffer.from([0]), value)
const octetString = (value: Buffer): Buffer => der(0x04, value)
const utf8String = (value: string): Buffer => der(0x0c, Buffer.from(value, "utf8"))
const explicit = (index: number, content: Buffer): Buffer => der(0xa0 | index, content)

/** An object identifier: the first two arcs share a byte, each later arc is written in base 128. */
const oid = (dotted: string): Buffer => {
    const [first = 0, second = 0, ...arcs] = dotted.split(".").map(Number)
    const bytes = [first * 40 + second]
    for (const arc of arcs) {
        const digits = [arc & 0x7f]
        for (let rest = arc >> 7; rest > 0; rest >>= 7) digits.unshift(0x80 | (rest & 0x7f))
        bytes.push(...digits)
    }
    return der(0x06, Buffer.from(bytes))
}

/** A UTCTime, `YYMMDDHHMMSSZ`. */
const utcTime = (at: Date): Buffer => der(0x17, Buffer.from(`${at.toISOString().replace(/[-:T]/gu, "").slice(2, 14)}Z`, "ascii"))

const HOUR_MS = 3_600_000

/**
 * A key and a self-signed certificate for 127.0.0.1, made anew for each run so that no key is kept anywhere: X.509 v3, CN and SAN IP
 * 127.0.0.1, its own CA, valid from an hour ago for one day.
 */
export const selfSigned = (): { key: string; cert: string } => {
    const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" })
    const algorithm = sequence(oid("1.2.840.10045.4.3.2"))
    const name = sequence(set(sequence(oid("2.5.4.3"), utf8String("127.0.0.1"))))
    const from = Date.now() - HOUR_MS
    // A serial number is positive and has no leading zero byte.
    const serial = randomBytes(8)
    serial[0] = ((serial[0] ?? 0) & 0x3f) | 0x40
    const basicConstraints = sequence(oid("2.5.29.19"), yes, octetString(sequence(yes)))
    const subjectAltName = sequence(oid("2.5.29.17"), octetString(sequence(der(0x87, Buffer.from([127, 0, 0, 1])))))
    const toBeSigned = sequence(
        explicit(0, integer(Buffer.from([2]))),
        integer(serial),
        algorithm,
        name,
        sequence(utcTime(new Date(from)), utcTime(new Date(from + 24 * HOUR_MS))),
        name,
        publicKey.export({ type: "spki", format: "der" }),
        explicit(3, sequence(basicConstraints, subjectAltName)),
    )
    const certificate = sequence(toBeSigned, algorithm, bitString(sign("sha256", toBeSigned, privateKey)))
    const lines = certificate.toString("base64").match(/.{1,64}/gu) ?? []
    return { key: privateKey.export({ type: "pkcs8", format: "pem" }).toString(), cert: `-----BEGIN CERTIFICATE-----\n${lines.join("\n")}\n-----END CERTIFICATE-----\n` }
}
