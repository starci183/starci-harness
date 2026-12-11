# StarCi service images

An image a StarCi app or chart runs is chosen in this order, the owner's rule
([contexts/project/edition.md](../contexts/project/edition.md) "Shared images and charts"):

1. **Upstream as is.** An upstream image that works is pinned by digest in [contexts/stack/pins.yaml](../contexts/stack/pins.yaml) and
   used directly; it has no folder here. Examples: the official `redis`, `qdrant/qdrant` (its `-unprivileged` variant), Keycloak, Rancher.
2. **Wrap.** When something must be added (an extension, a plugin, a file), the recipe is `FROM <upstream>@sha256:...` plus only what is
   missing. `postgresql` adds pgvector and pgmq to the official postgres image; Postgres itself is never rebuilt.
3. **Source**, only as a last resort and with the reason written down: `minio` and `mc`, because MinIO stopped publishing community images.

Every image StarCi publishes (a wrap or a source build) is PUBLIC and multi-arch (linux/amd64, linux/arm64) at `ghcr.io/starci183/<name>`,
so a customer server pulls it with no credential.

| image | kind | why |
|---|---|---|
| `postgresql` | wrap | the official postgres image lacks pgvector and pgmq; PGDG drops superseded pgvector builds, so both come from their pinned release tarballs (sha256 verified) |
| `minio` | source | no community image is published; the fork `starci183/minio` builds the unmodified upstream release |
| `mc` | source | no mc image is published; built from its pinned release tarball for the app storage image and the minio chart |

Each folder holds `Dockerfile` and a one-line `README.md` stating its kind and why.

## Where an image is built

Each published image has its own public repository `https://github.com/starci183/<name>` (default branch `starci/build`) holding the
recipe `Dockerfile.starci`, the files it copies and the `image` workflow, which builds both platforms with SBOM and provenance and pushes
`ghcr.io/starci183/<name>:<tag>` and `latest`. A repository per image links the package to a public repository, so it is public from its
first push, and gives each image one recipe and one build log; the harness stays the record.

[sources.json](sources.json) owns, per published image, its `kind` and `why`, the recipe repository and the commit built, the upstream it
starts from (image by digest, release tarballs by sha256), the platforms, the build arguments, and the published reference with its digest
and the run that pushed it. `images/<name>/Dockerfile` is that commit's `sourceDockerfile`, byte for byte, so a review reads the recipe here.
`contexts/stack/pins.yaml` pins each reference once, and `packages/hfs/src/service-images.spec.mts` holds the pins, this manifest, the
folders here and the hfs constants (`DB_BASE_IMAGE`, `MC_IMAGE`, `REDIS_IMAGE`) equal; `dev-storage.spec.mts` does the same for MinIO's
`STORAGE_IMAGE`.

## Changing an image

1. Change `Dockerfile.starci` in its repository and push to `starci/build`.
2. Run its `image` workflow with the next tag, `<upstream version>-starci.<n>` (MinIO and mc: `RELEASE.<date>-starci.<n>`).
3. In a harness lane: copy the recipe to `images/<name>/Dockerfile`, record the commit, the run and the digest the run printed in
   `sources.json`, raise the pin in `contexts/stack/pins.yaml` and the hfs constant that renders it, and bump the hfs version with an
   app follow-up line; `starci app sync --execute` then re-renders each app.

A tag is never reused: a new recipe or upstream gets a new `-starci.<n>`. `latest` is a moving alias and never the stored reference.
After a first push, check `gh api users/starci183/packages/container/<name> --jq .visibility` says `public`.

## How an app uses an image

An app's db image is the managed `.starcistacks/images/db/Dockerfile`, one `FROM` the pinned `postgresql`; its storage image is the
managed `.starcistacks/images/storage/Dockerfile`, `FROM` the pinned `minio` with `mc` copied from the pinned `mc` and its own statics; a
declared Redis runs the pinned upstream `redis`. Any other service an app customises builds from its own image folder
`.starcistacks/images/<service>/Dockerfile`, whose final stage is `FROM` the pinned image (a StarCi image or the upstream one) and adds
only the app's own files. The app runs that one image in dev and production and bind-mounts no code, plugins or scripts into it
([contexts/project/stacks.md](../contexts/project/stacks.md) PROJECT-STACKS-11, lint R374; that the final stage is the pinned image is held by review).
