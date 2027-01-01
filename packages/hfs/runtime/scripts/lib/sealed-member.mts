// sealed-member.mts - the file names of an app's sealed members (contexts/app/secret.md): a member is
// `.starcistacks/<env>/<stack>/secrets/<member>.enc.yaml`, a sops YAML document of one provider's keys. Every reader of the
// secrets folder names, lists and resolves members through this module.
import path from 'node:path';

/** The suffix of a member. */
export const MEMBER_SUFFIX = '.enc.yaml';

/** The sealed member that holds the CI transport of an environment: its own identity with a forced command, never the operator's SSH member. */
export const CI_MEMBER = 'vps-ci';

/** A sealed member's file name, as a pattern for a name or the tail of a path. */
export const SEALED_NAME = /\.enc\.yaml$/u;

/** True for the file name of a sealed member. */
export const isSealedName = (name: string): boolean => SEALED_NAME.test(name);

/** The member a sealed file name holds (`gateway.enc.yaml` is `gateway`). */
export const memberOfName = (name: string): string => name.replace(SEALED_NAME, '');

/** The file of member `slug` in `directory`. */
export const memberFile = (directory: string, slug: string): string => path.join(directory, `${slug}${MEMBER_SUFFIX}`);
