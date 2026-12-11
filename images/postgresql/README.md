# postgresql

Kind: **wrap**. `FROM` the Docker Official postgres image by digest, adding only pgvector and pgmq built from their pinned release
tarballs (sha256 verified), because the official image lacks both and PGDG drops superseded pgvector builds. Postgres itself is never
rebuilt. Recipe repository: https://github.com/starci183/postgresql; published `ghcr.io/starci183/postgresql`.
