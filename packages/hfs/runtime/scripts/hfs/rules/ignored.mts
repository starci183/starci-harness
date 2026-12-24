// ignored.mts - the words of a finding whose file is on disk but that git ignores. A tree check reads tracked files only, so such a
// file reads as missing and an agent told to write it would overwrite the one that is there (a moved file the root .gitignore does not
// admit yet). Asked only after a file was found missing, so a green check runs no git for it.
import fs from 'node:fs';
import path from 'node:path';
import { checkIgnore } from '../../api/git/check-ignore.mjs';
import { readText } from './read.mjs';

/** How many files of a missing folder are asked about. */
const FOLDER_FILES = 200;

function filesAt(repoRoot: string, rel: string): string[] {
  let stat: fs.Stats;
  try { stat = fs.statSync(path.join(repoRoot, rel)); } catch { return []; }
  if (!stat.isDirectory()) return [rel];
  return fs.readdirSync(path.join(repoRoot, rel), { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(repoRoot, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
    .sort()
    .slice(0, FOLDER_FILES);
}

/**
 * The message for `rel` (a file or a folder, app-relative) when it is on disk and git ignores it, naming the rule line that does;
 * null when it is absent, not ignored, or `repoRoot` is no Git work tree.
 */
export function ignoredMessage(repoRoot: string, rel: string): string | null {
  // the answer depends on both: the result cache records the reads and asks again when either changes
  readText(repoRoot, rel);
  readText(repoRoot, '.gitignore');
  const files = filesAt(repoRoot, rel);
  if (files.length === 0) return null;
  const answer = checkIgnore(['-v', '-z', '--stdin'], { dir: repoRoot, input: `${files.join('\0')}\0` });
  if (answer.status !== 0) return null;
  const fields = String(answer.stdout).split('\0');
  for (let at = 0; at + 3 < fields.length; at += 4) {
    const [source, line, pattern, file] = fields.slice(at, at + 4) as [string, string, string, string];
    // with -v git also reports the `!` line that admits a path again
    if (pattern.startsWith('!')) continue;
    return `\`${file}\` exists and \`.gitignore\` ignores it (\`${source}:${line}: ${pattern}\`): apply the managed block, then add the file.`;
  }
  return null;
}
