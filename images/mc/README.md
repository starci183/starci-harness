# mc

Kind: **source**, the last resort: MinIO publishes no mc (MinIO client) image, so `.github/workflows/images.yml` builds the pinned
upstream release tarball (sha256 verified). Published `ghcr.io/starci183/mc`; the app storage image and the minio chart use it.
