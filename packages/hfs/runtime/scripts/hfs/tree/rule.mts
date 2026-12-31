// rule.mts - what a rule of the tree is, and how the rules of a side are run.
import { askOf, type Ask } from './ask.mjs';
import type { SideTree } from './side-tree.mjs';
import { placeOf, type At } from './skeleton.mjs';

export interface Finding {
  readonly ruleId: string;
  readonly path: string | null;
  readonly line?: number;
  readonly column?: number;
  readonly message: string;
}

export interface Judging {
  readonly tree: SideTree;
  readonly ask: Ask;
  /** One finding; without a place it speaks of the whole file, without a path of the side. */
  report(code: string, rel: string | null, at: At | null, message: string): void;
}

export interface TreeRule {
  /** Every code it can report. */
  readonly codes: readonly string[];
  readonly sides: readonly ('be' | 'fe')[];
  judge(judging: Judging): void;
}

/** Every finding of the rules that hold on the side of the tree, in the order of the rules. */
export const runRules = (tree: SideTree, rules: readonly TreeRule[]): Finding[] => {
  const findings: Finding[] = [];
  const ask = askOf(tree);
  for (const rule of rules) {
    if (!rule.sides.some(side => side === tree.profile)) continue;
    rule.judge({
      tree, ask,
      report(code, rel, at, message) {
        if (!rule.codes.includes(code)) throw new Error(`a rule reports ${code}, which is none of its codes: ${rule.codes.join(', ')}`);
        findings.push({ ruleId: code, path: rel, ...(at === null ? {} : placeOf(at)), message });
      },
    });
  }
  return findings;
};
