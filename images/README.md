# StarCi service images

The harness owns the recipe of every backing-service image a StarCi app or chart runs: `postgresql`, `redis`, `minio` and `qdrant`. Each
is published PUBLIC, multi-arch (linux/amd64, linux/arm64), at `ghcr.io/starci183/<name>`, so a customer server pulls it with no
credential ([contexts/project/edition.md](../contexts/project/edition.md): shared images and charts are public on ghcr.io, a project's own
are private on registry.starci.org).

| image | built from | adds |
|---|---|---|
| `postgresql` | the Docker Official `postgres` image by index digest | pgvector and pgmq compiled or copied from their pinned upstream release tarballs (sha256 verified); the server, contrib set, locales and entrypoint stay the official image's, so a data directory it wrote starts as is |
| `redis` | the Docker Official `redis` image by index digest | a baked `redis.conf`: append-only file on (fsync every second), `maxmemory-policy noeviction` |
| `minio` | the MinIO source of the fork `starci183/minio` at its upstream release commit | nothing: unmodified AGPL code compiled from source |
| `qdrant` | the official `qdrant/qdrant` image by index digest | the non-root user 1000 owning `/qdrant/storage` and `/qdrant/snapshots` |

## Where an image is built

Each image has its own public repository `https://github.com/starci183/<name>` (default branch `starci/build`) holding the recipe
`Dockerfile.starci`, the files it copies and the `image` workflow, which builds both platforms with SBOM and provenance and pushes
`ghcr.io/starci183/<name>:<tag>` and `latest`. A repository per image keeps the published package linked to a public repository, so
it is public from its first push, and gives every image one recipe and one build log; the harness stays the record.

[sources.json](sources.json) owns, per image, the recipe repository and the commit built, the upstream it starts from (image by digest,
release tarballs by sha256), the platforms, the build arguments and the published reference with its digest and the run that pushed it.
`images/<name>/Dockerfile` is that commit's `sourceDockerfile`, byte for byte, so a review reads the recipe here.
`contexts/stack/pins.yaml` pins each published reference once, and `packages/hfs/src/service-images.spec.mts` holds the pins, this
manifest and the hfs constants (`DB_BASE_IMAGE`, `REDIS_IMAGE`) equal; `dev-storage.spec.mts` does the same for MinIO's `STORAGE_IMAGE`.

## Changing an image

1. Change `Dockerfile.starci` in its repository and push to `starci/build`.
2. Run its `image` workflow with the next tag, `<upstream version>-starci.<n>` (MinIO: `RELEASE.<date>-starci.<n>`).
3. In a harness lane: copy the recipe to `images/<name>/Dockerfile`, record the commit, the run and the digest the run printed in
   `sources.json`, raise the pin in `contexts/stack/pins.yaml` and the hfs constant that renders it, and bump the hfs version with an
   app follow-up line; `starci app sync --execute` then re-renders each app.

The tag is never reused: a new recipe or upstream gets a new `-starci.<n>`. `latest` is a moving alias and never the stored reference.
Check visibility after a first push with `gh api users/starci183/packages/container/<name> --jq .visibility`.

## How an app uses an image

An app's db image is the managed `.starcistacks/images/db/Dockerfile`, one `FROM` the pinned `postgresql`; its storage image is the
managed `.starcistacks/images/storage/Dockerfile`, `FROM` the pinned `minio` plus its own statics; a declared Redis runs the pinned
`redis`. Any other service an app customises builds from its own image folder `.starcistacks/images/<service>/Dockerfile`, whose final
stage is `FROM` the StarCi image (`ghcr.io/starci183/<image>:<tag>@sha256:...`) and adds only the app's own files. The app runs that
one image in dev and production and bind-mounts no code, plugins or scripts into it
([contexts/project/stacks.md](../contexts/project/stacks.md) PROJECT-STACKS-11, lint R374; that the final stage is the StarCi image is held by review).
