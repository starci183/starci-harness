// fe-grammar.mts - the install and style contract of the Grammar of an app.
import { checkGrammar } from '../../../architecture/frontend-grammar.mjs';
import { workspaceMetadata } from '../../../architecture/typescript.mjs';
import type { TreeRule } from '../../rule.mjs';
import { atOf } from '../../skeleton.mjs';

const CONTRACT = 'ARCH_GRAMMAR_CONTRACT_INVALID';

/** The contract of the install and of the style sources: manifests and CSS, no program. */
const contract: TreeRule = {
  codes: [CONTRACT], sides: ['fe'],
  judge({ tree, report }) {
    const { config } = tree;
    for (const finding of checkGrammar(config, { workspaces: workspaceMetadata(config) })) {
      report(CONTRACT, finding.path ?? null, finding.line === undefined ? null : atOf(finding.line, finding.column ?? 1), finding.message);
    }
  },
};

export const FE_GRAMMAR_RULES: readonly TreeRule[] = [contract];
