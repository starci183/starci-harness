import fs from 'node:fs';
import path from 'node:path';
import type { ArchitectureConfig } from './config.mjs';
import type { ArchitectureViolation, CheckInput } from './hfs-graph.mjs';
import { judgedPackagePaths, judgedPaths } from './mold-sources.mjs';
import type { TypeContext } from './type-context.mjs';

/**
 * `be-test-topology` `unit-test-colocated` (BE_TEST_TOPOLOGY). Every unit-tested subject (`ruleParams.be.unitRoles`) has its
 * `<name>.<role>.spec.ts` beside it, every unit spec sits beside the logic it tests, and the only spec kinds are `spec`,
 * `e2e-spec`, `integration-spec` and `contract-spec`. The check reads paths only, over the files of the side tree.
 */
export const UNIT_TEST_COLOCATED_RULE_IDS = ['BE_TEST_TOPOLOGY'];

const RULE = 'BE_TEST_TOPOLOGY';
/** Kinds of test file the convention bans. */
const BANNED_TEST_FILE = /(?:\.test|\.int-spec|\.harness-spec)\.[cm]?[jt]sx?$/;
/** The slots whose `*.spec.ts` files are not unit specs: the other test kinds and world infrastructure. */
const OTHER_KIND_SLOTS = new Set(['be.tests.e2e', 'be.tests.integration', 'be.tests.contract', 'be.tests.world', 'be.tests.world.kit']);
/** The slots of the feature kinds whose door carries its own unit spec beside it. */
const DOOR_SPEC_SLOTS = new Set(['be.feature.webhooks.http', 'be.feature.realtime.graphql', 'be.feature.realtime.websocket', 'be.feature.realtime.sse']);

interface SpecRole { role: string; spec: string; slots?: readonly string[] | undefined; optional?: boolean; split?: boolean }

interface Classified { slot?: string | null; root?: string | null; path?: string; nearest?: { slot?: string | null } | null }

const classify = (config: ArchitectureConfig, rel: string): Classified => config.hfs.classifyPath(rel) as unknown as Classified;
const slotOf = (config: ArchitectureConfig, rel: string): string | null => classify(config, rel).slot ?? null;

const paramsOf = (config: ArchitectureConfig) => {
  const params = config.hfs.ruleParams() as { unitRoles?: readonly SpecRole[]; logicRoles?: readonly string[] };
  const unit = params.unitRoles ?? [];
  const optional: SpecRole[] = (params.logicRoles ?? []).filter((role) => !unit.some((item) => item.role === role)).map((role) => ({ role, spec: `${role}.spec`, optional: true }));
  return { unit, optional };
};

/** The main spec `<name>.<role>.spec.ts` a size split `<name>.<role>.<facet>.spec.ts` stands beside. */
const mainSpecOfSplit = (name: string): string | null => {
  const match = /^(.+\.[a-z][a-z0-9-]*)\.[a-z][a-z0-9-]*\.spec\.([cm]?ts)$/.exec(name);
  return match ? `${match[1]}.spec.${match[2]}` : null;
};

function isUnitSpec(config: ArchitectureConfig, rel: string): boolean {
  if (!/\.spec\.[cm]?ts$/.test(path.posix.basename(rel))) return false;
  const found = classify(config, rel);
  return !OTHER_KIND_SLOTS.has(found.slot ?? '') && !OTHER_KIND_SLOTS.has(found.nearest?.slot ?? '');
}

/** Whether a role admits a file by its slot: an optional logic role only a coverage-required slot, a role with no slots any slot. */
function inRoleSlot(config: ArchitectureConfig, role: SpecRole, rel: string): boolean {
  const slot = slotOf(config, rel);
  if (role.optional === true) return slot !== null && config.hfs.slot(slot)?.coverage === 'required';
  return role.slots === undefined || role.slots.includes(slot ?? '');
}

/** The optional role of a spec beside a logic file its slot declares (`logic`). */
function declaredLogicRole(config: ArchitectureConfig, rel: string): SpecRole | null {
  const found = classify(config, rel);
  const logic = found.slot ? config.hfs.slot(found.slot)?.logic : undefined;
  const below = found.root !== undefined && found.root !== null && found.path?.startsWith(`${found.root}/`) ? found.path.slice(found.root.length + 1) : path.posix.basename(rel);
  const subject = below.replace(/\.spec\.ts$/, '.ts');
  if (logic?.includes(subject) !== true) return null;
  const role = subject.slice(0, -'.ts'.length).split('.').pop() ?? '';
  return { role, spec: `${role}.spec`, optional: true };
}

function unitRoleOfSpec(config: ArchitectureConfig, rel: string): SpecRole | null {
  const name = path.posix.basename(rel);
  const { unit, optional } = paramsOf(config);
  const roles = [...unit, ...optional];
  const direct = roles.find((role) => name.endsWith(`.${role.spec}.ts`) && inRoleSlot(config, role, rel)) ?? declaredLogicRole(config, rel);
  if (direct) return direct;
  const main = mainSpecOfSplit(name);
  // The split stands where its main spec stands, so the main spec's path answers the slot question.
  const mainPath = main === null ? '' : `${rel.slice(0, -name.length)}${main}`;
  const split = main === null ? undefined : roles.find((role) => main.endsWith(`.${role.spec}.ts`) && inRoleSlot(config, role, mainPath));
  return split === undefined ? null : { ...split, split: true };
}

function unitRoleOfSubject(config: ArchitectureConfig, rel: string): SpecRole | null {
  const name = path.posix.basename(rel);
  const slot = slotOf(config, rel);
  if (!slot || slot.startsWith('be.tests.')) return null;
  return paramsOf(config).unit.find((role) => name.endsWith(`.${role.role}.ts`) && !name.endsWith(`.${role.spec}.ts`) && inRoleSlot(config, role, rel)) ?? null;
}

/** The door a `<name>.<role>.spec.ts` of a feature kind tests, or null: `payment.webhook.spec.ts` gives `payment.webhook.ts`. */
function doorOfSpec(config: ArchitectureConfig, rel: string): string | null {
  if (!DOOR_SPEC_SLOTS.has(slotOf(config, rel) ?? '')) return null;
  const match = /^(.+.(?:webhook|gateway|subscription|controller)).spec.ts$/.exec(path.posix.basename(rel));
  return match ? `${match[1]}.ts` : null;
}

const isFile = (file: string): boolean => {
  try { return fs.statSync(file).isFile(); } catch { return false; }
};

function judge(config: ArchitectureConfig, rel: string): string | null {
  const name = path.posix.basename(rel);
  if (BANNED_TEST_FILE.test(name)) return `\`${name}\` is a banned kind of test file. A test is a \`<name>.service.spec.ts\` unit beside its service, or a \`*.e2e-spec.ts\`, \`*.integration-spec.ts\` or \`*.contract-spec.ts\` under its \`src/tests/\` folder; there is no \`.test.ts\`, \`.int-spec.ts\` or \`.harness-spec.ts\`.`;
  // A root workspace package keeps a spec beside any source file (slot app.packages): the service-role pairing is the module folders'.
  if (rel.startsWith('../') || config.hfs.tierOf(rel) === 'package') return null;
  const beside = (file: string): boolean => isFile(path.join(config.root, ...path.posix.dirname(rel).split('/'), file));
  const orphan = `\`${name}\` has nothing beside it to test. A unit spec is \`<name>.<role>.spec.ts\` next to the \`<name>.<role>.ts\` it tests (a service, or a cli command of \`src/features/cli\`; the roles are \`ruleParams.be.unitRoles\`); move it beside its subject, or rename it after the subject it tests.`;
  if (isUnitSpec(config, rel)) {
    const door = doorOfSpec(config, rel);
    if (door !== null) return beside(door) ? null : orphan;
    const role = unitRoleOfSpec(config, rel);
    if (!role) return `\`${name}\` is a unit spec of something that carries no unit-tested logic here. A unit spec sits beside a \`<name>.<role>.ts\` of a spec-required role (a service, a cli command of \`src/features/cli\`) or of a logic role (\`ruleParams.be.logicRoles\`: policy, client, guard, mapper, ...) inside the logic of \`src/modules/**\`, or a logic file its slot declares (\`logic\`), where every file owes its coverage bar per file; a feature file (handler, resolver, controller, consumer, processor, step, ...) is thin (BE_FEATURE_THIN) and is proven by the integration and e2e flows, and an entity, module or composition is declaration. Delete this spec and move any business rule it checks into a service, policy or mapper of \`src/modules/**\`.`;
    // A size split `<name>.<role>.<facet>.spec.ts` stands beside its main spec and the subject they test.
    const main = role.split === true ? mainSpecOfSplit(name) : name;
    const subject = main === null ? null : `${main.slice(0, -`.${role.spec}.ts`.length)}.${role.role}.ts`;
    return subject !== null && main !== null && beside(subject) && (role.split !== true || beside(main)) ? null : orphan;
  }
  const role = unitRoleOfSubject(config, rel);
  if (!role) return null;
  const spec = `${name.slice(0, -`.${role.role}.ts`.length)}.${role.spec}.ts`;
  return beside(spec) ? null : `This unit-tested subject has no spec. Add \`${spec}\` beside it: it builds the subject with \`Test.createTestingModule\`, provides only its constructor dependencies as typed doubles and asserts results or state.`;
}

export function checkUnitTestColocated({ config, context }: CheckInput): { violations: ArchitectureViolation[]; coverage: { status: string; files: number } } {
  const violations: ArchitectureViolation[] = [];
  const files = [...judgedPaths(config, context as TypeContext), ...judgedPackagePaths(config, context as TypeContext)].filter((rel) => /\.[cm]?[jt]sx?$/.test(rel) && !/\.d\.[cm]?ts$/.test(rel));
  for (const rel of files) {
    // A file the index still holds but the disk lost has nothing to judge.
    const message = isFile(path.join(config.root, ...rel.split('/'))) ? judge(config, rel) : null;
    if (message !== null) violations.push({ ruleId: RULE, path: rel, line: 1, column: 1, message });
  }
  return { violations, coverage: { status: 'checked', files: files.length } };
}
