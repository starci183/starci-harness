// fake-session.mts - the in-memory CheckSession specs run families against: a tree given as text and a log of everything the family did. It touches no disk and no clock.
import type { CheckSession, FamilyId, FamilyReport, ProgressSink, StepProgress } from './types.mjs';

/** One progress event the fake saw. */
export type ProgressEvent =
  | { readonly kind: 'start'; readonly family: FamilyId; readonly name: string; readonly total: number }
  | { readonly kind: 'tick'; readonly family: FamilyId; readonly name: string; readonly done: number | undefined }
  | { readonly kind: 'end'; readonly family: FamilyId; readonly name: string };

export interface FakeSessionOptions {
  /** The work tree: app-relative posix path to text. */
  readonly files?: Readonly<Record<string, string>>;
  /** The app root the families read beside the index (its `package-lock.json`); a folder that does not exist by default. */
  readonly root?: string;
}

/** The fake, with the logs a spec asserts on. */
export interface FakeSession extends CheckSession {
  readonly events: ProgressEvent[];
  readonly reports: FamilyReport[];
}

export function createFakeSession(options: FakeSessionOptions = {}): FakeSession {
  const paths = Object.keys(options.files ?? {}).sort();
  const events: ProgressEvent[] = [];
  const reports: FamilyReport[] = [];
  const progress: ProgressSink = {
    step(family, name, total): StepProgress {
      events.push({ kind: 'start', family, name, total });
      return {
        tick: (done) => void events.push({ kind: 'tick', family, name, done }),
        end: () => void events.push({ kind: 'end', family, name }),
      };
    },
  };
  return {
    root: options.root ?? '/fake/app',
    tree: { paths, holds: (path) => paths.includes(path) },
    events,
    reports,
    report: (report) => void reports.push(report),
    progress,
  };
}
