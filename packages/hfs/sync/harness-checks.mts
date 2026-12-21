// harness-checks.mts - notices for project check scripts kept outside the program folders (R103, PROJECT-LINT-3).
import fs from 'node:fs';
import path from 'node:path';
import { PROJECT_CHECKS_DIR } from '../runtime/scripts/lib/project-ext.mjs';
import { declaredCheckFiles, namesACheck } from '../runtime/scripts/hfs/rules/repo-local-checks.mjs';

const PACKAGE_FILE = 'package.json';
const TOOL_FOLDERS = ['scripts', 'tools'];
const RUNNABLE = /\.(?:[cm]?[jt]s|sh|ps1)$/u;

/** The runnable files of `folder` and of each folder directly below it, app-relative with forward slashes. */
function toolFiles(root: string, folder: string): string[] {
  const listed: string[] = [];
  const entries = (relative: string): fs.Dirent[] => { try { return fs.readdirSync(path.join(root, relative), { withFileTypes: true }); } catch { return []; } };
  for (const entry of entries(folder)) {
    if (entry.isFile()) listed.push(`${folder}/${entry.name}`);
    else if (entry.isDirectory() && entry.name !== 'node_modules') for (const inner of entries(`${folder}/${entry.name}`)) if (inner.isFile()) listed.push(`${folder}/${entry.name}/${inner.name}`);
  }
  return listed.filter((file) => RUNNABLE.test(file));
}

/** The kebab-case id a loose check file suggests: its name without the extension and the word check, else the whole name. */
const suggestedId = (file: string): string => {
  const stem = path.posix.basename(file).replace(/\.[^.]+$/u, '');
  const words = stem.toLowerCase().split(/[^a-z0-9]+/u).filter((word) => word !== '' && !['check', 'checks', 'checker'].includes(word));
  return (words.length > 0 ? words : stem.toLowerCase().split(/[^a-z0-9]+/u).filter(Boolean)).join('-');
};

/**
 * One notice per check an app keeps outside the home PROJECT-LINT-3 gives it (R103): a check-named runnable file of scripts/ or tools/ (one folder
 * below included). Each notice names the move, the ext/manifest.json `checks` entry to add and the package.json scripts to repoint. Sync never
 * moves the file: a check may resolve paths from its own folder (a root of `..`, its own path in an allow list), so a moved copy can pass while it
 * reads the wrong tree, and the `why` of the declaration is the project's.
 */
export function looseCheckNotices(root: string): string[] {
  const declared = declaredCheckFiles(root);
  let scripts: Record<string, unknown> = {};
  try { scripts = (JSON.parse(fs.readFileSync(path.join(root, PACKAGE_FILE), 'utf8')) as { scripts?: Record<string, unknown> }).scripts ?? {}; } catch { /* no root manifest: no script to repoint */ }
  const loose = TOOL_FOLDERS.flatMap((folder) => toolFiles(root, folder))
    .filter((file) => !declared.has(file) && namesACheck(path.posix.basename(file)));
  return loose.map((file) => {
    const id = suggestedId(file);
    const target = `${PROJECT_CHECKS_DIR}${id}.mts`;
    const runners = Object.entries(scripts).filter(([, command]) => typeof command === 'string' && command.includes(file)).map(([name]) => name);
    const repoint = runners.length === 0 ? '' : `, and point the package.json script(s) ${runners.join(', ')} at ${target}`;
    return `notice: ${file} is a project check outside its home (R103, PROJECT-LINT-3); sync does not move it, since a check may resolve paths from its own folder and its why is the project's: move it to ${target} (an .mts file), fix the paths it resolves from its folder, add {"id": "${id}", "run": "${target}", "why": "<what it guards>"} to ext/manifest.json checks${repoint}; starci app check then runs it as its own checks step (R402)`;
  });
}
