// fe-grammar.mts - the install and style contract of the Grammar of an app.
import { checkGrammar } from '../../architecture/frontend-grammar.mjs';
import type { TypeContext } from '../../architecture/type-context.mjs';
import { workspaceMetadata } from '../../architecture/typescript.mjs';
import type { TreeRule } from '../rule.mjs';
import { atOf } from '../skeleton.mjs';

const CONTRACT = 'ARCH_GRAMMAR_CONTRACT_INVALID';

/** The contract of the install and of the style sources: manifests and CSS, which the old judge reads with no program. */
const contract: TreeRule = {
  codes: [CONTRACT], sides: ['fe'],
  judge({ tree, report }) {
    const { config } = tree;
    // reason: with no source files the old judge reads the workspaces of the context and nothing else of it
    const context = { workspaces: workspaceMetadata(config), files: [] } as unknown as TypeContext;
    for (const finding of checkGrammar(config, context, () => { throw new Error('no source is judged here'); })) {
      if (finding.ruleId === CONTRACT) report(CONTRACT, finding.path ?? null, finding.line === undefined ? null : atOf(finding.line, finding.column ?? 1), finding.message);
    }
  },
};

export const FE_GRAMMAR_RULES: readonly TreeRule[] = [contract];
