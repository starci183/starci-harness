import assert from "node:assert/strict"
import { inspect } from "node:util"
import { test } from "node:test"
import { isDomainError } from "@starci/common"
import { VendorCryptoError, vendorCrypto } from "./index.ts"
import type { AesCbcInput, VendorCryptoErrorCode, VendorCryptoUse } from "./index.ts"

const use: VendorCryptoUse = { vendor: "Acme", reason: "the checksum field", docs: "https://docs.acme.example/checksum" }
const acme = vendorCrypto(use)
const hex = (text: string): Buffer => Buffer.from(text, "hex")

const refusalOf = (run: () => unknown): VendorCryptoError => {
    try {
        run()
    } catch (error) {
        assert.ok(error instanceof VendorCryptoError, "the refusal is the package's own error")
        return error
    }
    return assert.fail("nothing was refused")
}

const assertRefused = (run: () => unknown, code: VendorCryptoErrorCode): VendorCryptoError => {
    const error = refusalOf(run)
    assert.equal(error.code, code)
    assert.equal(error.message, code)
    assert.equal(error.cause, undefined)
    assert.ok(isDomainError(error))
    return error
}

test("md5 gives the digests of the RFC 1321 test suite", () => {
    const suite: readonly (readonly [string, string])[] = [
        ["", "d41d8cd98f00b204e9800998ecf8427e"],
        ["a", "0cc175b9c0f1b6a831c399e269772661"],
        ["abc", "900150983cd24fb0d6963f7d28e17f72"],
        ["message digest", "f96b697d7cb7938d525a2f31aaf161d0"],
        ["abcdefghijklmnopqrstuvwxyz", "c3fcd3d76192e4007dfb496cca67e13b"],
        ["ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789", "d174ab98d277d9f5a5611c2c9f419d9f"],
        ["1234567890".repeat(8), "57edf4a22be3c955ac49da2e2107b67a"],
    ]
    for (const [text, digest] of suite) assert.equal(acme.md5(Buffer.from(text)).toString("hex"), digest)
})

// NIST SP 800-38A, appendix F.2. The vectors carry no padding, so PKCS#7 adds one whole block after their four.
const PLAINTEXT = hex(
    "6bc1bee22e409f96e93d7e117393172aae2d8a571e03ac9c9eb76fac45af8e5130c81c46a35ce411e5fbc1191a0a52eff69f2445df4f9b17ad2b417be66c3710",
)
const IV = hex("000102030405060708090a0b0c0d0e0f")
const VECTORS: readonly { readonly name: string; readonly key: string; readonly ciphertext: string }[] = [
    {
        name: "AES-128 (F.2.1, F.2.2)",
        key: "2b7e151628aed2a6abf7158809cf4f3c",
        ciphertext: "7649abac8119b246cee98e9b12e9197d5086cb9b507219ee95db113a917678b273bed6b8e3c1743b7116e69e222295163ff1caa1681fac09120eca307586e1a7",
    },
    {
        name: "AES-192 (F.2.3, F.2.4)",
        key: "8e73b0f7da0e6452c810f32b809079e562f8ead2522c6b7b",
        ciphertext: "4f021db243bc633d7178183a9fa071e8b4d9ada9ad7dedf4e5e738763f69145a571b242012fb7ae07fa9baac3df102e008b0e27988598881d920a9e64f5615cd",
    },
    {
        name: "AES-256 (F.2.5, F.2.6)",
        key: "603deb1015ca71be2b73aef0857d77811f352c073b6108d72d9810a30914dff4",
        ciphertext: "f58c4c04d6e5f1ba779eabfb5f7bfbd69cfc4e967edb808d679f777bc6702c7d39f23369a9d9bacfa530e26304231461b2eb05e2c39be9fcda6c19078c6a9d1b",
    },
]

for (const vector of VECTORS) {
    test(`${vector.name} encrypts to the published blocks, pads with PKCS#7 and decrypts back`, () => {
        const key = hex(vector.key)
        const sealed = acme.encryptAesCbc({ key, iv: IV, data: PLAINTEXT })
        assert.equal(sealed.subarray(0, PLAINTEXT.length).toString("hex"), vector.ciphertext)
        assert.equal(sealed.length, PLAINTEXT.length + 16)
        assert.deepEqual(acme.decryptAesCbc({ key, iv: IV, data: sealed }), PLAINTEXT)
    })
}

test("every length round-trips and gets one to sixteen bytes of padding", () => {
    const key = Buffer.alloc(32, 7)
    for (let length = 0; length <= 33; length += 1) {
        const data = Buffer.alloc(length, 1)
        const sealed = acme.encryptAesCbc({ key, iv: IV, data })
        assert.equal(sealed.length, (Math.floor(length / 16) + 1) * 16)
        assert.deepEqual(acme.decryptAesCbc({ key, iv: IV, data: new Uint8Array(sealed) }), data)
    }
})

test("a string is its UTF-8 bytes, never decoded from hex or base64, and lengths count bytes", () => {
    const text = "0123456789abcdef".repeat(2)
    const sealed = acme.encryptAesCbc({ key: text, iv: text.slice(16), data: "é" })
    assert.deepEqual(acme.decryptAesCbc({ key: Buffer.from(text), iv: Buffer.from(text.slice(16)), data: sealed }), Buffer.from("é", "utf8"))
    // Eight two-byte characters are a 16-byte key; sixteen are too long for an IV.
    assert.equal(acme.encryptAesCbc({ key: "é".repeat(8), iv: IV, data: "" }).length, 16)
    assertRefused(() => acme.encryptAesCbc({ key: text, iv: "é".repeat(16), data: "" }), "VENDOR_CRYPTO_IV_INVALID")
})

// Invented data, computed by us: no vendor's own example. How the key and the IV come from a name is one vendor's rule, so it lives here and not in the package.
test("a whole path: an MD5 text as an AES-256 key, its last half as the IV, base64 out", () => {
    const key = acme.md5("demo-user").toString("hex")
    assert.equal(key, "70b497ac5c606a67b013ceb2d90eb45b")
    const iv = key.slice(-16)
    assert.equal(iv, "b013ceb2d90eb45b")
    const sealed = acme.encryptAesCbc({ key, iv, data: "0901234567" }).toString("base64")
    assert.equal(sealed, "a86lR7Yd9w7y2CccZtOzlQ==")
    assert.equal(acme.decryptAesCbc({ key, iv, data: Buffer.from(sealed, "base64") }).toString("utf8"), "0901234567")
})

test("the object is frozen", () => {
    assert.ok(Object.isFrozen(acme))
})

test("a use without a vendor, a reason or an https document is refused at once, naming the field", () => {
    const cases: readonly (readonly [string, unknown])[] = [
        ["vendor", { ...use, vendor: "  " }],
        ["vendor", { ...use, vendor: 1 }],
        ["vendor", undefined],
        ["vendor", null],
        ["reason", { ...use, reason: "" }],
        ["reason", { vendor: use.vendor, docs: use.docs }],
        ["docs", { ...use, docs: "http://docs.acme.example" }],
        ["docs", { ...use, docs: "docs.acme.example" }],
        ["docs", { vendor: use.vendor, reason: use.reason }],
    ]
    for (const [field, given] of cases) {
        const error = assertRefused(() => vendorCrypto(given as VendorCryptoUse), "VENDOR_CRYPTO_USE_INVALID")
        assert.deepEqual(error.params, { field })
    }
})

const SECRET = "sEcReT-value-0123456789-abcdefgh"
const key = Buffer.from(SECRET)
const good: AesCbcInput = { key, iv: Buffer.from(SECRET.slice(0, 16)), data: Buffer.from(SECRET) }

test("a wrong key, IV or data is refused before node:crypto sees it", () => {
    for (const run of [acme.encryptAesCbc, acme.decryptAesCbc]) {
        for (const wrong of [key.subarray(0, 15), Buffer.alloc(33), SECRET.slice(0, 15), [SECRET], new ArrayBuffer(16), undefined]) {
            assertRefused(() => run({ ...good, key: wrong as Uint8Array }), "VENDOR_CRYPTO_KEY_INVALID")
        }
        for (const wrong of [key.subarray(0, 15), key.subarray(0, 17), SECRET.slice(0, 17), [SECRET], undefined]) {
            assertRefused(() => run({ ...good, iv: wrong as Uint8Array }), "VENDOR_CRYPTO_IV_INVALID")
        }
        assertRefused(() => run({ ...good, data: [SECRET] as unknown as Uint8Array }), "VENDOR_CRYPTO_DATA_INVALID")
    }
    assertRefused(() => acme.md5([SECRET] as unknown as Uint8Array), "VENDOR_CRYPTO_DATA_INVALID")
})

test("every failed decryption is the same error, whatever the cause", () => {
    const sealed = acme.encryptAesCbc(good)
    const badPadding = Buffer.from(sealed)
    badPadding.writeUInt8(badPadding.readUInt8(badPadding.length - 17) ^ 0xff, badPadding.length - 17)
    const failures = [
        { ...good, data: badPadding },
        { ...good, data: sealed.subarray(0, 17) },
        { ...good, data: Buffer.alloc(0) },
    ]
    const shown = failures.map((input) => {
        const error = assertRefused(() => acme.decryptAesCbc(input), "VENDOR_CRYPTO_DECRYPT_FAILED")
        assert.deepEqual(error.params, {})
        return JSON.stringify([error.name, error.message, error.code, error.params, Object.keys(error).sort()])
    })
    assert.equal(new Set(shown).size, 1)
})

test("no error text holds a key, an IV or data", () => {
    const errors = [
        refusalOf(() => acme.encryptAesCbc({ ...good, key: `${SECRET}!` })),
        refusalOf(() => acme.encryptAesCbc({ ...good, iv: key })),
        refusalOf(() => acme.encryptAesCbc({ ...good, data: [SECRET] as unknown as Uint8Array })),
        refusalOf(() => acme.decryptAesCbc(good)),
        refusalOf(() => acme.md5([SECRET] as unknown as Uint8Array)),
    ]
    const forms = [SECRET.slice(0, 6), key.toString("hex").slice(0, 12), key.toString("base64").slice(0, 8)]
    for (const error of errors) {
        const text = `${inspect(error)} ${JSON.stringify(error)} ${String(error.stack)}`
        for (const form of forms) assert.ok(!text.includes(form), `${error.code} shows an input`)
    }
})
