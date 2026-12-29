import { DomainError } from "@starci/common"

/** Why the package refused. Each names the part that is wrong, never its value. */
export type VendorCryptoErrorCode =
    | "VENDOR_CRYPTO_USE_INVALID"
    | "VENDOR_CRYPTO_DATA_INVALID"
    | "VENDOR_CRYPTO_KEY_INVALID"
    | "VENDOR_CRYPTO_IV_INVALID"
    | "VENDOR_CRYPTO_DECRYPT_FAILED"

/**
 * The one error of this package. It carries its code and, for a refused declaration, the name of the field in `params`; never a key, an IV,
 * data, plaintext or the failure node:crypto reported.
 */
export class VendorCryptoError extends DomainError<VendorCryptoErrorCode> {}
