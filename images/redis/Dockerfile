# syntax=docker/dockerfile:1
# StarCi Redis: the Docker Official redis image, pinned by index digest, with the StarCi durability defaults baked in as its config:
# append-only file on (fsync every second) and no eviction, so a queue or a lock is never dropped silently. The server binary and
# docker-entrypoint.sh are the official image's, unchanged. A `redis-server --flag` command still overrides any line of the config.
# Source of this image: https://github.com/starci183/redis
ARG REDIS_IMAGE=redis:7.4.11@sha256:c6eabf748fc7a61dbb5a705c78bcf3d6377b1127a97d0ce965c11c44ba46896f
FROM ${REDIS_IMAGE}
ARG IMAGE_VERSION=7.4.11-starci.1
LABEL org.opencontainers.image.title="redis" \
      org.opencontainers.image.description="Redis (Docker Official image) with append-only persistence and no eviction by default" \
      org.opencontainers.image.source="https://github.com/starci183/redis" \
      org.opencontainers.image.url="https://github.com/starci183/redis" \
      org.opencontainers.image.licenses="RSALv2 OR SSPLv1" \
      org.opencontainers.image.version="${IMAGE_VERSION}" \
      org.opencontainers.image.vendor="starci183"
COPY redis.conf /usr/local/etc/redis/redis.conf
CMD ["redis-server", "/usr/local/etc/redis/redis.conf"]
