import type { ArchitectureConfig } from './config.mjs';
import { treeOf } from './required-files.mjs';
import { allowsFile } from '../slot/allows.mjs';
import type { Resolver } from '../slot/slots.mjs';
import { isFeTestPath } from '../rules/test/fe-no-tests.mjs';
import { byCodeUnit } from '../../lib/list.mjs';

const RULE = 'FE_SLOT_FILE_ROLE';

/** One finding of this check. */
interface SlotFileViolation { ruleId: string; path: string; line: number; column: number; message: string; slot?: string }

/** The checker input this check reads: the layout contract and the resolver-bearing graph. */
interface FeSlotAllowsInput { config: ArchitectureConfig; graph: { resolver: Resolver } }

export function checkFeSlotAllows({ config, graph }: FeSlotAllowsInput) {
  const resolver = graph.resolver;
  const tree = treeOf(config.root);
  const violations: SlotFileViolation[] = [];
  let files = 0;
  const report = (file: string, message: string, extra: { slot?: string } = {}) => violations.push({ ruleId: RULE, path: file, line: 1, column: 1, message, ...extra });
  for (const file of [...tree.files].sort(byCodeUnit)) {
    if (isFeTestPath(file)) continue;   // FE_NO_TESTS's, the one finding of that file
    const classified = resolver.classifyPath(file);
    if (classified.status !== 'owned') continue;
    const slot = resolver.slot(classified.slot);
    if (!slot?.allows?.length) continue;
    files += 1;
    if (slot.owner === true && classified.root === classified.path) {
      report(file, `${file} sits where slot ${slot.id} expects a folder (${slot.path}); it holds ${slot.allows.join(', ')} inside a folder of its own. Move it into one.`, { slot: slot.id });
      continue;
    }
    const verdict = allowsFile(resolver, file);
    if (!verdict || verdict.allowed) continue;
    report(file, `${file} is not allowed in ${verdict.slot} (${verdict.root}); that slot holds only ${verdict.allows.join(', ')}. Rename it to an allowed role or move it to the slot it belongs to.`, { slot: verdict.slot });
  }
  return { violations, coverage: { status: 'checked', files } };
}
