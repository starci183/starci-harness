// unit-folders.mts - the unit folders present on disk below an app's .starcistacks: `.starcistacks/<env>/<stack>/` with <env> one of dev, staging,
// prod and <stack> a stack name (scripts/lib/stack-units.mts). Every other top folder (cache, brand, canvas, security, images, seeds, hosts) is
// no unit and is never listed; a path outside the two levels is refused by the shape rule and never read here. Imports nothing of the kernel.
import fs from 'node:fs';
import path from 'node:path';
import { ENVIRONMENT_LEVELS, STACK_NAME } from './stack-units.mjs';

/** Lists the folder names of a directory; an fs seam a caller may replace. */
export type ListFolders = (directory: string) => string[];

const folders: ListFolders = (directory) => fs.readdirSync(directory, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name);

/**
 * The unit ids `<env>/<stack>` whose folder exists below `stacksRoot` (the absolute `.starcistacks` directory), in promotion order of the
 * environments and sorted by stack within one. A missing environment folder holds no unit.
 */
export const unitFolders = (stacksRoot: string, list: ListFolders = folders): string[] => ENVIRONMENT_LEVELS.flatMap((level) => {
  let names: string[] = [];
  try { names = list(path.join(stacksRoot, level)); } catch { return []; }
  return names.filter((name) => STACK_NAME.test(name)).sort().map((name) => `${level}/${name}`);
});
