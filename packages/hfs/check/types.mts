// types.mts - the vocabulary of `starci app check`: its families, a finding, what a family says of itself and what the families of one run share.
// Nothing here reads the disk or the network.

/** The families of `starci app check`, its explicit external audit among them. The builds of an app and its boot proof are CI's. */
export const FAMILIES = ['hfs', 'format', 'secrets', 'types', 'oxlint', 'lint', 'test', 'sonar', 'audit'] as const;
export type FamilyId = (typeof FAMILIES)[number];

/** One finding of a step. Messages carry app-relative posix paths only. */
export interface Finding {
  readonly path: string;
  readonly line: number;
  readonly column: number;
  readonly rule: string;
  readonly message: string;
}

/** What one family reports on its own line: `<family>: <reason>; checked n; findings n`. */
export interface FamilyReport {
  readonly family: FamilyId;
  /** What it judged, in words. */
  readonly reason: string;
  readonly checked: number;
  readonly findings: number;
}

/** The tracked files of the app. */
export interface TrackedTree {
  readonly paths: readonly string[];
  /** Whether the work tree held `path` when the run began: a tracked file may be deleted there. */
  holds(path: string): boolean;
}

/** A running step's progress: `tick` with the count as files complete, and without one from a step that only knows it is still at work. */
export interface StepProgress {
  tick(done?: number): void;
  end(): void;
}

/** Where progress goes (stderr in the CLI). Never stdout, which keeps the diagnosis. */
export interface ProgressSink {
  step(family: FamilyId, name: string, total: number): StepProgress;
}

/** What the families of one run share: the tree they judge, where their progress goes and what they reported. */
export interface CheckSession {
  readonly root: string;
  readonly tree: TrackedTree;
  readonly progress: ProgressSink;
  readonly reports: readonly FamilyReport[];
  report(report: FamilyReport): void;
}
