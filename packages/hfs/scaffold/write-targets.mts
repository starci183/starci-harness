// The one writer of managed files, for the generators alone: `starci app scaffold` and `starci app add` write the files a new app, app or command
// adds, and `app desktop init` the desktop files that do not exist. Nothing else writes a managed file: the check names the difference.
import fs from 'node:fs';
import path from 'node:path';
import { bootstrapSection } from '../runtime/scripts/hfs/rules/database/database-constants.mjs';
import { ManagedError, checkTargets, lf, managedPart, trailingNewline, type RenderedTarget } from '../managed/index.mjs';

function insertAfterTitle(existing: string, content: string): string {
  const title = /^# [^\n]*(?:\n|$)/m.exec(existing);
  if (!title) return `${content}\n${existing}`;
  const end = title.index + title[0].length;
  const heading = trailingNewline(existing.slice(0, end));
  return `${heading}\n${content}${existing.slice(end)}`;
}

/** Apply exactly one target to its whole file while preserving content outside the managed block or scripts. */
export function writtenContent(target: RenderedTarget, existing: string | undefined): string {
  if (target.mode === 'scripts') {
    let pkg: Record<string, unknown> = {};
    if (existing) {
      try { pkg = JSON.parse(existing); } catch { throw new ManagedError('HFS_MANAGED_HFS_INVALID', `${target.path} is not valid JSON; fix it first`); }
    }
    return `${JSON.stringify({ ...pkg, scripts: target.scripts }, null, 2)}\n`;
  }
  if (target.mode === 'section') return `${target.content}${bootstrapSection(existing ?? '').section ?? ''}`;
  if (target.mode === 'block' && existing) {
    const current = managedPart('block', existing, target.markers);
    if (current !== null) return existing.replace(current, () => target.content);
    if (target.markdown) return insertAfterTitle(existing, target.content);
    return `${target.content}\n${existing}`;
  }
  return target.content;
}

export function writeTargets(root: string, targets: readonly RenderedTarget[]): string[] {
  const written: string[] = [];
  for (const result of checkTargets(root, targets)) {
    if (result.status === 'ok') continue;
    const target = targets.find(candidate => candidate.path === result.path) as RenderedTarget;
    const file = path.join(root, target.path);
    const existing = fs.existsSync(file) ? lf(fs.readFileSync(file, 'utf8')) : '';
    const next = writtenContent(target, existing);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, next);
    written.push(target.path);
  }
  return written;
}
