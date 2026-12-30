# StarCi service images

An image a StarCi app or chart runs is chosen in this order, the owner's rule
([contexts/release/image/upstream-or-own.yaml](../contexts/release/image/upstream-or-own.yaml)):

1. **Upstream as is.** An upstream image that works is pinned by digest in [contexts/package/stack/pins.yaml](../contexts/package/stack/pins.yaml) and
   used directly; it has no folder here. Examples: the official `redis`, Keycloak, Rancher.
2. **Wrap.** When something must be added (an extension, a plugin, a file), the recipe is `FROM <upstream>@sha256:...` plus only what is
   missing. `postgresql` adds pgvector and pgmq to the official postgres image; Postgres itself is never rebuilt.
3. **Source**, only as a last resort and with the reason written down: `minio` and `mc`, because MinIO stopped publishing community images (both compile the pinned upstream release tarball).

Every image StarCi publishes (a wrap or a source build) is PUBLIC and multi-arch (linux/amd64, linux/arm64) at `ghcr.io/starci183/<name>`,
so a customer server pulls it with no credential.

| image | kind | why |
|---|---|---|
| `postgresql` | wrap | the official postgres image lacks pgvector and pgmq; PGDG drops superseded pgvector builds, so both come from their pinned release tarballs (sha256 verified) |
| `qdrant` | wrap | the owner builds every service image from the harness; the official `qdrant/qdrant` `-unprivileged` variant (uid 1000) pinned by digest plus the StarCi labels and an explicit uid and gid 1000 on its storage folders |
| `minio` | source | no community image is published; the unmodified upstream release is compiled from its pinned source tarball |
| `mc` | source | no mc image is published; built from its pinned release tarball for the dev storage-init, an app's static-assets job image and the minio chart |

`ghcr.io/starci183/qdrant` and `ghcr.io/starci183/redis` were also published once (a non-root user for qdrant, a config for redis), but
nothing pins or runs them: the pins use the upstream images as is (rule 1), so they have no folder here and are not rebuilt.

A recipe not yet pushed has no `published` entry; the lane that records its digest adds it and raises the pin.

Each folder holds `Dockerfile` and a one-line `README.md` stating its kind and why.

## Where an image is built

Every published image is built from this repository, never from a repository of its own. The recipe is
`images/<name>/Dockerfile` and the files it copies, and its build context is that folder. The workflow
[`.github/workflows/images.yml`](../.github/workflows/images.yml) (`workflow_dispatch`, inputs `image` and `tag`) builds both platforms with SBOM
and max-mode provenance and pushes `ghcr.io/starci183/<name>:<tag>` and `latest`. The image's `org.opencontainers.image.source` label is
`https://github.com/starci183/starci-harness`, which is what links its package to this repository. A tag that already exists is refused.

[sources.json](sources.json) owns, per published image, its `kind` and `why`, the `repository` (this one), the `recipe` and the `workflow`, the
upstream it starts from (image by digest, release tarballs by sha256), the platforms, the build arguments, and `published`: the reference
with its digest and `built`, the repository, commit, workflow and run that pushed that exact digest. The first references (2026-12) were built
by one repository per image (`starci183/<name>`, workflow `image.yml`), so their `built` names those; the first rebuild from here records
this repository, the harness commit and the `images.yml` run instead. `contexts/package/stack/pins.yaml` pins each reference once, and
`packages/hfs/src/service-images.spec.mts` holds the pins, this manifest, the folders here, the workflow's image list and the hfs constants
(`DB_BASE_IMAGE`, `MC_IMAGE`, `REDIS_IMAGE`) equal; `dev-storage.spec.mts` does the same for MinIO's `STORAGE_IMAGE`.

## Changing an image

1. In a harness lane, change `images/<name>/Dockerfile` (and its files) and land it on `dev`.
2. Run the workflow on a branch that carries it, with the next tag, `<upstream version>-starci.<n>` (MinIO and mc:
   `RELEASE.<date>-starci.<n>`): `gh workflow run images.yml --ref <branch> -f image=<name> -f tag=<tag>`. The run prints
   `published ghcr.io/starci183/<name>:<tag>@sha256:...`.
3. In a harness lane: record the run and the digest in `sources.json` (`published`), raise the pin in `contexts/package/stack/pins.yaml` and the hfs
   constant that renders it, and bump the hfs version with an app follow-up line; `starci app check` then shows each app the lines to change.

A tag is never reused: a new recipe or upstream gets a new `-starci.<n>`. `latest` is a moving alias and never the stored reference.
A new image is a folder here, an option of the workflow's `image` input and an entry of `sources.json`.
After a first push, check `gh api users/starci183/packages/container/<name> --jq .visibility` says `public`, and that an anonymous
`docker pull` works after `docker logout ghcr.io`.

## Package link and visibility

What GitHub's documentation and the API say, checked 2026-12-13:

- A user-owned container package is **linked** to one repository by the image label `org.opencontainers.image.source`, set at push time;
  the package page and `gh api users/starci183/packages/container/<name> --jq .repository.full_name` show the link. The link can be removed in
  the package settings (Repository source, trash icon) and made again there.
- **Visibility** belongs to the package, not to the repository: a package that is public stays public, and GitHub never lets a public package
  go private again. New packages start private, so after the first push of a new image the owner makes it public in the package settings.
  Linking does not change visibility; a package that *inherits access* takes the linked repository's permissions (read and write), not its
  visibility.
- **Pushing from this repository's workflow** with `GITHUB_TOKEN` needs `packages: write` AND the repository to have write access on the
  package. A new package gets that automatically. An existing package, linked to another repository, needs this repository added once under
  the package's settings, *Manage Actions access*, role Write (a settings page only: there is no REST endpoint for it). Without it the push fails
  with `denied: permission_denied: write_package`.
- Whether a push with a new `image.source` label relinks an existing package is not documented for existing packages; the documented way to
  move the link is to unlink and link again in the package settings. Treat the link as changed only after `.repository.full_name` says so.
- Deleting a repository does not delete its packages: a user-owned container package lives under the user. Its link disappears with the
  repository, and a package that inherited access from that repository loses the inheritance (its permissions then stand as last stored).
  Do not rely on this: the sequence below changes the link first.

### Safe deletion of an old image repository

Only the owner confirms, and only the coordinator deletes; an image lane never deletes, archives or renames a repository, a package or a tag.
Per image, in this order:

1. The image is built from this repository: the folder, the `images.yml` option and the `sources.json` entry exist on `dev`.
2. Run `images.yml` once for it with the next `-starci.<n>`; the run is green, and `gh api users/starci183/packages/container/<name> --jq
   '[.visibility,.repository.full_name]'` says `public` and this repository (if it still says the old one, add this repository under
   *Manage Actions access* and unlink and relink the package to `starci183/starci-harness` in its settings, then read it again).
3. After `docker logout ghcr.io`, `docker pull ghcr.io/starci183/<name>:<tag>` works.
4. A harness lane pins that new reference (`pins.yaml`, the hfs constant, `sources.json`), lands, and is released. Until then the old
   reference stays pinned and must stay pullable: its tags are never deleted.
5. Then, and only then, delete the old repository `starci183/<name>`. Check `.visibility` is still `public` and the old digest still pulls.

A repository for an image that nothing pins (`qdrant`, `redis`: see the table above) needs none of steps 1 to 4.

## How an app uses an image

An app's `db` service runs the pinned `postgresql` and its `storage` service the pinned `minio`, directly; its dev `storage-init` runs the pinned
`mc`, and a k3s app's `static-assets` job image is `FROM` it with the app's own statics; a declared Redis runs the pinned upstream `redis`. Any other service an app customises builds from its own image folder
`.starcistacks/images/<service>/Dockerfile`, whose final stage is `FROM` the pinned image (a StarCi image or the upstream one) and adds
only the app's own files. The app runs that one image in dev and production and bind-mounts no code, plugins or scripts into it
([contexts/project/stacks/service-images.yaml](../contexts/project/stacks/service-images.yaml), lint `stacks-code-bind-mount`; that the final stage is the pinned image is held by review).
