# syntax=docker/dockerfile:1
# StarCi mc: the MinIO client compiled from its pinned upstream release source (verified by sha256), unmodified (AGPL-3.0), on a
# pinned alpine. The storage image of an app copies /usr/bin/mc from it, and the minio chart's provisioning job runs it.
# Built from this folder by .github/workflows/images.yml of https://github.com/starci183/starci-harness (the former repository starci183/mc held only this recipe).
ARG GO_IMAGE=golang:1.24.8-alpine3.22@sha256:3d78beb141d98f42337f1252ecf2a5f20374109929a4c3f6817f9e4179cc0ae5
FROM --platform=$BUILDPLATFORM ${GO_IMAGE} AS build
ARG MC_TAG=RELEASE.2025-08-13T08-35-41Z
ARG MC_SHA256=29db22500374169a43951c7cef09daf19e7291ea5ba00ac10f321371b0a35b32
ARG TARGETOS
ARG TARGETARCH
ADD --checksum=sha256:${MC_SHA256} https://github.com/minio/mc/archive/refs/tags/${MC_TAG}.tar.gz /tmp/mc.tar.gz
RUN mkdir /src \
    && tar -xzf /tmp/mc.tar.gz -C /src --strip-components=1 \
    && cd /src \
    && CGO_ENABLED=0 GOOS=${TARGETOS:-linux} GOARCH=${TARGETARCH:-amd64} GOFLAGS=-mod=readonly go build -trimpath -o /out/mc \
       -ldflags "-s -w -X github.com/minio/mc/cmd.ReleaseTag=${MC_TAG}" . \
    && cp LICENSE /out/LICENSE

FROM alpine:3.22@sha256:49340b346798875b5592e5d420241f2f9cfba5f47e62ebb1446a1b34734e898f
ARG IMAGE_VERSION=RELEASE.2025-08-13T08-35-41Z-starci.1
LABEL org.opencontainers.image.title="mc" \
      org.opencontainers.image.description="MinIO client built from pinned upstream source" \
      org.opencontainers.image.source="https://github.com/starci183/starci-harness" \
      org.opencontainers.image.url="https://github.com/starci183/starci-harness/tree/main/images/mc" \
      org.opencontainers.image.licenses="AGPL-3.0" \
      org.opencontainers.image.version="${IMAGE_VERSION}" \
      org.opencontainers.image.vendor="starci183"
RUN apk add --no-cache ca-certificates && adduser -S -u 10001 -h /tmp mc
COPY --from=build /out/mc /usr/bin/mc
COPY --from=build /out/LICENSE /licenses/LICENSE
ENV MC_CONFIG_DIR=/tmp/.mc
USER 10001
ENTRYPOINT ["mc"]
