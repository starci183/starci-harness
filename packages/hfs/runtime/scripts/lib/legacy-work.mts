// legacy-work.mts - the retired Work folder of an app, and the only source file of @starci/hfs that spells its name. An app keeps its concepts,
// Master Plan, brand records and writing rules under .starcistacks/ (contexts/project/work.md); a repository that still has the old folder is refused
// once, with the command that moves it. Nothing reads the old folder: the check below names it, and `starci app stacks migrate` (stack/work-migrate.mts)
// moves it. This file imports nothing of the kernel, so the published bundle and the architecture machine both carry it.
import { MIGRATE_VERB } from './stack-units.mjs';

/** The retired folder at the app root. */
export const LEGACY_WORK_DIR = '.starciwork';
/** The refusal code of a repository that still has it (R212). */
export const LEGACY_WORK_CODE = 'HFS_STARCIWORK_FORBIDDEN';

/** The retired folder a repository-relative posix path is or lies in: at the root, or inside a side; null for any other path (the check cache mirrors the names of the
 * files it judged, so a folder of that name below .starcistacks/cache/ is a record its next flush prunes, never Work). */
export function legacyWorkFolderOf(file: string): string | null {
  const [first, second] = file.split('/');
  if (first === LEGACY_WORK_DIR) return LEGACY_WORK_DIR;
  return (first === 'be' || first === 'fe') && second === LEGACY_WORK_DIR ? `${first}/${LEGACY_WORK_DIR}` : null;
}
/** True when a path is the retired folder or lies in it. */
export const isLegacyWorkPath = (file: string): boolean => legacyWorkFolderOf(file) !== null;

/** What the one finding says: the folder, where its content lives now and the three commands, in order, that bring the app there. */
export const legacyWorkMessage = (at: string = LEGACY_WORK_DIR): string =>
  `${at}/ is retired: its concepts/, master-plan.yaml and brand/ live in .starcistacks/ under the same names and its prompts/ is .starcistacks/writing/; `
  + `run, in this order, \`${MIGRATE_VERB} --execute\` (without --execute it lists every move), \`starci app sync --execute\`, \`npm run format\``;
