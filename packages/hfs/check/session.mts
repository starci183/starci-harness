// session.mts - what the families of one `starci app check` share (types.mts CheckSession): the tracked files with their content hashes, the progress sink and the reports.
import { createContentIndex } from './content-index.mjs';
import type { CheckSession, FamilyReport, ProgressSink } from './types.mjs';

/** The run over the tracked files of the app at `root` (app-relative posix paths), read from the work tree. */
export function createSession({ root, tracked, progress }: { root: string; tracked: readonly string[]; progress: ProgressSink }): CheckSession {
  const reports: FamilyReport[] = [];
  return { root, index: createContentIndex(root, tracked), progress, reports, report: (report) => void reports.push(report) };
}
