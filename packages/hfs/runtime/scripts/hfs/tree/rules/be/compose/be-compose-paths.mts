// be-compose-paths.mts - two checks that judge paths alone: what a feature root holds (BE_FEATURE_SHAPE) and where a unit spec
// stands (BE_SPEC_PLACEMENT, BE_UNIT_SPEC_MISSING).
import fs from 'node:fs';
import path from 'node:path';
import { allowsFile, type AllowsResult } from '../../../../slot/allows.mjs';
import { liesBesideInstances, newFilesOf, treeOf } from '../../../../architecture/required-files.mjs';
import { byCodeUnit } from '../../../../../lib/list.mjs';
import type { Judging, TreeRule } from '../../../rule.mjs';
import { packageFilesOf } from '../../../package-files.mjs';
import { atOf } from '../../../skeleton.mjs';
import { isRecord, paramOf } from './be-compose-shared.mjs';

/** The layer of a feature each role belongs to. */
const LAYER_OF: Readonly<Record<string, string>> = {
  command: 'application/', query: 'application/', handler: 'application/', contracts: 'application/', controller: 'transport/http/', request: 'transport/http/', response: 'transport/http/',
  resolver: 'transport/graphql/', args: 'transport/graphql/', input: 'transport/graphql/', type: 'transport/graphql/', consumer: 'transport/message/', gateway: 'transport/websocket/',
};

/** The sentence that says where the role of a refused file goes, if its name has one. */
const goesTo = (file: string): string => {
  const role = /\.([a-z-]+)(?:\.spec)?\.ts$/u.exec(path.posix.basename(file))?.[1] ?? '';
  return Object.hasOwn(LAYER_OF, role) ? ` A ${role} belongs in ${LAYER_OF[role]}.` : '';
};

/** The message for one feature file the slot answer refuses, or null when it sits where a slot allows it. */
const featureFinding = (file: string, owner: { root: string; slot: string }, verdict: AllowsResult): string | null => {
  const feature = path.posix.basename(owner.root);
  if (verdict.slot === owner.slot) {
    // A directory entry (`transport/`, `application/`) is held by its own slots: below it, only those slots admit a file.
    if (verdict.allowed && !String(verdict.entry ?? '').endsWith('/')) return null;
    if (verdict.relative.includes('/')) {
      const folder = verdict.relative.split('/')[0] ?? '';
      return `${file} sits in ${owner.root}/${folder}/, which no slot owns; a feature root holds only ${verdict.allows.join(', ')}, and transport/ holds one folder per protocol a slot names. Move it to application/ or a transport/<protocol>/ folder, or delete it.`;
    }
    return verdict.allowed ? null : `${file} is not allowed at the root of feature ${feature}; the root holds only ${verdict.allows.join(', ')}. Move it under application/ or transport/<protocol>/.`;
  }
  if (verdict.allowed) return null;
  const forbidden = verdict.forbiddenBy ? ` ${verdict.forbiddenBy} is forbidden there;` : '';
  return `${file} is not allowed in ${verdict.slot} (${verdict.root});${forbidden} that folder holds only ${verdict.allows.join(', ')}. Rename it to an allowed role or move it to the folder its role belongs to.`;
};

const FEATURE_SHAPE: TreeRule = {
  codes: ['BE_FEATURE_SHAPE'], sides: ['be'],
  judge({ tree, report }) {
    const { hfs, root } = tree.config;
    for (const file of [...treeOf(root).files].sort(byCodeUnit)) {
      const owner = hfs.ownerOf(file);
      if (!owner || hfs.slot(owner.slot)?.tier !== 'feature' || liesBesideInstances(hfs, file, owner.slot, owner.root)) continue;
      const verdict = allowsFile(hfs, file);
      const message = verdict ? featureFinding(file, owner, verdict) : null;
      if (message !== null) report('BE_FEATURE_SHAPE', file, atOf(1, 1), `${message}${goesTo(file)}`);
    }
  },
};

/** Kinds of test file the convention bans. */
/** The slots whose `*.spec.ts` files are not unit specs: the other test kinds and world infrastructure. */
const OTHER_KINDS: ReadonlySet<string> = new Set(['be.tests.e2e', 'be.tests.integration', 'be.tests.contract', 'be.tests.world', 'be.tests.world.kit']);
/** The slots of the feature kinds whose door carries its own unit spec beside it. */
const DOOR_SPECS: ReadonlySet<string> = new Set(['be.feature.webhooks.http', 'be.feature.realtime.graphql', 'be.feature.realtime.websocket', 'be.feature.realtime.sse']);

interface SpecRole { readonly role: string; readonly spec: string; readonly slots?: readonly string[] | undefined; readonly optional?: boolean; readonly split?: boolean }

const isSpecRole = (value: unknown): value is SpecRole => isRecord(value) && typeof value['role'] === 'string' && typeof value['spec'] === 'string';

const listOf = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);

const rolesOf = (judging: Judging): { unit: readonly SpecRole[]; all: readonly SpecRole[] } => {
  const unit = listOf(paramOf(judging, 'unitRoles')).filter(isSpecRole);
  const optional: SpecRole[] = listOf(paramOf(judging, 'logicRoles')).filter(role => typeof role === 'string')
    .filter(role => !unit.some(item => item.role === role)).map(role => ({ role, spec: `${role}.spec`, optional: true }));
  return { unit, all: [...unit, ...optional] };
};

/** The main spec `<name>.<role>.spec.ts` a size split `<name>.<role>.<facet>.spec.ts` stands beside. */
const mainSpecOf = (name: string): string | null => {
  const match = /^(.+\.[a-z][a-z0-9-]*)\.[a-z][a-z0-9-]*\.spec\.([cm]?ts)$/u.exec(name);
  return match ? `${match[1] ?? ''}.spec.${match[2] ?? ''}` : null;
};

/** An optional logic role admits a coverage-required slot only, a role with no slots any slot. */
const inRoleSlot = ({ tree, ask }: Judging, role: SpecRole, rel: string): boolean => {
  const slot = ask.slotOf(rel);
  if (role.optional === true) return slot !== null && tree.config.hfs.slot(slot)?.coverage === 'required';
  return role.slots === undefined || role.slots.includes(slot ?? '');
};

/** The optional role of a spec beside a logic file its slot declares (`logic`). */
const declaredRole = ({ tree, ask }: Judging, rel: string): SpecRole | null => {
  const found = ask.classify(rel);
  const logic = found.slot ? tree.config.hfs.slot(found.slot)?.logic : undefined;
  const below = found.root !== undefined && rel.startsWith(`${found.root}/`) ? rel.slice(found.root.length + 1) : path.posix.basename(rel);
  const subject = below.replace(/\.spec\.ts$/u, '.ts');
  if (logic?.includes(subject) !== true) return null;
  const role = subject.slice(0, -'.ts'.length).split('.').pop() ?? '';
  return { role, spec: `${role}.spec`, optional: true };
};

const roleOfSpec = (judging: Judging, rel: string): SpecRole | null => {
  const name = path.posix.basename(rel);
  const { all } = rolesOf(judging);
  const direct = all.find(role => name.endsWith(`.${role.spec}.ts`) && inRoleSlot(judging, role, rel)) ?? declaredRole(judging, rel);
  if (direct) return direct;
  const main = mainSpecOf(name);
  // The split stands where its main spec stands, so the main spec's path answers the slot question.
  const split = main === null ? undefined : all.find(role => main.endsWith(`.${role.spec}.ts`) && inRoleSlot(judging, role, `${rel.slice(0, -name.length)}${main}`));
  return split === undefined ? null : { ...split, split: true };
};

const roleOfSubject = (judging: Judging, rel: string): SpecRole | null => {
  const name = path.posix.basename(rel);
  const slot = judging.ask.slotOf(rel);
  if (!slot || slot.startsWith('be.tests.')) return null;
  return rolesOf(judging).unit.find(role => name.endsWith(`.${role.role}.ts`) && !name.endsWith(`.${role.spec}.ts`) && inRoleSlot(judging, role, rel)) ?? null;
};

/** `payment.webhook.spec.ts` tests the door `payment.webhook.ts`. */
const doorOf = ({ ask }: Judging, rel: string): string | null => {
  if (!DOOR_SPECS.has(ask.slotOf(rel) ?? '')) return null;
  const match = /^(.+.(?:webhook|gateway|subscription|controller)).spec.ts$/u.exec(path.posix.basename(rel));
  return match ? `${match[1] ?? ''}.ts` : null;
};

const isFile = (file: string): boolean => fs.statSync(file, { throwIfNoEntry: false })?.isFile() === true;

interface SpecFinding { readonly code: 'BE_SPEC_PLACEMENT' | 'BE_UNIT_SPEC_MISSING'; readonly message: string }
const misplaced = (message: string): SpecFinding => ({ code: 'BE_SPEC_PLACEMENT', message });

const specFinding = (judging: Judging, rel: string): SpecFinding | null => {
  const { tree, ask } = judging;
  const name = path.posix.basename(rel);
  // A root workspace package keeps a spec beside any source file (slot app.packages): the service-role pairing is the module folders'.
  if (rel.startsWith('../') || ask.tierOf(rel) === 'package') return null;
  const beside = (file: string): boolean => isFile(path.join(tree.config.root, ...path.posix.dirname(rel).split('/'), file));
  const orphan = `\`${name}\` has nothing beside it to test. A unit spec is \`<name>.<role>.spec.ts\` next to the \`<name>.<role>.ts\` it tests (a service, or a cli command of \`src/features/cli\`; the roles are \`ruleParams.be.unitRoles\`); move it beside its subject, or rename it after the subject it tests.`;
  const found = tree.config.hfs.classifyPath(rel);
  if (/\.spec\.[cm]?ts$/u.test(name) && !OTHER_KINDS.has(found.slot ?? '') && !OTHER_KINDS.has(found.nearest?.slot ?? '')) {
    const door = doorOf(judging, rel);
    if (door !== null) return beside(door) ? null : misplaced(orphan);
    const role = roleOfSpec(judging, rel);
    if (!role) return misplaced(`\`${name}\` is a unit spec of something that carries no unit-tested logic here. A unit spec sits beside a \`<name>.<role>.ts\` of a spec-required role (a service, a cli command of \`src/features/cli\`) or of a logic role (\`ruleParams.be.logicRoles\`: policy, client, guard, mapper, ...) inside the logic of \`src/modules/**\`, or a logic file its slot declares (\`logic\`), where every file owes its coverage bar per file; a feature file (handler, resolver, controller, consumer, processor, step, ...) is thin and is proven by the integration and e2e flows, and an entity, module or composition is declaration. Delete this spec and move any business rule it checks into a service, policy or mapper of \`src/modules/**\`.`);
    // A size split `<name>.<role>.<facet>.spec.ts` stands beside its main spec and the subject they test.
    const main = role.split === true ? mainSpecOf(name) : name;
    const subject = main === null ? null : `${main.slice(0, -`.${role.spec}.ts`.length)}.${role.role}.ts`;
    return subject !== null && main !== null && beside(subject) && (role.split !== true || beside(main)) ? null : misplaced(orphan);
  }
  const role = roleOfSubject(judging, rel);
  if (!role) return null;
  const spec = `${name.slice(0, -`.${role.role}.ts`.length)}.${role.spec}.ts`;
  return beside(spec) ? null : { code: 'BE_UNIT_SPEC_MISSING', message: `This unit-tested subject has no spec. Add \`${spec}\` beside it: it builds the subject with \`Test.createTestingModule\`, provides only its constructor dependencies as typed doubles and asserts results or state.` };
};

const UNIT_TEST_COLOCATED: TreeRule = {
  codes: ['BE_SPEC_PLACEMENT', 'BE_UNIT_SPEC_MISSING'], sides: ['be'],
  judge(judging) {
    const { root } = judging.tree.config;
    const files = [...new Set([...treeOf(root).files, ...newFilesOf(root), ...packageFilesOf(judging.tree.config).map(file => file.rel)])].sort(byCodeUnit);
    for (const rel of files) {
      // A file the index still holds but the disk lost has nothing to judge.
      if (!/\.[cm]?[jt]sx?$/u.test(rel) || /\.d\.[cm]?ts$/u.test(rel) || !isFile(path.join(root, ...rel.split('/')))) continue;
      // a file under a banned name is spec-placement's line
      if (/(?:\.test|\.int-spec|\.harness-spec)\.[cm]?[jt]sx?$/u.test(rel)) continue;
      const found = specFinding(judging, rel);
      if (found !== null) judging.report(found.code, rel, atOf(1, 1), found.message);
    }
  },
};

export const COMPOSE_PATH_RULES: readonly TreeRule[] = [FEATURE_SHAPE, UNIT_TEST_COLOCATED];
