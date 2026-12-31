// secret-codes.mts - the finding codes of the secrets family: plaintext secrets, sealed custody, untracked secret files. `--gate secrets` keeps
// the findings of these codes, and `hfs` leaves them to it.
export const SECRET_CODES: ReadonlySet<string> = new Set([
  'HFS_PLAINTEXT_SECRET', 'HFS_SECRET_PLAINTEXT_FILE', 'HFS_SCRIPT_PLAINTEXT_LOAD', 'HFS_SECRET_CUSTODY',
  'HFS_AGE_KEY_CUSTODY', 'STACKS_SECRET_ENV_LITERAL', 'STACKS_SECRET_NOT_EXTERNAL', 'STACKS_SECRET_UNVERSIONED',
  'APP_SECRET_IN_CI', 'CI_SECRET_SEALED', 'BE_LOG_SECRET', 'BE_SECRET_DEFAULT', 'HFS_DOCKER_SECRETS',
]);
