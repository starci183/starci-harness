// records.mts - the machine-local records of a folder, as a family reads and replaces them.
import type { CacheRecord, CheckSession } from './types.mjs';

/** The machine-local records of a folder (CheckSession.localRecords), none for a session that keeps none. */
export const localRecordsOf = (session: CheckSession, folder: string): readonly CacheRecord[] => session.localRecords?.(folder) ?? [];

/** Replaces the machine-local records of a folder (CheckSession.replaceLocal); a session that keeps none drops them. */
export const replaceLocalRecords = (session: CheckSession, folder: string, records: readonly CacheRecord[]): void => session.replaceLocal?.(folder, records);
