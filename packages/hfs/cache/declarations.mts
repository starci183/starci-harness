// declarations.mts - what each gate of `starci app check` and of `starci check` decides reuse on: one declaration a gate (the owner's standard, contexts/lane/cache/what-is-reused.yaml).
// It describes what the gate computes today and drives nothing. A gate whose key changes changes its entry in the same commit.
import type { StepId } from './schedule.mjs';
import type { FamilyId } from './types.mjs';

/** A gate of `starci app check`: a step of its graph, a family `--gate` names, or codecov. */
export type AppGateId = StepId | FamilyId | 'codecov';
/** A gate of the harness's own `starci check`: a step kind of cli/src/shared/release/check-steps.ts. */
export type HarnessGateId = 'install' | 'build' | 'typecheck' | 'declarations' | 'lint' | 'test' | 'check';

/** A gate that keeps verdicts: the judge by content, what is read for one verdict (recorded while judging, never a hand list), and the smallest thing with a verdict. */
export interface KeptVerdict {
  readonly judge: string;
  readonly reads: string;
  readonly unit: string;
  /** Required when `judge` or `reads` holds a version number, a whole lock file, a whole package tree or a whole side: why it stands there. */
  readonly wider?: string;
}
/** A gate that keeps no verdict, and why. */
export interface NeverKept { readonly never: string }
export type GateDeclaration = KeptVerdict | NeverKept;

const lint: GateDeclaration = {
  judge: 'the code each rule reaches in our canons, its settings, and the installed ESLint, parser and other plugins, and the Node major',
  reads: 'the text of the file, the declaration files its imports lead to and those that speak to every file, the code a rule was handed of other files, the inputs a rule declares, the compiler settings and manifests above it, the findings of the project graph',
  unit: 'file and rule', wider: 'a rule of a plugin from elsewhere is judged by the installed version of its package; a rule that may read code elsewhere without noting it stands by the content of all the file reaches',
};
const sonar: GateDeclaration = { judge: 'the canons and the sonar settings', reads: 'the lint records, the coverage and sonar-project.properties', unit: 'app' };

export const APP_GATES: Readonly<Record<AppGateId, GateDeclaration>> = {
  prepare: { judge: 'the codegen command and the package builds', reads: 'the program of a one-tsc package, else every file of the tree; lockfile and install record', unit: 'package', wider: 'a build script records no reads; the whole lock file: a build may load any installed package' },
  test: {
    judge: 'Jest, ts-jest and TypeScript as installed, @starci/jest-preset and @starci/test-world by content, the resolved settings of each project, of the run and of the compiler, the Jest config files, the Node major',
    reads: 'the closure of the spec, of its setup files and of every file the config names, the packages it loaded, by content, and every file or folder it read or looked for through fs; a spec that lists a folder or starts a process keeps no record', unit: 'spec',
    wider: 'the Jest toolchain counts by the version the lockfile names; verified package files count individually, listings and opaque reads by package, unstamped dependencies by the lock entry',
  },
  types: {
    judge: 'the installed TypeScript and the settings the program resolves to',
    reads: 'source paths, staged entries, configuration and compiler inputs, including imported declarations, generated sibling names and the verified package files read by the program',
    unit: 'program',
    wider: 'resolution depends on package entry points and available paths; opaque reads count by package, unstamped dependencies by the lock entry, TypeScript by its version',
  },
  lint,
  wiring: { judge: 'the code of the boot proof, by content; node', reads: 'the program and the modules the boot loaded, the names of the back end files and the content of its non-TypeScript files', unit: 'app', wider: 'a boot may read a file with no import' },
  analyses: {
    judge: 'the code of @starci/hfs each child ran, module by module without comments; for the contracts also the code that compares them',
    reads: 'the sources of the whole side, and what the child read besides, recorded while it ran: packages, files outside the side, folders it listed, what git answered',
    unit: 'side and analysis', wider: 'the analyses build the program of a whole side; one that could not be followed stands by the content of @starci/hfs and every installed package',
  },
  hfs: {
    judge: 'the code the rules over the tree reach, and hfs.json',
    reads: 'the file and those its rules declare; for a rule across files, the files it read and the list of tracked paths',
    unit: 'file and rule, or scope', wider: 'shared imports, initialization and rules without an exclusive implementation use the common check digest',
  },
  secrets: {
    judge: 'the code the rules over the tree reach, and hfs.json', reads: 'the file and those its rules declare',
    unit: 'file and rule', wider: 'shared imports, initialization and rules without an exclusive implementation use the common check digest',
  },
  format: {
    judge: 'Prettier and the plugins the file names, by content', reads: 'the file, the options Prettier resolves for it, the .editorconfig files above it and .prettierignore', unit: 'file',
    wider: 'a package published without a digest of its content counts by its lock entry and, not installed, by its version; a plugin written in the repository is judged every run',
  },
  db: { judge: 'the code of the database rules, by content; the installed TypeScript', reads: 'the db files in the tree, at the merge-base and at HEAD, and the previous release', unit: 'input set' },
  checks: {
    judge: "the check's own code and what it imports, and the code that starts it",
    reads: 'the paths the check declares and what its run read, recorded; for the boot proof, what composing one app read',
    unit: 'check, app or package', wider: 'a check whose run cannot be followed (another program, a whole tree listed) and the check of a nivoos package stand by the content of @starci/hfs and every installed package',
  },
  uiaudit: { never: 'it judges the screens the diff touches, every time' },
  audit: { never: 'the advisories of the registry change outside the tree' },
  coverage: { never: 'it reads the coverage this run merged' },
  sonar,
  codecov: { judge: 'the codecov settings', reads: 'the coverage and codecov.yml', unit: 'app' },
  ratchet: { never: 'it compares the staged files with HEAD from the lint records' },
  build: { judge: 'the build command, the Node major and, for the database step, the installed drift check by content', reads: 'the files built and the lock closure of what they load', unit: 'step' },
  'sonar-scan': { judge: 'the scanner command, the code of the scan and the server it asked', reads: 'what is handed to the scanner; the verdict is kept on this computer only, never in CI', unit: 'app' },
};

const tree = (reads: string): GateDeclaration => ({
  judge: 'the harness cache format and the version of the cached steps',
  reads, unit: 'package', wider: 'a step of the harness records no reads: the tracked trees of the package and of those it depends on stand for them',
});
export const HARNESS_GATES: Readonly<Record<HarnessGateId, GateDeclaration>> = {
  install: { never: 'it prepares the tree and judges nothing' },
  build: tree('the whole tree of the package and its closure'),
  typecheck: tree('the whole tree of the package and its closure'),
  declarations: tree('the whole tree of the package and its closure'),
  lint: tree('the whole tree of the package and its closure'),
  test: tree('the whole tree of the package and its closure, and the top-level trees its specs read'),
  check: { never: 'the light checks of the whole repository run every time' },
};
