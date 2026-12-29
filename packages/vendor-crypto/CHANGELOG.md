# Changelog

## 0.1.0 - 2026-12-30

- Added: `vendorCrypto({ vendor, reason, docs })` with `md5`, `encryptAesCbc` and `decryptAesCbc`, for a format an outside vendor's API demands. App follow-up: none, unless a vendor demands MD5 or AES-CBC; then add `@starci/vendor-crypto` at its pin to the root `package.json` and call it where that vendor's format is written, as `contexts/code/be/infra/vendor-format.yaml` says.
