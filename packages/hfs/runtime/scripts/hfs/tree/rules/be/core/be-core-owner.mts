// be-core-owner.mts - who may import a raw infrastructure library (`BE_INFRA_OWNER`) that another owner wraps.
import type { Judging, TreeRule } from '../../../rule.mjs';
import type { TreeFile } from '../../../side-tree.mjs';
import { applicationSource } from '../../../../rules/app/package-facts.mjs';
import { inTestWorld, judgedFiles } from './be-core-shared.mjs';

const SLOT_OWNER = 'slot:';

// -- the owners of infrastructure libraries ----------------------------------------------------------------------

type Table = Readonly<Record<string, readonly string[]>>;

/** The longest key of the table a specifier is, or is a subpath of; a `node:` builtin also by its bare name. */
const keyIn = (table: Table, specifier: string): string | null => {
  const variants = [specifier, specifier.startsWith('node:') ? specifier.slice(5) : `node:${specifier}`];
  const keys = variants.flatMap(variant => Object.keys(table).filter(key => variant === key || variant.startsWith(`${key}/`)));
  return keys.reduce<string | null>((best, key) => (best === null || key.length > best.length ? key : best), null);
};

/** The files of a side import the same few modules, so each is looked up once. */
const keysOf = (table: Table): ((specifier: string) => string | null) => {
  const known = new Map<string, string | null>();
  return (specifier) => {
    let key = known.get(specifier);
    if (key === undefined) known.set(specifier, key = keyIn(table, specifier));
    return key;
  };
};

interface Capability { readonly drivers: readonly string[]; readonly runtimeDriversOnly?: boolean }

/** The package that owns a driver (catalog/params/be/package-use.yaml), with the glue that registers it. */
const replacementOf = (ask: Judging['ask'], table: Table, key: string): { readonly message: string; readonly runtimeOnly: boolean } | null => {
  const uses = (ask.params as unknown as { packageUse: Readonly<Record<string, Capability>> }).packageUse;
  const found = Object.entries(uses).find(([, item]) => item.drivers.includes(key.replace(/^node:/u, '')));
  if (!found) return null;
  const [name, item] = found;
  const owner = table[name]?.[0];
  return { message: `use ${name}${owner ? ` through ${owner}` : ''}`, runtimeOnly: item.runtimeDriversOnly === true };
};

const judgeImports = ({ ask, report }: Judging, table: Table, keyOf: (specifier: string) => string | null, { rel, skeleton, package: inPackage }: TreeFile): void => {
  const root = ask.ownerOf(rel);
  const here = root === null ? null : root.split('/').slice(-2).join('/');
  const isWorld = inTestWorld(ask, rel);
  for (const use of skeleton.uses) {
    const key = use.form === 'import-type' ? null : keyOf(use.specifier);
    const owners = key !== null && Object.hasOwn(table, key) ? table[key] : undefined;
    if (!owners) continue;
    const isOwned = owners.some(owner => (owner.startsWith(SLOT_OWNER) ? ask.slotOf(rel) === owner.slice(SLOT_OWNER.length) : owner === here));
    if (isOwned || (isWorld && owners.length > 0 && !owners.includes('platform/logging'))) continue;
    const name = use.specifier;
    const replacement = replacementOf(ask, table, key as string);
    // a package of the workspace holds no capability glue: only a driver a package of ours wraps is refused there
    if (inPackage && (!replacement || !applicationSource(rel))) continue;
    if (replacement?.runtimeOnly && !applicationSource(rel)) continue;
    if (replacement && owners.length === 0) report('BE_INFRA_OWNER', rel, use.at, `\`${name}\` is not used in a back end; ${replacement.message}.`);
    else if (owners.length === 0) report('BE_INFRA_OWNER', rel, use.at, `\`${name}\` is not used in a back end: its job belongs to another owner's port (config through the typed \`<c>.config.ts\`, events through \`eventBus.publish(event, tx)\` of \`platform/event-bus\`, schedules and background jobs through a queue's BullMQ job scheduler of \`platform/queue\`, a model call through the LangChain client of \`integrations/ai\` and the ai-router gateway, an agent loop in the agent runtime). Remove it.`);
    else {
      const labels = owners.map(owner => (owner.startsWith(SLOT_OWNER) ? `the \`${owner.slice(SLOT_OWNER.length)}\` slot` : `\`${owner}\``)).join(', ');
      report('BE_INFRA_OWNER', rel, use.at, `\`${name}\` is owned by ${labels}. Use that capability's port (injected with its \`Inject*()\` decorator) instead of the raw library, or move this code into the owner.`);
    }
  }
};

export const BE_CORE_OWNER_RULES: readonly TreeRule[] = [{
  codes: ['BE_INFRA_OWNER'], sides: ['be'],
  judge(judging) {
    const table = (judging.ask.params as unknown as { infraOwners: Table }).infraOwners, keyOf = keysOf(table);
    for (const file of judgedFiles(judging.tree)) judgeImports(judging, table, keyOf, file);
  },
}];
