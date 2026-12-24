// remote-builder.mts - the client side of the remote BuildKit of a managed VPS (contexts/harness/managed-vps.md "Remote BuildKit"): the names the images workflow
// (managed/stack-images.mts) and `starci app stack build --builder-host` (build.mts) share. They match the harness's infra/vps/services/buildkit/service.yaml
// (access.user, access.builder), whose server side - the rootless buildkitd, the gate admitting only `buildctl dial-stdio`, the per-repository keys
// of `starci vps build-key` - lives in the harness CLI.

/** The ssh user of the remote builder, the buildx builder name (a job adds its runner's name), the ssh alias of the job's own ssh config, the job's state directory under RUNNER_TEMP, and how long a bootstrap may take. */
export const REMOTE_BUILDER = Object.freeze({ user: 'starci-build', builder: 'starci-remote', alias: 'starci-builder', stateDir: 'starci-builder-ssh', bootstrapSeconds: 60 });

/** The repository secrets of the remote builder (`starci vps build-key add` sets them; ci.yml passes them to images.yml). */
export const BUILDER_SECRETS = Object.freeze(['STARCI_BUILDER_SSH_KEY', 'STARCI_BUILDER_HOST', 'STARCI_BUILDER_KNOWN_HOSTS'] as const);

/** The one line the images job prints when it builds on the runner instead. */
export const RUNNER_FALLBACK = 'remote builder unreachable, building on the runner';
