// gate-cost.mts - the cost every gate of `starci app check` declares, and the one place the two levels are derived from (contexts/project/cicd.md "Gate levels").
// The split is by COST, never by moment: a STATIC gate only reads files and settles in seconds against the committed cache (the hfs rules, the plaintext
// secret scan, the managed-file sync, the declaration schemas, Prettier, the database rules, the ui-audit list), so it runs at every level, the fast level of a
// landing on dev and the pre-push hook included; a HEAVY gate builds, boots, lints the whole program or runs a suite (wiring, lint, sonar, build, audit, the
// whole unit suite), so it runs once at the main cut. Three heavy families still run at the fast level, scoped to the lane, because a red one breaks dev for
// everyone at once: types (with its package builds and codegen), diff-scoped lint (changed TS/TSX, CSS and Grammar importers), and the lane's own tests. The law this file holds: a release check that finds a finding of a
// static gate the fast level did not run is a harness defect, so the fast level is computed from these declarations and `check-fast-level.spec.mts`
// asserts every static gate is in it.
import type { StepId } from './schedule.mjs';
import { FAMILIES, type FamilyId } from './types.mjs';

/** What a gate costs: `static` reads files only (seconds against the committed cache), `heavy` builds, boots, lints the whole program or runs a suite. */
export type GateCost = 'static' | 'heavy';

/** One gate's declared cost and the reason, which the fast level's start line and the docs repeat. */
export interface CostEntry { readonly cost: GateCost; readonly why: string }

/** Every family of `app check` with its cost. A new family is declared here, or the spec that walks FAMILIES is red. */
export const FAMILY_COST: Readonly<Record<FamilyId, CostEntry>> = Object.freeze({
  hfs: { cost: 'static', why: 'the hfs rules, the managed-file sync, the declaration schemas and the docs paths read files, keyed by content in the committed cache' },
  secrets: { cost: 'static', why: 'the plaintext secret scan reads each file, keyed by its hash' },
  format: { cost: 'static', why: 'Prettier judges each changed file, keyed by its hash' },
  db: { cost: 'static', why: 'the database rules read db/ and the migrations' },
  uiaudit: { cost: 'static', why: 'the ui-audit list reads the screens the diff touches (a local to-do list, never judged under --env prod)' },
  types: { cost: 'heavy', why: 'tsc over every program, after the package builds and codegen' },
  test: { cost: 'heavy', why: 'Jest runs the unit specs' },
  lint: { cost: 'heavy', why: 'ESLint and stylelint load the whole program per side' },
  wiring: { cost: 'heavy', why: 'the boot proof starts every back-end app' },
  sonar: { cost: 'heavy', why: 'the Sonar baseline reads the merged coverage of the whole suite' },
  build: { cost: 'heavy', why: 'the CI build of every side' },
  audit: { cost: 'heavy', why: 'the dependency audit asks the registry' },
});

/** The heavy families the fast level still runs, scoped to the lane: a red one breaks dev for everyone at once. */
export const LANE_FAMILIES: readonly FamilyId[] = Object.freeze(['types', 'lint', 'test']);

/** The steps of the check graph that belong to no family, with their cost. `prepare` and `analyses` run wherever a family that reads them does, at the fast level too; the others only where every family they read runs. */
export const STEP_COST: Readonly<Partial<Record<StepId, CostEntry>>> = Object.freeze({
  prepare: { cost: 'heavy', why: 'generates the code of the app and builds its workspace packages, when their stamps no longer hold' },
  analyses: { cost: 'heavy', why: 'the parts of the hfs family below: at the fast level it only reads their records' },
  checks: { cost: 'heavy', why: 'the project checks of ext/manifest.json, the nivoos package checks, the boot entries and the distribution tools run commands' },
  coverage: { cost: 'heavy', why: 'reads the merged lcov of the whole suite' },
  ratchet: { cost: 'heavy', why: 'lints every file the branch touched' },
  'sonar-scan': { cost: 'heavy', why: 'scans against the Sonar server' },
});

/**
 * The parts of the hfs family that are no file read but a whole-program analysis or a child process. The fast level runs the hfs family without them: it reuses
 * their committed records when the side they key on is unchanged (free), and otherwise leaves them to the main cut. Their findings are therefore the only hfs
 * findings a release may add to a green fast level, and they are named here.
 */
export const HEAVY_HFS_PARTS: Readonly<Record<'contract-emit' | 'machine' | 'unused-symbol', string>> = Object.freeze({
  'contract-emit': 'runs the app\'s contract emitter as a child process over the back end',
  machine: 'the architecture machine analyses the whole program of each side',
  'unused-symbol': 'the whole-program unused-symbol analysis (92 of 141 seconds of the pass on a 13.7k-file app)',
});

/** The families of the fast level (`app check --level dev`): every static family, then the lane's own heavy ones, in FAMILIES order. */
export const DEV_LEVEL_FAMILIES: readonly FamilyId[] = Object.freeze(FAMILIES.filter((family) => FAMILY_COST[family].cost === 'static' || LANE_FAMILIES.includes(family)));

/** The families only the full level runs: every heavy family the lane does not need. */
export const FULL_ONLY_FAMILIES: readonly FamilyId[] = Object.freeze(FAMILIES.filter((family) => !DEV_LEVEL_FAMILIES.includes(family)));
