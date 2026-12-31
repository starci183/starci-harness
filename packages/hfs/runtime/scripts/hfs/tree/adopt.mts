// adopt.mts - findings of a check that needs no skeleton: the lists of tracked files, the declarations, documents and tokens.
import type { Judging } from './rule.mjs';
import { atOf } from './skeleton.mjs';

interface Violation { readonly ruleId: string; readonly path?: string | null | undefined; readonly line?: number | undefined; readonly column?: number | undefined; readonly message: string }

export const adopt = ({ report }: Judging, violations: readonly Violation[]): void => {
  for (const { ruleId, path, line, column, message } of violations) report(ruleId, path ?? null, line === undefined ? null : atOf(line, column ?? 1), message);
};
