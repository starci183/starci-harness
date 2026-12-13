# postgresql

Kind: **wrap**. `FROM` the Docker Official postgres image by digest, adding only pgvector and pgmq built from their pinned release
tarballs (sha256 verified), because the official image lacks both and PGDG drops superseded pgvector builds. Postgres itself is never
rebuilt. Built by `.github/workflows/images.yml`; published `ghcr.io/starci183/postgresql`.
