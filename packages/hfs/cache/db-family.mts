// Path checks depend on names, while SQL analysis reads contents, Git history and the previous release.
import { dbPathFinding } from '../runtime/scripts/hfs/rules/database.mjs';
import { dbPathIssue } from '../runtime/scripts/hfs/rules/database-path.mjs';
import { baseInputs, compact, dbContentExtras, DB_FOLDER, isDbInput, runDbContent } from './db-content.mjs';
import { hashText } from './hash.mjs';
import { judgeDigest } from './judge-digest.mjs';
import { RecordSet, localRecordsOf, replaceLocalRecords, scopedStep } from './records.mjs';
import { makeReport } from './report.mjs';
import type { CheckFinding } from '../runtime/scripts/hfs/check.mjs';
import type { CheckSession, FamilyReport } from './types.mjs';

export { baseInputs, compact, DB_FOLDER, dbMergeBase, isDbInput } from './db-content.mjs';

/** The combined key for callers that reuse a verdict of both stages. */
export function dbKeyExtras(repoRoot: string, base: string): Record<string, string> | null {
  const extras = dbContentExtras(repoRoot, base);
  const paths = judgeDigest(repoRoot, [new URL('./db-family.mjs', import.meta.url)]);
  return extras === null || paths === null ? null : { ...extras, paths, 'base-inputs': baseInputs(repoRoot, base), 'head-inputs': baseInputs(repoRoot, 'HEAD') };
}

export async function runDbFamily(session: CheckSession, { repoRoot, tracked, base }: { repoRoot: string; tracked: readonly string[]; base?: string | undefined }): Promise<{ findings: CheckFinding[]; report: FamilyReport }> {
  const decision = session.decide('db');
  const records = new RecordSet(localRecordsOf(session, DB_FOLDER));
  // An older harness committed the record: it is dropped from the committed folder (and read once as the findings known before).
  const committed = session.records(DB_FOLDER);
  const previous = records.hasStep('db-rules') ? [...records.findings('db-path'), ...records.findings('db-rules')] : new RecordSet(committed).findings('db-rules');
  const inputs = session.index.paths.filter(isDbInput);
  const step = session.progress.step('db', 'rules', inputs.length);
  const diff = decision.mode === 'diff';
  const paths = tracked.filter(isDbInput);
  records.retain('db-path', new Set(paths));
  const judge = judgeDigest(repoRoot, [new URL('../runtime/scripts/hfs/rules/database-path.mjs', import.meta.url)]);
  const checked = new Set<string>();
  const findings: CheckFinding[] = [];
  for (const file of paths) {
    const key = hashText(JSON.stringify([judge, file]));
    const part = await scopedStep(session, records, {
      path: file, step: 'db-path', key, reuse: diff && judge !== null, inputs: [file],
      compute: () => dbPathIssue(file),
      compact: issue => issue === null ? [] : [compact(dbPathFinding(file, issue))],
    });
    if (!part.reused) checked.add(file);
    if (part.value !== null) {
      const finding = dbPathFinding(file, part.value);
      findings.push(finding);
      // Compare against yesterday's wording once, then keep today's for the next run.
      if (part.reused && session.unchanged([file])) records.put({ path: file, step: 'db-path', hash: key, data: part.value, findings: [compact(finding)] });
    }
  }
  const pathCount = checked.size;
  const content = await runDbContent(session, records, repoRoot, base, tracked, diff);
  if (!content.reused) for (const file of content.inputs) checked.add(file);
  findings.push(...content.value as unknown as CheckFinding[]);
  const reused = inputs.filter(file => !checked.has(file)).length;
  step.tick(inputs.length, reused, checked.size);
  step.end();
  replaceLocalRecords(session, DB_FOLDER, records.toArray());
  if (committed.length > 0) session.replace(DB_FOLDER, []);
  const reason = decision.reason + ' (' + String(pathCount) + ' paths checked, SQL analysis ' + (content.reused ? 'reused' : 'ran') + ')';
  const report = makeReport({ family: 'db', mode: decision.mode, reason, checked: checked.size, reused, previous, current: findings.map(compact) });
  session.report(report);
  return { findings, report };
}
