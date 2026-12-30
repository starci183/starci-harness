// tech-debt.mts - `tech-debt`: the known debts of an app, `.starcistacks/tech-debt/<id>.yaml`, one file a debt (contexts/project/work/tech-debt.yaml).
// Every app has the folder, with `.gitkeep` alone while it has no debt (a missing one is HFS_SLOT_REQUIRED_MISSING of the slot, check.mts).
// One code, HFS_TECH_DEBT, for what the folder holds:
//   - its form is the schema modules/schemas/tech-debt.schema.yaml (no unknown field), its name a kebab-case id, and nothing else lies there;
//   - every path of `paths` is a tracked file or folder, so the list does not go stale;
//   - the version of the root package.json has not reached `review`: check-env.mts warns locally on a due code cleanup and blocks every due debt for production;
//   - `moved` ends at `review`, and each entry says why.
import fs from 'node:fs';
import { parseYaml } from '../../../engine/yaml.mjs';
import { byCodeUnit } from '../../lib/list.mjs';
import { validateAgainstSchema } from '../../lib/json-schema.mjs';
import { found, readText } from './read.mjs';
import type { Finding, Parsed } from './rule-types.mjs';

export const HFS_TECH_DEBT = 'HFS_TECH_DEBT';
export const TECH_DEBT_DIR = '.starcistacks/tech-debt/';
const KEEP = `${TECH_DEBT_DIR}.gitkeep`;
const RULE = '(contexts/project/work/tech-debt.yaml)';
const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*\.yaml$/u;

const schema = (): Parsed => parseYaml(fs.readFileSync(new URL('../../../modules/schemas/tech-debt.schema.yaml', import.meta.url), 'utf8'));

/** The three numbers of a version or a `v` tag; a pre-release of a version counts as that version, since it releases it. */
const numbers = (value: unknown): number[] | null => (typeof value === 'string' ? /^v?(\d+)\.(\d+)\.(\d+)/u.exec(value)?.slice(1).map(Number) ?? null : null);
const reached = (version: number[], review: number[]): boolean => {
  const at = version.findIndex((part, index) => part !== review[index]);
  return at === -1 || (version[at] as number) > (review[at] as number);
};

/** What the schema cannot say about one debt of the right form. */
function debtFindings(file: string, debt: Parsed, tracked: readonly string[], version: unknown): Finding[] {
  const findings: Finding[] = [];
  const refuse = (message: string, more?: Parsed): void => { findings.push(found(HFS_TECH_DEBT, file, `${file} ${message} ${RULE}`, more)); };
  const gone = (debt.paths as string[]).filter((entry) => {
    const target = entry.replace(/\/+$/u, '');
    return !tracked.some((name) => name === target || name.startsWith(`${target}/`));
  });
  if (gone.length > 0) refuse(`names ${gone.join(', ')}, which no tracked file is or lies under: write where the debt stands now, or delete the file when the debt went with the code`);
  const running = numbers(version), review = numbers(debt.review);
  if (running && review && reached(running, review)) refuse(`has reached review ${String(debt.review)} (the version is ${String(version)}): mend it and delete the file, or move \`review\` to a later release and add \`{ from, to, why }\` to \`moved\``, { due: true, debtKind: debt.kind });
  const moved = debt.moved as { to: string; why?: string }[];
  const last = moved.at(-1);
  if (last !== undefined && last.to !== debt.review) refuse(`has \`review: ${String(debt.review)}\` and the last \`to\` is ${last.to}: every move of \`review\` is one entry of \`moved\`, the last one ending at it`);
  if (moved.some((move) => !move.why?.trim())) refuse('has a move in `moved` that says no why: write why the release moved');
  return findings;
}

/** The findings of one file of the folder. */
function fileFindings(repoRoot: string, file: string, shape: Parsed, tracked: readonly string[], version: unknown): Finding[] {
  const refuse = (message: string): Finding[] => [found(HFS_TECH_DEBT, file, `${file} ${message} ${RULE}`)];
  if (file === KEEP) return tracked.some((name) => name.startsWith(TECH_DEBT_DIR) && name.endsWith('.yaml')) ? refuse('keeps an empty folder, and this one holds a debt: delete it') : [];
  if (!NAME.test(file.slice(TECH_DEBT_DIR.length))) return refuse(`is not a debt: ${TECH_DEBT_DIR} holds only <id>.yaml files, the id in kebab-case; rename it, move it or delete it`);
  let debt: Parsed;
  try { debt = parseYaml(readText(repoRoot, file) ?? ''); } catch { return refuse('is not YAML'); }
  const problems = validateAgainstSchema(debt, shape);
  if (problems.length > 0) return refuse(`is not of the form starci/tech-debt: ${problems.slice(0, 8).join('; ')}`);
  return debtFindings(file, debt, tracked, version);
}

/** Findings of `tech-debt` at the app root. */
export function techDebtFindings({ repoRoot, repo, isRoot, files, all = files }: { repoRoot: string; repo: Parsed; isRoot: boolean; files: readonly string[]; all?: readonly string[] }): Finding[] {
  if (repo?.kind !== 'app' || isRoot === false) return [];
  const debts = files.filter((file) => file.startsWith(TECH_DEBT_DIR)).sort(byCodeUnit);
  if (debts.length === 0) return [];
  let version: unknown;
  try { version = JSON.parse(readText(repoRoot, 'package.json') ?? '{}').version; } catch { version = undefined; }
  const shape = schema();
  return debts.flatMap((file) => fileFindings(repoRoot, file, shape, all, version));
}
