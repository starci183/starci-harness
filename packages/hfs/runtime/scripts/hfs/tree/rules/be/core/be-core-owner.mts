// be-core-owner.mts - who may import a raw infrastructure library (`BE_INFRA_OWNER`) or a sibling service app (`BE_SERVICE_ISOLATION`),.
import path from 'node:path';
import type { Judging, TreeRule } from '../../../rule.mjs';
import type { TreeFile } from '../../../side-tree.mjs';
import { inTestWorld, isRelative, judgedFiles, resolveRelative } from './be-core-shared.mjs';

const SLOT_OWNER = 'slot:';

// -- the owners of infrastructure libraries ----------------------------------------------------------------------

/** The longest key of the table a specifier is, or is a subpath of; a `node:` builtin also by its bare name. */
const keyOf = (table: Readonly<Record<string, readonly string[]>>, specifier: string): string | null => {
  const variants = [specifier, specifier.startsWith('node:') ? specifier.slice(5) : `node:${specifier}`];
  const keys = variants.flatMap(variant => Object.keys(table).filter(key => variant === key || variant.startsWith(`${key}/`)));
  return keys.reduce<string | null>((best, key) => (best === null || key.length > best.length ? key : best), null);
};

const judgeImports = ({ ask, report }: Judging, { rel, skeleton }: TreeFile): void => {
  const table = (ask.params as unknown as { infraOwners: Readonly<Record<string, readonly string[]>> }).infraOwners;
  const root = ask.ownerOf(rel);
  const here = root === null ? null : root.split('/').slice(-2).join('/');
  const isWorld = inTestWorld(ask, rel);
  for (const use of skeleton.uses) {
    const key = use.form === 'import-type' ? null : keyOf(table, use.specifier);
    const owners = key !== null && Object.hasOwn(table, key) ? table[key] : undefined;
    if (!owners) continue;
    const isOwned = owners.some(owner => (owner.startsWith(SLOT_OWNER) ? ask.slotOf(rel) === owner.slice(SLOT_OWNER.length) : owner === here));
    if (isOwned || (isWorld && owners.length > 0 && !owners.includes('platform/logging'))) continue;
    const name = use.specifier;
    if (owners.length === 0) report('BE_INFRA_OWNER', rel, use.at, `\`${name}\` is not used in a back end: its job belongs to another owner's port (config through the typed \`<c>.config.ts\`, events through \`eventBus.publish(event, tx)\` of \`platform/event-bus\`, schedules and background jobs through a queue's BullMQ job scheduler of \`platform/queue\`, a model call through the LangChain client of \`integrations/ai\` and the ai-router gateway, an agent loop in the agent runtime). Remove it.`);
    else {
      const labels = owners.map(owner => (owner.startsWith(SLOT_OWNER) ? `the \`${owner.slice(SLOT_OWNER.length)}\` slot` : `\`${owner}\``)).join(', ');
      report('BE_INFRA_OWNER', rel, use.at, `\`${name}\` is owned by ${labels}. Use that capability's port (injected with its \`Inject*()\` decorator) instead of the raw library, or move this code into the owner.`);
    }
  }
};

// -- service apps ------------------------------------------------------------------------------------------------

const judgeServices = ({ ask, tree, report }: Judging, { rel, skeleton }: TreeFile): void => {
  const isAppSlot = (file: string): boolean => Boolean(ask.slotOf(file)?.startsWith('be.app.'));
  const self = isAppSlot(rel) ? ask.ownerOf(rel) : null;
  if (!self) return;
  for (const use of skeleton.uses) {
    if (use.form !== 'import' && use.form !== 'export' && use.form !== 'dynamic') continue;
    const led = isRelative(use.specifier) ? null : tree.lead(rel, use.specifier);
    const target = isRelative(use.specifier) ? resolveRelative(rel, use.specifier) : tree.aliased(use.specifier) ?? led?.replace(/\.[cm]?[jt]sx?$/u, '') ?? null;
    if (!target) continue;
    const reached = [`${target}.ts`, `${target}/index.ts`].find(isAppSlot);
    const other = reached ? ask.ownerOf(reached) : null;
    if (!other || other === self) continue;
    const name = (root: string): string => path.posix.basename(path.posix.dirname(root));
    report('BE_SERVICE_ISOLATION', rel, use.at, `\`${use.specifier}\` reaches into the service app \`${name(other)}\` from \`${name(self)}\`. Services share only the \`src\` libraries; call the sibling through its API client or consume its events through the vendored contract (\`be/contracts/${name(other)}/\`).`);
  }
};

export const BE_CORE_OWNER_RULES: readonly TreeRule[] = [{
  codes: ['BE_INFRA_OWNER', 'BE_SERVICE_ISOLATION'], sides: ['be'],
  judge(judging) {
    for (const file of judgedFiles(judging.tree)) {
      if (!file.package) judgeImports(judging, file);
      for (const judge of [judgeServices]) judge(judging, file);
    }
  },
}];
