// session.mts - what the families of one `starci app check` share (types.mts CheckSession): the tracked files, the progress sink and the reports.
import fs from 'node:fs';
import path from 'node:path';
import type { CheckSession, FamilyReport, ProgressSink } from './types.mjs';

/** The run over the tracked files of the app at `root` (app-relative posix paths), read from the work tree. */
export function createSession({ root, tracked, progress }: { root: string; tracked: readonly string[]; progress: ProgressSink }): CheckSession {
  const reports: FamilyReport[] = [];
  const paths = [...tracked].sort(), known = new Set(paths);
  const holds = (file: string): boolean => known.has(file) && fs.statSync(path.join(root, file), { throwIfNoEntry: false })?.isFile() === true;
  return { root, tree: { paths, holds }, progress, reports, report: (report) => void reports.push(report) };
}
