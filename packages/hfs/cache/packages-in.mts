// packages-in.mts - which packages lie in a `node_modules` folder (contexts/lane/cache/install-layout.yaml). npm leaves the folder empty when it hoisted the last package out
// of it, and tools keep their own state there (`.cache`, `.bin`). Such a folder answers no import, so it says the same as one that is not there: a record must
// not hold which of the two a worktree has.
import fs from 'node:fs';
import path from 'node:path';

const entriesOf = (folder: string): fs.Dirent[] => { try { return fs.readdirSync(folder, { withFileTypes: true }); } catch { return []; } };

/** Whether `folder/name` is a package of that name: a generator installs one below a dotted folder (`.prisma/client`), where every other tool keeps its state. */
const namesItself = (folder: string, name: string): boolean => {
  try { return (JSON.parse(fs.readFileSync(path.join(folder, ...name.split('/'), 'package.json'), 'utf8')) as { name?: unknown }).name === name; } catch { return false; }
};

/** The names of what an import can find in the `node_modules` folder `folder`. */
export function packagesIn(folder: string): string[] {
  return entriesOf(folder).flatMap(({ name }) => {
    if (!/^[.@]/u.test(name)) return [name];
    const inside = entriesOf(path.join(folder, name)).map((entry) => `${name}/${entry.name}`);
    return name.startsWith('@') ? inside : inside.filter((one) => namesItself(folder, one));
  });
}

/** Whether the path of a folder ends in `node_modules` and nothing in it can answer an import. */
export const isEmptyInstall = (folder: string): boolean => path.basename(folder) === 'node_modules' && packagesIn(folder).length === 0;
