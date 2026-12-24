// Digest-pinned backing services shared by local stacks, scratch databases and deployed stacks.

/** The managed Dockerfile of a job-only stack image (`images.jobs` of the stack declaration), app-relative: `.starcistacks/images/<name>/Dockerfile`. */
export const jobImageDockerfile = (name: string): string => `.starcistacks/images/${name}/Dockerfile`;

/** The StarCi MinIO server and its separate provisioning client (contexts/package/stack/pins.yaml images minio and mc). */
export const STORAGE_IMAGE = 'ghcr.io/starci183/minio:RELEASE.2025-10-15T17-29-55Z-starci.2@sha256:0b365441aab4784a0bbfe3190a6be62d7cc1bb4a2d641979d06990740cf772ff';
export const MC_IMAGE = 'ghcr.io/starci183/mc:RELEASE.2025-08-13T08-35-41Z-starci.2@sha256:b5973039c37158ff8157fae942f4a5854ca34558c3eed91bac9ca3b66a8d14bd';

/**
 * The StarCi PostgreSQL image by digest (contexts/package/stack/pins.yaml images postgresql, the harness images/sources.json `postgresql`): the Docker
 * Official postgres server with pgvector and pgmq built in from pinned upstream source. The db verbs use this same image
 * for scratch servers and for psql and pg_dump on a host without PostgreSQL client tools.
 */
export const DB_BASE_IMAGE = 'ghcr.io/starci183/postgresql:17.11-starci.2@sha256:237841989904e76ef9bf6929696d7a08563646ba28ec4948d544ac148e086f1e';
/** The PostgreSQL major of DB_BASE_IMAGE: the leading number of its tag. */
export const DB_BASE_MAJOR = Number(/:(\d+)\./u.exec(DB_BASE_IMAGE)?.[1]);
