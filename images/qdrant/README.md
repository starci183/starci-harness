# qdrant

Kind: **wrap**: `FROM` the official `qdrant/qdrant` upstream non-root variant (`-unprivileged`), pinned by digest, adding only the OCI
labels and an explicit uid and gid 1000 with `/qdrant/storage` and `/qdrant/snapshots` owned by it. Published `ghcr.io/starci183/qdrant`;
an app's declared Qdrant and the qdrant chart run it (uid 1000, so a volume needs fsGroup 1000).
