// types.mts - the vocabulary of `starci app check`: its families, a finding, what a family says of itself and what the families of one run share.
// Nothing here reads the disk or the network.

/** The families of `starci app check`, its explicit external audit among them. The builds of an app and its boot proof are CI's. */
export const FAMILIES = ['hfs', 'format', 'secrets', 'types', 'oxlint', 'lint', 'test', 'sonar', 'audit'] as const;
export type FamilyId = (typeof FAMILIES)[number];

/** Plain JSON, the only thing a kept record carries: no undefined, no functions, no dates. */
export type JsonValue = null | boolean | number | string | readonly JsonValue[] | { readonly [key: string]: JsonValue };

/** One finding of a step. Messages carry app-relative posix paths only. */
export interface Finding {
  readonly path: string;
  readonly line: number;
  readonly column: number;
  readonly rule: string;
  readonly message: string;
}

/** What one family reports on its own line: `<family>: <reason>; checked n, reused n; findings n`. */
export interface FamilyReport {
  readonly family: FamilyId;
  /** What it judged and against what, in words. */
  readonly reason: string;
  readonly checked: number;
  /** Only the unit specs reuse anything: the results this computer keeps of them (spec-store.mts). */
  readonly reused: number;
  readonly findings: number;
}

/** The tracked files of the app and their normalised content hashes. */
export interface ContentIndex {
  readonly paths: readonly string[];
  /** The hash of `path` now, or undefined when the work tree no longer holds it. */
  hashOf(path: string): string | undefined;
}

/** A running step's progress: `tick` as files complete. */
export interface StepProgress {
  tick(done: number, reused: number, checked: number): void;
  end(): void;
}

/** Where progress goes (stderr in the CLI). Never stdout, which keeps the diagnosis. */
export interface ProgressSink {
  step(family: FamilyId, name: string, total: number): StepProgress;
}

/** What the families of one run share: the tree they judge, where their progress goes and what they reported. */
export interface CheckSession {
  readonly root: string;
  readonly index: ContentIndex;
  readonly progress: ProgressSink;
  readonly reports: readonly FamilyReport[];
  report(report: FamilyReport): void;
}
