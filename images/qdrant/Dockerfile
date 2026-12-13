# syntax=docker/dockerfile:1
# StarCi Qdrant: the official qdrant/qdrant image, its upstream non-root variant (-unprivileged), pinned by index digest, run as user
# and group 1000 (qdrant) with /qdrant/storage and /qdrant/snapshots owned by it. The binary, entrypoint.sh, the config and the ports
# (6333 REST, 6334 gRPC) are the official image's, unchanged, so a storage volume the official image wrote starts here as is.
# Built from this folder by .github/workflows/images.yml of https://github.com/starci183/starci-harness (the former repository
# starci183/qdrant held only this recipe).
ARG QDRANT_IMAGE=qdrant/qdrant:v1.20.3-unprivileged@sha256:0a1e0b01002a7d5d4f5f4d8a6e04ab2df7ae42f796ff1483e2dfc4b8c2aa0dc3

FROM ${QDRANT_IMAGE}
ARG IMAGE_VERSION=v1.20.3-starci.2
LABEL org.opencontainers.image.title="qdrant" \
      org.opencontainers.image.description="Qdrant vector database (official image) run as a non-root user (uid 1000)" \
      org.opencontainers.image.source="https://github.com/starci183/starci-harness" \
      org.opencontainers.image.url="https://github.com/starci183/starci-harness/tree/main/images/qdrant" \
      org.opencontainers.image.documentation="https://qdrant.com/docs" \
      org.opencontainers.image.licenses="Apache-2.0" \
      org.opencontainers.image.version="${IMAGE_VERSION}" \
      org.opencontainers.image.vendor="starci183"
USER root
# Idempotent: the upstream variant already has uid 1000 and these folders; this makes the contract explicit and safe if it ever changes.
RUN set -eux; \
    getent group 1000 >/dev/null || groupadd -g 1000 qdrant; \
    getent passwd 1000 >/dev/null || useradd -u 1000 -g 1000 -d /qdrant -s /usr/sbin/nologin qdrant; \
    mkdir -p /qdrant/storage /qdrant/snapshots; \
    chown -R 1000:1000 /qdrant/storage /qdrant/snapshots
USER 1000:1000
