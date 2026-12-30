// legacy-work.mts - the retired Work folder of an app, and the only source file of @starci/hfs that spells its name. An app keeps its concepts,
// Master Plan, brand records and writing rules under .starcistacks/ (contexts/project/work/tree.yaml); a repository that still has the old folder is refused
// once, saying which file goes where. Nothing reads the old folder: the check below names it, and the app is edited by hand (contexts/update/rule/converter.yaml).
// This file imports nothing of the kernel, so the published bundle and the architecture machine both carry it.

/** The retired folder at the app root. */
export const LEGACY_WORK_DIR = '.starciwork';
/** The refusal code of a repository that still has it (`starciwork-forbidden`). */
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

/** What the one finding says: what is edited by hand, and the section that lists it file by file. */
export const legacyWorkMessage = (at: string = LEGACY_WORK_DIR): string =>
  `${at}/ is retired: move its concepts/, brand/ and master-plan.yaml to .starcistacks/ under the same names and its prompts/ to .starcistacks/writing/, `
  + 'delete its workspace.yaml (hfs.json names the project and its sides) and its .gitignore, correct every path that names the old folder, then delete the folder; '
  + 'file by file: contexts/project/work/old-folder.yaml';
