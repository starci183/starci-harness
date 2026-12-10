# syntax=docker/dockerfile:1
# StarCi Qdrant: the official qdrant/qdrant image, pinned by index digest, run as the non-root user 1000 that owns its storage and
# snapshot folders. The server binary, its static web UI and entrypoint.sh are upstream's, unchanged.
# Source of this image: https://github.com/starci183/qdrant
ARG QDRANT_IMAGE=qdrant/qdrant:v1.20.3@sha256:688a2aad51c5d5321b475f797ba54d706c712988b80a20d4a56bc70b321f3649
FROM ${QDRANT_IMAGE}
ARG IMAGE_VERSION=v1.20.3-starci.1
LABEL org.opencontainers.image.title="qdrant" \
      org.opencontainers.image.description="Qdrant vector database (official image) run as a non-root user" \
      org.opencontainers.image.source="https://github.com/starci183/qdrant" \
      org.opencontainers.image.url="https://github.com/starci183/qdrant" \
      org.opencontainers.image.licenses="Apache-2.0" \
      org.opencontainers.image.version="${IMAGE_VERSION}" \
      org.opencontainers.image.vendor="starci183"
RUN set -eux; \
    groupadd -g 1000 qdrant; \
    useradd -u 1000 -g qdrant -d /qdrant -s /usr/sbin/nologin qdrant; \
    mkdir -p /qdrant/storage /qdrant/snapshots; \
    chown -R qdrant:qdrant /qdrant/storage /qdrant/snapshots
USER 1000:1000
