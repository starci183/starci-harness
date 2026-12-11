# Managed by starci app sync (slot app.db.image); do not edit: run "npx starci app sync --execute".
# The image of the db service of an app, kept with the stacks: the StarCi PostgreSQL (ghcr.io/starci183/postgresql, pinned by digest), the
# Docker Official postgres server with pgvector and pgmq built in from their pinned upstream source releases (verified by sha256) and the
# contrib set (pgcrypto, pg_trgm, unaccent, uuid-ossp, btree_gist). pgmq, the event bus, installs into its own schema pgmq. This build adds
# nothing and reaches no package repository. The stack's db service, `npm run db:create`, `starci app db drift` and
# `starci app db baseline --squash` all build this file, with this folder as the build context.
FROM ghcr.io/starci183/postgresql:17.11-starci.1@sha256:62f5b47c4de76b05e2d792f372be1ef78bfcab9b95b0641ee110441800260927
