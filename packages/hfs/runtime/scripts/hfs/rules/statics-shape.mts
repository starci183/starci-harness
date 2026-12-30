// statics-shape.mts - `statics-file-kind`: the shape of statics/, the repo-owned media of an app (contexts/media/statics/home.yaml), over the tracked
// files under statics/ at the app root. The folder is mirrored into the project's own object store by storage-init (dev) or the app's static-assets job, so
// a file there is a public object: it is named for a URL, sized for a download and kinded for a browser.
//   HFS_STATICS_FILE_KIND         a file that is not media (png jpg jpeg webp avif gif svg mp4 webm), a prompt sidecar (<name>.prompt.yaml) or the
//                                 captions of a film beside it (<film>.<language>.vtt next to <film>.webm or <film>.mp4);
//   HFS_STATICS_KEY               a path segment that is not lowercase kebab-case (a directory, or a file name before its extension), an upper-case
//                                 extension, or a media file directly under statics/ (the first folder is the area);
//   HFS_STATICS_FILE_SIZE         a file above 2 MiB (warning) or 10 MiB (error);
import fs from 'node:fs';
import path from 'node:path';
import { found, readText } from './read.mjs';
import type { Finding, Repo } from './rule-types.mjs';

export const STATICS_MEDIA = Object.freeze(['png', 'jpg', 'jpeg', 'webp', 'avif', 'gif', 'svg', 'mp4', 'webm']);
/** The captions of a film, WebVTT. */
export const STATICS_CAPTIONS = 'vtt';
export const STATICS_WARN_BYTES = 2 * 1024 * 1024;
export const STATICS_MAX_BYTES = 10 * 1024 * 1024;
const KEBAB = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;
const PROMPT_SUFFIX = '.prompt.yaml';
const PREFIX = 'statics/';
/** `<film>.<language>.vtt`: the language is the locale as the app writes it (`vi`, `en`, `pt-BR`). */
const CAPTIONS = /^(?<film>.+)\.[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*\.vtt$/u;
const FILMS = ['webm', 'mp4'];

const MIB = 1024 * 1024;
const WHY = '(contexts/media/statics/home.yaml)';

function sizeOf(repoRoot: string, file: string): number | null {
  readText(repoRoot, file); // records the read for the result cache: the size is a function of the file's bytes
  try { const stat = fs.statSync(path.join(repoRoot, file)); return stat.isFile() ? stat.size : null; } catch { return null; }
}

/** The name of a file without what its kind adds to it. */
function stemOf(name: string): string {
  if (name.endsWith(PROMPT_SUFFIX)) return name.slice(0, -PROMPT_SUFFIX.length);
  return CAPTIONS.exec(name)?.groups?.['film'] ?? (name.includes('.') ? name.slice(0, name.lastIndexOf('.')) : name);
}

/** True for captions that carry their language and stand beside their film. */
function captionsOfFilm(file: string, files: ReadonlySet<string>): boolean {
  const film = CAPTIONS.exec(file)?.groups?.['film'];
  return film !== undefined && FILMS.some((kind) => files.has(`${film}.${kind}`));
}

function keyFindings(file: string): Finding[] {
  const rest = file.slice(PREFIX.length);
  const segments = rest.split('/');
  const name = segments.pop() as string;
  const bad: string[] = [];
  for (const segment of segments) if (!KEBAB.test(segment)) bad.push(`folder ${segment}`);
  const stem = stemOf(name);
  const extension = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1) : '';
  if (!KEBAB.test(stem)) bad.push(`name ${stem}`);
  if (extension !== extension.toLowerCase()) bad.push(`extension .${extension}`);
  const findings = bad.length === 0 ? [] : [found('HFS_STATICS_KEY', file, `${file}: ${bad.join(', ')} must be lowercase kebab-case (a-z, 0-9 and single hyphens), because the path under statics/ is the key and the URL ${WHY}`)];
  if (segments.length === 0) findings.push(found('HFS_STATICS_KEY', file, `${file} sits directly under statics/: put it in an area folder (statics/<area>/...), the first segment of its key ${WHY}`));
  return findings;
}

/** `statics-file-kind` over the tracked files of an app (app-relative, posix). */
export function staticsShapeFindings({ repoRoot, repo, isRoot, all = [] }: { repoRoot: string; repo: Repo; isRoot: boolean; all?: string[] }): Finding[] {
  if (repo?.kind !== 'app' || isRoot === false) return [];
  const files = all.map((file) => file.replaceAll('\\', '/')).filter((file) => file.startsWith(PREFIX) && !file.endsWith('/.gitkeep'));
  if (files.length === 0) return [];
  const tracked = new Set(files);
  const findings: Finding[] = [];
  for (const file of files) {
    const name = file.slice(file.lastIndexOf('/') + 1);
    const prompt = name.endsWith(PROMPT_SUFFIX);
    const extension = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1).toLowerCase() : '';
    const media = !prompt && STATICS_MEDIA.includes(extension);
    if (extension === STATICS_CAPTIONS) {
      if (!captionsOfFilm(file, tracked)) { findings.push(found('HFS_STATICS_FILE_KIND', file, `${file} is not the captions of a film: name it <film>.<language>.vtt, in the folder of <film>.webm or <film>.mp4, with the language as the app writes it (intro.vi.vtt beside intro.webm) ${WHY}`)); continue; }
    } else if (!prompt && !media) { findings.push(found('HFS_STATICS_FILE_KIND', file, `${file} is not media (${STATICS_MEDIA.join(' ')}), a <name>.prompt.yaml sidecar or the <film>.<language>.vtt of a film ${WHY}`)); continue; }
    findings.push(...keyFindings(file));
    const bytes = sizeOf(repoRoot, file);
    if (bytes !== null) {
      if (bytes > STATICS_MAX_BYTES) findings.push(found('HFS_STATICS_FILE_SIZE', file, `${file} is ${String(bytes)} bytes, above the ${String(STATICS_MAX_BYTES / MIB)} MiB limit of a static; compress or resize it ${WHY}`, { bytes }));
      else if (bytes > STATICS_WARN_BYTES) findings.push({ ...found('HFS_STATICS_FILE_SIZE', file, `${file} is ${String(bytes)} bytes, above ${String(STATICS_WARN_BYTES / MIB)} MiB: every client downloads it; compress or resize it ${WHY}`, { bytes }), level: 'warning' });
    }
  }
  return findings;
}
