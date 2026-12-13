# syntax=docker/dockerfile:1
# StarCi MinIO: the unmodified upstream release compiled from its pinned source tarball (verified by sha256), AGPL-3.0, on a pinned alpine.
# No fork is kept: the former fork starci183/minio held exactly the upstream tag plus this recipe. Built from this folder by
# .github/workflows/images.yml of https://github.com/starci183/starci-harness.
ARG GO_IMAGE=golang:1.24.8-alpine3.22@sha256:3d78beb141d98f42337f1252ecf2a5f20374109929a4c3f6817f9e4179cc0ae5
FROM --platform=$BUILDPLATFORM ${GO_IMAGE} AS build
# Upstream release (RELEASE.<MINIO_VERSION>), its commit and the sha256 of its GitHub source tarball.
ARG MINIO_VERSION=2025-10-15T17-29-55Z
ARG MINIO_COMMIT=9e49d5e7a648f00e26f2246f4dc28e6b07f8c84a
ARG MINIO_SHA256=be6d0bd3696c3a13a35f02d3a0280b64319c67918b4501c5c3d87f96d000085c
ARG TARGETOS
ARG TARGETARCH
ADD --checksum=sha256:${MINIO_SHA256} https://github.com/minio/minio/archive/refs/tags/RELEASE.${MINIO_VERSION}.tar.gz /tmp/minio.tar.gz
RUN mkdir /src \
    && tar -xzf /tmp/minio.tar.gz -C /src --strip-components=1
WORKDIR /src
# Same flags as buildscripts/gen-ldflags.go, without needing a .git directory.
RUN --mount=type=cache,target=/go/pkg/mod --mount=type=cache,target=/root/.cache/go-build \
    CGO_ENABLED=0 GOFLAGS=-mod=readonly GOOS=${TARGETOS:-linux} GOARCH=${TARGETARCH:-amd64} \
    go build -trimpath -o /out/minio -ldflags "-s -w \
      -X github.com/minio/minio/cmd.Version=${MINIO_VERSION} \
      -X github.com/minio/minio/cmd.CopyrightYear=${MINIO_VERSION%%-*} \
      -X github.com/minio/minio/cmd.ReleaseTag=RELEASE.${MINIO_VERSION} \
      -X github.com/minio/minio/cmd.CommitID=${MINIO_COMMIT} \
      -X github.com/minio/minio/cmd.ShortCommitID=$(echo ${MINIO_COMMIT} | cut -c1-12)" . \
    && mkdir /out/licenses && cp LICENSE NOTICE CREDITS /out/licenses/

FROM alpine:3.22@sha256:49340b346798875b5592e5d420241f2f9cfba5f47e62ebb1446a1b34734e898f
ARG IMAGE_VERSION=RELEASE.2025-10-15T17-29-55Z-starci.1
LABEL org.opencontainers.image.title="minio" \
      org.opencontainers.image.description="MinIO object storage built from the pinned upstream release source (unmodified code)" \
      org.opencontainers.image.source="https://github.com/starci183/starci-harness" \
      org.opencontainers.image.url="https://github.com/starci183/starci-harness/tree/main/images/minio" \
      org.opencontainers.image.licenses="AGPL-3.0" \
      org.opencontainers.image.version="${IMAGE_VERSION}" \
      org.opencontainers.image.vendor="starci183"
RUN apk add --no-cache ca-certificates \
 && addgroup -S -g 10001 minio \
 && adduser -S -u 10001 -G minio -h /data minio \
 && mkdir -p /data && chown minio:minio /data
COPY --from=build /out/minio /usr/bin/minio
COPY --from=build /out/licenses/ /licenses/
ENV MINIO_CONFIG_ENV_FILE=/etc/config.env
USER minio:minio
WORKDIR /data
VOLUME ["/data"]
EXPOSE 9000 9001
ENTRYPOINT ["minio"]
CMD ["server", "/data", "--console-address", ":9001"]
