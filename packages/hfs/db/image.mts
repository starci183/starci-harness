// image.mts - the one name of an app's db image (slot app.db.image):
// the managed .starcistacks/images/db/Dockerfile builds it, `deploy.images.db` of .starcistacks/application-stacks.yaml names it as app
// `db`, and the stack build, the images and stack-deploy workflows, the local db container, the drift scratch database and the squash
// replay all build that one file. db/ keeps only schema and data (migrations, bootstrap, seed).

/** The image app name a deploy block gives the db service. */
export const DB_IMAGE_APP = 'db';
/** The build context of the db image, app-relative: the folder of its Dockerfile, which copies nothing from it. */
export const DB_IMAGE_CONTEXT = '.starcistacks/images/db';
/** The managed Dockerfile of the db image, app-relative. */
export const DB_DOCKERFILE = `${DB_IMAGE_CONTEXT}/Dockerfile`;
/** Where the db image's Dockerfile lived before it moved into the stacks; `starci app sync --execute` removes it. */
export const RETIRED_DB_DOCKERFILE = 'db/Dockerfile';

/** The managed Dockerfile of a job-only stack image (`images.jobs` of the stack declaration), app-relative: `.starcistacks/images/<name>/Dockerfile`. */
export const jobImageDockerfile = (name: string): string => `.starcistacks/images/${name}/Dockerfile`;

// The storage image (slot app.storage.image, PROJECT-STATICS-2): the managed .starcistacks/images/storage/Dockerfile of an app that has statics/ or
// whose back end needs object storage. Unlike the db image its build context is the APP ROOT, so statics/ is reachable; the Dockerfile-specific
// ignore file beside it (Dockerfile.dockerignore) admits statics/ only, so no other file of the repository can enter the image.
/** The image app name a deploy block gives the storage service. */
export const STORAGE_IMAGE_APP = 'storage';
/** The folder of the storage image's managed files, app-relative. */
export const STORAGE_IMAGE_DIR = '.starcistacks/images/storage';
/** The managed Dockerfile of the storage image, app-relative. */
export const STORAGE_DOCKERFILE = `${STORAGE_IMAGE_DIR}/Dockerfile`;
/** The local tag the development storage container runs, built from the app's .starcistacks/images/storage/Dockerfile. */
export const storageLocalImage = (project: string): string => `${project}-storage:local`;
/**
 * The StarCi `mc` client image by digest (contexts/stack/pins.yaml images mc, the harness images/sources.json `mc`): MinIO publishes no mc image,
 * so it is built from its pinned release source once, and the storage image copies /usr/bin/mc from it.
 */
export const MC_IMAGE = 'ghcr.io/starci183/mc:RELEASE.2025-08-13T08-35-41Z-starci.1@sha256:0f52b070a01a1b78554fc58133b9b9f6c25befec0b41c47ebf9d650372011b61';

/**
 * The StarCi PostgreSQL image by digest (contexts/stack/pins.yaml images postgresql, the harness images/sources.json `postgresql`): the Docker
 * Official postgres server with pgvector and pgmq built in from pinned upstream source. It is the base of the managed db image, and the image
 * whose own psql and pg_dump the db verbs run (`docker run --rm`) on a host that has no PostgreSQL client tools.
 */
export const DB_BASE_IMAGE = 'ghcr.io/starci183/postgresql:17.11-starci.1@sha256:62f5b47c4de76b05e2d792f372be1ef78bfcab9b95b0641ee110441800260927';
/** The PostgreSQL major of DB_BASE_IMAGE: the leading number of its tag. */
export const DB_BASE_MAJOR = Number(/:(\d+)\./u.exec(DB_BASE_IMAGE)?.[1]);
