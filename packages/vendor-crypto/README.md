# @starci/vendor-crypto

MD5 and AES-CBC for a format an outside vendor's API demands. The back-end lint refuses both (`sonarjs/hashing`, `sonarjs/encryption-secure-mode`) and no app switches that off; this package is the one door.

**Only for what the vendor demands.** Never for passwords, tokens, signatures or data of our own. MD5 is broken as a hash. CBC gives no integrity: a changed ciphertext can decrypt without an error, so trust nothing for having decrypted. No other weak algorithm is offered.

```ts
import { vendorCrypto } from "@starci/vendor-crypto"

const acme = vendorCrypto({ vendor: "Acme Pay", reason: "the checksum field of a payment request", docs: "https://docs.acme.example/checksum" })

const checksum = acme.md5(body).toString("hex")
const sealed = acme.encryptAesCbc({ key, iv, data }).toString("base64")
const opened = acme.decryptAesCbc({ key, iv, data: Buffer.from(sealed, "base64") })
```

## API

`vendorCrypto({ vendor, reason, docs })` needs all three: `vendor` and `reason` not blank, `docs` an https address of the vendor's document. It answers a frozen object:

| method | takes | answers |
|---|---|---|
| `md5(data)` | bytes or a string | the 16-byte digest |
| `encryptAesCbc({ key, iv, data })` | a key of 16, 24 or 32 bytes, an IV of 16 bytes, data | ciphertext, PKCS#7 padded |
| `decryptAesCbc({ key, iv, data })` | the same | plaintext |

Each input is bytes (`Buffer` or `Uint8Array`) or a string. **A string is read as its UTF-8 bytes, never decoded from hex or base64**, and the length limits count bytes: a 32-character hex string is a 32-byte key, which is what some vendor documents mean. Decode first when the text stands for bytes (`Buffer.from(text, "hex")`). Answers are `Buffer`; hex and base64 are the caller's. There is no default vendor, global switch or environment variable.

## Errors

Every refusal is a `VendorCryptoError`, a `DomainError` of `@starci/common`. Its `code` is `VENDOR_CRYPTO_USE_INVALID` (`params.field` names the field), `VENDOR_CRYPTO_DATA_INVALID`, `VENDOR_CRYPTO_KEY_INVALID`, `VENDOR_CRYPTO_IV_INVALID` or `VENDOR_CRYPTO_DECRYPT_FAILED`. No error holds a key, an IV, data or plaintext, and a failed decryption is one error whatever the cause.
