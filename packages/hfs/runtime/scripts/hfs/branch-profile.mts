// branch-profile.mts - the branch profile a run of `starci app check` is under: the branch it judges, chosen automatically, and the profile the stack
// declaration states for it (`branches` of .starcistacks/application-stacks.yaml, read by scripts/lib/stack-declaration.mts readBranchProfiles).
//   CI         a pull request (GITHUB_BASE_REF) into the default branch runs the full gate; any other pull request is judged as its source branch
//              (GITHUB_HEAD_REF); a push is judged as its branch (GITHUB_REF refs/heads/<branch>, a tag is no branch)
//   hook       STARCI_JUDGED_BRANCH, which the managed pre-push hook sets to `main` for a push of main or a release tag: that push is judged as main, whatever branch is checked out
//   elsewhere  the checked-out branch (`git rev-parse --abbrev-ref HEAD`; a detached HEAD is no branch)
// A branch takes its own entry, else every pattern entry that matches it (`ui/*` for ui/3), merged to the stricter mode per gate (profileFor).
// The default branch is the declaration's (ci.github.defaultBranch, else main), or CI's STARCI_DEFAULT_BRANCH when it is set. No branch, the default branch, a branch with no profile and a declaration with any HFS_BRANCH_PROFILE_INVALID problem run the full gate: every gate blocks.
import { runGit } from '../api/git/lib.mjs';
import { findStackDeclaration, optionalGatePolicy, profileFor, profilePolicy, readBranchProfiles, readGateDeclarations, type GateMode, type ProfileGate } from '../lib/stack-declaration.mjs';

/**
 * The branch profile a run is under: the branch, how it was chosen, the profile's name when one applies (else null: the full gate), the declaration key that
 * gave it (the branch itself, or the pattern such as `ui/*` that covers it) and each gate's mode.
 */
export interface ActiveProfile { branch: string | null; source: string; profile: string | null; modes: Record<ProfileGate, GateMode>; declaredOff: Partial<Record<ProfileGate, string>> }

const FULL_GATE: Record<ProfileGate, GateMode> = Object.freeze({ hfs: 'blocking', format: 'blocking', secrets: 'blocking', wiring: 'blocking', types: 'blocking', lint: 'blocking', test: 'blocking', sonar: 'blocking', codecov: 'blocking', build: 'blocking', audit: 'blocking', checks: 'blocking', coverage: 'blocking', deps: 'blocking', uiaudit: 'report' });
const set = (value: string | undefined): string | null => (value !== undefined && value.trim() !== '' ? value.trim() : null);

/** The branch a run judges and how it was chosen: a pull request into `defaultBranch` is judged as the default branch. */
export function judgedBranch(repoRoot: string, env: NodeJS.ProcessEnv, defaultBranch: string): { branch: string | null; source: string } {
  const pushed = set(env.STARCI_JUDGED_BRANCH);
  if (pushed !== null) return { branch: pushed, source: 'the branch the push moves (STARCI_JUDGED_BRANCH, set by the managed pre-push hook)' };
  const base = set(env.GITHUB_BASE_REF);
  if (base !== null) {
    if (base === defaultBranch) return { branch: defaultBranch, source: `a pull request into ${defaultBranch} (GITHUB_BASE_REF)` };
    return { branch: set(env.GITHUB_HEAD_REF), source: `a pull request from its source branch (GITHUB_HEAD_REF, into ${base})` };
  }
  const ref = set(env.GITHUB_REF);
  if (ref !== null) return ref.startsWith('refs/heads/') ? { branch: ref.slice('refs/heads/'.length), source: 'the pushed branch (GITHUB_REF)' } : { branch: null, source: `${ref} is not a branch (GITHUB_REF)` };
  const head = runGit(['rev-parse', '--abbrev-ref', 'HEAD'], { dir: repoRoot });
  const name = !head.error && head.status === 0 ? String(head.stdout ?? '').trim() : '';
  return name !== '' && name !== 'HEAD' ? { branch: name, source: 'the checked-out branch (git rev-parse --abbrev-ref HEAD)' } : { branch: null, source: 'no checked-out branch' };
}

/**
 * The branch profile of a run at `repoRoot` under `env`, with the gates the app switches off for every branch (`gates` of the declaration, contexts/lane/lint/gate-off.yaml: the one reader
 * of that block, so `app check`, the hooks, the release gate and the rendered CI agree). A gate declared off is off on the default branch too, and wins over any branch profile.
 */
export function activeProfile(repoRoot: string, env: NodeJS.ProcessEnv = process.env): ActiveProfile {
  return resolveProfile(repoRoot, env)
}

/** Only the selected modes are needed for local file checks. Avoid spawning Git if no branch can change any of them. */
export function selectedModes<G extends ProfileGate>(repoRoot: string, env: NodeJS.ProcessEnv, gates: readonly G[]): Pick<ActiveProfile["modes"], G> {
    return resolveProfile(repoRoot, env, gates).modes
}

function resolveProfile(repoRoot: string, env: NodeJS.ProcessEnv, gates?: readonly ProfileGate[]): ActiveProfile {
  const declaration = findStackDeclaration(repoRoot);
  const switched = readGateDeclarations(declaration.doc, optionalGatePolicy(env));
  const profile = branchProfile(repoRoot, env, declaration.doc, gates)
  const modes = { ...profile.modes };
  for (const gate of Object.keys(switched.off) as ProfileGate[]) modes[gate] = 'off';
  // The UI audit never blocks: a profile that names it blocking still only reports it.
  if (modes.uiaudit === 'blocking') modes.uiaudit = 'report';
  return { ...profile, modes, declaredOff: switched.off };
}

function branchProfile(repoRoot: string, env: NodeJS.ProcessEnv, doc: unknown, gates?: readonly ProfileGate[]): Omit<ActiveProfile, "declaredOff"> {
  const read = readBranchProfiles(doc, profilePolicy(env));
  if (gates && !Object.values(read.profiles).some(profile => gates.some(gate => profile[gate] !== undefined))) {
      return { branch: null, source: "the selected gates have no branch overrides", profile: null, modes: { ...FULL_GATE } }
  }
  const defaultBranch = set(env.STARCI_DEFAULT_BRANCH) ?? read.defaultBranch;
  const { branch, source } = judgedBranch(repoRoot, env, defaultBranch);
  // The default branch never takes a profile, whatever a pattern would match (the reader refuses such a pattern too; STARCI_DEFAULT_BRANCH may name another branch).
  const declared = branch === null || branch === defaultBranch ? null : profileFor(read.profiles, branch);
  if (branch === null || declared === null || read.problems.length > 0) return { branch, source, profile: null, modes: { ...FULL_GATE } };
  return { branch, source, profile: declared.key, modes: { ...FULL_GATE, ...declared.gates } };
}

const RANK: Record<GateMode, number> = { off: 0, report: 1, blocking: 2 };
/** The stronger of two modes: a family two gates share (sonar and codecov select the one sonar family) runs as the stricter of them. */
export const stronger = (a: GateMode, b: GateMode): GateMode => (RANK[a] >= RANK[b] ? a : b);

/** The mode of each check family under a profile: every family is its gate, the sonar family the stronger of sonar and codecov. */
export function familyModes(profile: ActiveProfile): Record<string, GateMode> {
  const { codecov, sonar, ...rest } = profile.modes;
  return { ...rest, sonar: stronger(sonar, codecov) };
}

/** How a profile is named in a message: `branch profile dev`, or `branch profile ui/* (pattern)` when a pattern covers the branch. */
export const profileLabel = (profile: ActiveProfile): string => (profile.profile === null ? 'no branch profile' : profile.profile === profile.branch ? `branch profile ${profile.profile}` : `branch profile ${profile.profile} (a pattern covering ${profile.branch ?? 'the branch'})`);

/** How a gate the declaration switches off reads wherever gates are listed: `off (declared: <reason>)`, never silently absent and never counted as passed. */
export const offLine = (profile: ActiveProfile, gate: ProfileGate): string => `off (declared: ${profile.declaredOff[gate] ?? 'no reason'})`;

/** The one-line notice of every gate a profile does not keep blocking: `<gate>: report on branch <b> (branch profile ...)`, and of every gate the app declares off: `<gate>: off (declared: <reason>)`. */
export function profileNotices(profile: ActiveProfile): string[] {
  const declared = (Object.keys(profile.declaredOff) as ProfileGate[]).map((gate) => `${gate}: ${offLine(profile, gate)}, not run and not counted as passed (gates of .starcistacks/application-stacks.yaml)`);
  if (profile.profile === null) return declared;
  return declared.concat((Object.entries(profile.modes) as [ProfileGate, GateMode][]).filter(([gate, mode]) => mode !== 'blocking' && profile.declaredOff[gate] === undefined)
    .map(([gate, mode]) => `${gate}: ${mode === 'off' ? 'off, not run' : 'report, its findings are listed but never count'} on branch ${profile.branch ?? (profile.profile as string)} (${profileLabel(profile)} of .starcistacks/application-stacks.yaml; ${profile.source})`));
}
