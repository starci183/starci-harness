# The app's statics as a job image (images.jobs): the pinned StarCi mc (/bin/sh, uid 10001) plus the repo-owned statics/ media (contexts/media/statics/deployed-image.yaml).
FROM ghcr.io/starci183/mc:RELEASE.2025-08-13T08-35-41Z-starci.2@sha256:b5973039c37158ff8157fae942f4a5854ca34558c3eed91bac9ca3b66a8d14bd
COPY --chown=10001:10001 statics/ /statics/
USER 10001:10001
