# Statics: the repo-owned media of an app

An app's own images and videos (empty-state illustrations, hero art, a product video) are not code and not user data. They are authored in the
repository, reviewed in a pull request, and served from the project's own object store. This file is the contract of that folder, of the provisioning
that carries it into the store and of the checks that hold both. The brand the images are drawn in is
[brand.md](brand.md); how an image is addressed in code is the Grammar's `staticsKey`.

## PROJECT-STATICS-1 The statics folder

`statics/` sits at the app root, beside `fe/` and `be/` (slot `app.statics`, optional, tracked; `statics/` is forbidden inside a side, slot
`repo.side-root-forbidden`). Its files are media and their prompts, nothing else:

- **Media**: `statics/<area>/**/<name>.{png,jpg,jpeg,webp,avif,gif,svg,mp4,webm}`. Every segment, the file name before its extension included, is lowercase
  kebab-case (`^[a-z0-9]+(-[a-z0-9]+)*$`), the extension is lowercase, and the first segment is an area folder (`illustrations`, `brand`, `video`).
  The path under `statics/` is the **staticsKey**: `illustrations/empty/customers-v2.png`. Code and data hold the key and nothing else; the URL is
  `${base}/${staticsKey}` (PROJECT-STATICS-4).
- **`<name>.prompt.yaml`**, beside a drawn picture of that name: what it was drawn from, written by `starci app brand draw`, the one way a project draws ([brand.md](brand.md) PROJECT-BRAND-6). It
  is judged against `.starcistacks/brand/` (PROJECT-BRAND-2) and never loaded into the store. A picture made smaller keeps its name and its prompt file: `customers.webp` in place of the `customers.png` Codex gave.
- **`.gitkeep`**, the starter file that keeps an empty folder in git. `starci app scaffold` writes it so `storage-init` can mount the folder from the first commit.
- **Cache: change the key when the art changes.** Keys are not content-hashed and no `Cache-Control` is set. A redrawn image gets a new key
  (`customers-v2.png`), and the code that shows it changes with it. There is no hash mechanism.
- **Sizes**: a file above 2 MiB is a warning, above 10 MiB an error; the folder above 256 MiB is too much for `storage-init` to stage in its memory-backed `/tmp` (no check judges the total).
- `.gitattributes` marks `statics/** binary` and the prompt files `text eol=lf`.

Why: one folder is the one place media is authored, so it can be sized, named and reviewed, and the store has one thing to load. A name is a URL and a
key held in data for years, so it is fixed in shape on the first day.

Enforced by: R438 (`statics-shape`: `HFS_STATICS_FILE_KIND`, `HFS_STATICS_KEY`, `HFS_STATICS_FILE_SIZE`); the folder's place by the slot manifest (`HFS_ROOT_ENTRY_FORBIDDEN`).

## PROJECT-STATICS-2 The storage service and its condition

**Every project ships its own MinIO, in development and in deployment, on one condition: it has `statics/` or its back end needs object storage.**
The condition holds when `statics/` holds a file other than `.gitkeep`, or the root `package.json` depends on `@starci/object-storage`, or the stack
declaration holds a `storage` custody member (or a sealed `storage-*` production secret). When it holds, the project declares a `storage` service in its
dev compose (and its Swarm stack defines one). When it does not hold, there is no MinIO: a project that declares a storage service anyway is an object
store nothing uses (held by review). The one function that answers is `scripts/lib/storage-need.mts`; the managed templates and R440 both read it, so
what a template holds and what the check demands never differ.

The `storage` service runs the digest-pinned StarCi MinIO (`contexts/stack/pins.yaml` `minio`, hfs `STORAGE_IMAGE`) directly: no build, no app image, a
healthcheck on `/minio/health/ready`. The app's media reach the bucket through a separate one-shot service, `storage-init`:

- runs the digest-pinned StarCi `mc` (`contexts/stack/pins.yaml` `mc`, hfs `MC_IMAGE`) as uid 10001, read-only root, every capability dropped, `restart: "no"`,
  after `storage` is healthy (`depends_on.storage.condition: service_healthy`); `starci app stack up` runs it once the `storage` service is ready
  (`docker compose run --rm --no-deps storage-init`, `stack/local-up.mts`) and fails `STACK_LOCAL_STORAGE_INIT` with every secret scrubbed when it fails.
- mounts the app root's `statics/` read-only at `/statics`, copies its media (never a prompt file, a hidden file or `.gitkeep`) into its memory-backed
  `/tmp`, and hashes that copy, so what it uploads is what it hashed. It creates the bucket when missing and runs `mc mirror --overwrite` with no `--remove`
  into `<bucket>/<prefix>` only when the digest differs from the marker `<bucket>/.starci/statics.sha256`, then sets a download policy on that prefix and on
  nothing else (`mc anonymous set`).
- **Never deletes.** An object an app uploaded under any key, and a static removed from the repository, stay. Pruning a stale static is a manual act.
- **Public read is the prefix only.** `STATICS_PUBLIC` is `download` (the default) or `none`; the bucket as a whole stays private, so presigned links
  for app uploads (PROJECT-STACKS-15) are unchanged.
- **Environment**: `STATICS_BUCKET` (the environment's bucket), `STATICS_PREFIX` (kebab-case, `statics`) and `STATICS_PUBLIC`; the root credentials are
  the `storage` member's files (`MINIO_ROOT_USER_FILE`, `MINIO_ROOT_PASSWORD_FILE`) through `STACK_GRANT_STORAGE`.

Fresh volume: the full mirror runs. Unchanged `up`: the digest matches and nothing is uploaded. Changed statics: `starci dev sync` sees a path a compose
service mounts and brings the stack up (`declaredImageInputs` of `cli/src/core/dev/declared.ts`), and `storage-init` adds and overwrites.

Why: statics must exist in the store the app reads, on a fresh machine and after a change, without a step a person can forget, and the store must stay
the project's own (so an app reads one origin for statics and for its uploads). Running the upstream server untouched and loading media through S3 keeps
one pinned image per service and no per-app image build.

Enforced by: R440 (`stack-storage`: `STACK_STORAGE_MISSING`, `STACK_STORAGE_IMAGE_SHAPE`), `packages/hfs/src/dev-storage.spec.mts` for the pins.

## PROJECT-STATICS-3 Media lives in statics, never beside the code

A tracked media file under `fe/**/public/**` or `{fe,be}/**/src/**` is `HFS_STATIC_ASSET_OUTSIDE_STATICS`: move it to `statics/<area>/` and reference it
by its staticsKey, so the store serves it and a page never bundles it. Exempt: `fe/**/public/` holds only the favicon (`favicon.*`), the PWA/manifest icons (`apple-touch-icon*.png`, `android-chrome-*.png`, `mstile-*.png`, `safari-pinned-tab.svg`, `icon-*.png`, `icons/**`) and the app logo (`logo.{png,svg,webp}` or a variant `*-logo.{png,svg,webp}` directly in `public/` or in `public/brand/`), by a fixed name pattern with no hfs.json allowlist; every other image, video or file lives in `statics/` and is served by the CDN (MinIO behind Cloudflare). Also exempt: the route metadata files Next.js reads by name
(`src/app/{icon,favicon,apple-icon,opengraph-image,twitter-image}.*`), and the small build-time binaries a back end keeps under
`be/**/src/assets/` (slot `be.assets`, `HFS_ASSET_KIND`).

Why: one folder for media is the only way the size, name and prompt rules above hold.

Enforced by: R439 (`statics-outside`: `HFS_STATIC_ASSET_OUTSIDE_STATICS`).

## PROJECT-STATICS-4 Serving: one base, keys only

The front end reads one public base, `NEXT_PUBLIC_STATICS_URL` (the gallery: `VITE_STATICS_URL`), the full prefix of the statics in the store:
`<public storage origin>/<bucket>/<prefix>`. In dev without a tunnel that is `http://localhost:${port.storage}/<project>-dev/statics`; with a tunnel
declared it is `https://<the storage route host>/<project>-dev/statics` (R428, PROJECT-STACKS-15). The env owner module of the front end reads it once
(an exported reader the first image adds, since an unused export is dead code, `HFS_UNUSED_EXPORT`) and hands it to the Grammar statics provider with the staticsKey; the starter's `next.config` derives `images.remotePatterns` from its origin and path. Code and data hold keys only, never a URL.

Enforced by: R49 for the env module; the host of the statics base is held by review.

## PROJECT-STATICS-5 Deployed storage

A deployed environment runs the same digest-pinned StarCi MinIO and never builds a storage or database image: `deploy.images` names neither `db` nor
`storage` (`STACK_STORAGE_IMAGE_SHAPE`), and the managed release and cache verification workflows build only the app's own images and its `images.jobs`.
The app ships its media as a job image of `images.jobs` (`static-assets`: `FROM` the pinned `mc`, `COPY statics/`). On k3s the chart pins the backing
images by digest and runs that image in a bounded provisioning Job that mirrors through S3, keeps customer objects and limits public reads to the configured prefix.
Preserve existing bucket names, volume claims and access controls. A Swarm stack runs the `storage` service on the pinned MinIO with one replica,
`stop-first` updates with rollback, its volume with a backup entry and the sealed `storage-access-key-id` and `storage-secret-access-key` as root
credentials; the ingress routes `storage.<project>` to port 9000, never the console. Its media reach the bucket through the same `static-assets` job image, run by the
`storage-init` Swarm job (`deploy.mode: replicated-job`, `deploy.images.storage-init: {app: static-assets}`, a bounded `on-failure` restart): the deploy
converges once the job of the current spec completed (`stack/converge.mts`), so a release whose statics did not change runs nothing. A project that meets the condition has no external S3 endpoint for
production storage ([production.md](production.md) "Backing services").

Enforced by: R440 (`STACK_STORAGE_MISSING`, `STACK_STORAGE_IMAGE_SHAPE` over the Swarm stack and `deploy.images`).

## Read with

[brand.md](brand.md), [stacks.md](stacks.md) PROJECT-STACKS-10, -11 and -15, [production.md](production.md); slot `app.statics` in
[hfs/slots.yaml](../hfs/slots.yaml); R438 to R440 in [hfs/rules.yaml](../hfs/rules.yaml).
