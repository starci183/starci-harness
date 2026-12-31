import type { ArchitectureConfig } from './config.mjs';
import { treeOf } from './required-files.mjs';
import { allowsFile } from '../slot/allows.mjs';
import type { Resolver } from '../slot/slots.mjs';
import { isFeTestPath } from '../rules/test/fe-no-tests.mjs';
import { byCodeUnit } from '../../lib/list.mjs';
import { isStaticAssetOutside } from '../rules/app/statics-outside.mjs';

const RULE = 'FE_SLOT_FILE_ROLE';

const CSS_HOME = 'CSS stands in app/globals.css or in `<name>.fragment.css` of a Fragment.';
/** The stylesheets of an app's source a slot that names no files may hold. */
const APP_CSS = /^apps\/[^/]+\/src\/(?:modules\/brand\/brand\.css$|(?:.*\/)?[^/]+\.fragment\.css$|app\/globals\.css$)/u;
const COMPONENT_HOMES = 'A hook goes to `hooks/`, a pure function to `modules/utils/`, a shape to `modules/types/`, a component of its own to `components/blocks/<category>/`.';
/** Where what a slot refuses usually goes. */
const HINTS: Readonly<Record<string, string>> = {
  'fe.components': COMPONENT_HOMES,
  'fe.feature': COMPONENT_HOMES,
  'fe.route': 'A page stands under `[locale]`; a screen lives in `features/pages/<Name>/`. The front end serves no API: a webhook goes to the back end.',
  'fe.hooks': 'Hooks are `use<Name>.ts`; the other helpers of the domain go in `<domain>.shared.ts`; a guest read for the head or the preview image of a page goes in `<name>.server.ts`.',
  'fe.hooks.swr': 'A stream or GraphQL subscription hook is `useSubscribe<X>Swr.ts` in a `subscriptions/` folder, one hook per file.',
};
const hintOf = (slot: string, file: string): string => {
  const hint = file.endsWith('.css') ? CSS_HOME : HINTS[slot];
  return hint === undefined ? '' : ` ${hint}`;
};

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
    if (isStaticAssetOutside(`fe/${file}`)) continue;   // HFS_STATIC_ASSET_OUTSIDE_STATICS's
    const classified = resolver.classifyPath(file);
    if (classified.status !== 'owned') continue;
    const slot = resolver.slot(classified.slot);
    if (!slot?.allows?.length) {
      if (slot && file.endsWith('.css') && /^apps\/[^/]+\/src\//u.test(file) && !APP_CSS.test(file)) report(file, `${file} is not allowed in ${slot.id}. ${CSS_HOME}`, { slot: slot.id });
      continue;
    }
    files += 1;
    if (slot.owner === true && classified.root === classified.path) {
      report(file, `${file} sits where slot ${slot.id} expects a folder (${slot.path}); it holds ${slot.allows.join(', ')} inside a folder of its own. Move it into one.${hintOf(slot.id, file)}`, { slot: slot.id });
      continue;
    }
    const verdict = allowsFile(resolver, file);
    if (!verdict || verdict.allowed) continue;
    report(file, `${file} is not allowed in ${verdict.slot} (${verdict.root}); that slot holds only ${verdict.allows.join(', ')}. Rename it to an allowed role or move it to the slot it belongs to.${hintOf(verdict.slot, file)}`, { slot: verdict.slot });
  }
  return { violations, coverage: { status: 'checked', files } };
}
