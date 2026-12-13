# syntax=docker/dockerfile:1
# StarCi PostgreSQL: the Docker Official postgres image, pinned by index digest, plus pgvector compiled from its pinned upstream
# release source and pgmq from its pinned release source, both verified by sha256. The server, its contrib set (pgcrypto, pg_trgm,
# unaccent, uuid-ossp, btree_gist), the glibc locales and docker-entrypoint.sh are the official image's, unchanged, so a data
# directory the official image wrote starts here as is. Nothing of the runtime stage comes from a package repository.
# Built from this folder by .github/workflows/images.yml of https://github.com/starci183/starci-harness (the former repository starci183/postgresql held only this recipe).
ARG POSTGRES_IMAGE=postgres:17.11@sha256:31ba9c94a03ada9988f2bb493a22a75eef3a185884533e5cdbcd498ea835b08f

FROM ${POSTGRES_IMAGE} AS build
ARG PGVECTOR_VERSION=0.8.7
ARG PGVECTOR_SHA256=cac0b10c360f05b2d521200105ba3697e773d4cd3731f5a915a7e37ebe0bea85
ARG PGMQ_VERSION=1.13.1
ARG PGMQ_SHA256=67221f288f42f95c002a64df40f7d660e765e32df8ada0f2672ba915a14827f7
ADD --checksum=sha256:${PGVECTOR_SHA256} https://github.com/pgvector/pgvector/archive/refs/tags/v${PGVECTOR_VERSION}.tar.gz /tmp/pgvector.tar.gz
ADD --checksum=sha256:${PGMQ_SHA256} https://github.com/pgmq/pgmq/archive/refs/tags/v${PGMQ_VERSION}.tar.gz /tmp/pgmq.tar.gz
# The server headers at exactly the image's PG_VERSION come from the PGDG archive, which keeps every version PGDG ever served (the live
# repository drops superseded builds). They exist only in this build stage.
RUN set -eux; \
    rm /etc/apt/sources.list.d/pgdg.list; \
    apt-get update; \
    apt-get install -y --no-install-recommends ca-certificates build-essential; \
    echo "deb [ signed-by=/usr/local/share/keyrings/postgres.gpg.asc ] https://apt-archive.postgresql.org/pub/repos/apt trixie-pgdg-archive main" \
      > /etc/apt/sources.list.d/pgdg-archive.list; \
    apt-get update; \
    apt-get install -y --no-install-recommends "postgresql-server-dev-${PG_MAJOR}=${PG_VERSION}"; \
    mkdir -p /src/pgvector /src/pgmq; \
    tar -xzf /tmp/pgvector.tar.gz -C /src/pgvector --strip-components=1; \
    tar -xzf /tmp/pgmq.tar.gz -C /src/pgmq --strip-components=1; \
    # OPTFLAGS="" keeps the library portable: pgvector's default -march=native would tie it to the build machine's CPU.
    make -C /src/pgvector OPTFLAGS="" -j"$(nproc)"; \
    make -C /src/pgvector OPTFLAGS="" install DESTDIR=/out; \
    extension="/out$(pg_config --sharedir)/extension"; \
    # pgmq is SQL objects only: its control and script files are copied, nothing is compiled.
    cp /src/pgmq/pgmq-extension/pgmq.control "$extension/"; \
    cp /src/pgmq/pgmq-extension/sql/pgmq.sql "$extension/pgmq--${PGMQ_VERSION}.sql"; \
    cp /src/pgmq/pgmq-extension/sql/pgmq--*--*.sql "$extension/"; \
    mkdir -p /out/licenses/pgvector /out/licenses/pgmq; \
    cp /src/pgvector/LICENSE /out/licenses/pgvector/; \
    cp /src/pgmq/LICENSE /out/licenses/pgmq/

FROM ${POSTGRES_IMAGE}
ARG IMAGE_VERSION=17.11-starci.1
ARG PGVECTOR_VERSION=0.8.7
ARG PGMQ_VERSION=1.13.1
LABEL org.opencontainers.image.title="postgresql" \
      org.opencontainers.image.description="PostgreSQL (Docker Official image) with pgvector and pgmq built from pinned upstream source" \
      org.opencontainers.image.source="https://github.com/starci183/starci-harness" \
      org.opencontainers.image.url="https://github.com/starci183/starci-harness/tree/main/images/postgresql" \
      org.opencontainers.image.licenses="PostgreSQL" \
      org.opencontainers.image.version="${IMAGE_VERSION}" \
      org.opencontainers.image.vendor="starci183" \
      dev.starci.pgvector.version="${PGVECTOR_VERSION}" \
      dev.starci.pgmq.version="${PGMQ_VERSION}"
COPY --from=build /out/usr/ /usr/
COPY --from=build /out/licenses/ /licenses/
