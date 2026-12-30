// Workspace outputs prepared before a type program can resolve its imports. `e2e-in-automatic-gate` checks the same packages.
import path from 'node:path';

/** Every string target a manifest's entry fields name (`exports` at any depth, `main`, `module`, `types`, `typings`). */
function targetsOf(manifest: Record<string, unknown>): string[] {
  const out: string[] = [];
  const walk = (value: unknown): void => {
    if (typeof value === 'string') out.push(value);
    else if (Array.isArray(value)) value.forEach(walk);
    else if (value !== null && typeof value === 'object') Object.values(value as Record<string, unknown>).forEach(walk);
  };
  walk(manifest['exports']);
  for (const field of ['main', 'module', 'types', 'typings']) walk(manifest[field]);
  return out.filter((target) => target.startsWith('./') || /^[A-Za-z0-9_@-]/u.test(target));
}

/** Targets absent from the tracked sources need a build step. */
export function workspaceOutputs(manifest: Record<string, unknown>, dir: string, tracked: readonly string[], trackedSet: ReadonlySet<string>): string[] {
  const outputs = new Set<string>();
  for (const target of targetsOf(manifest)) {
    const rel = target.replace(/^\.\//u, '');
    const full = path.posix.join(dir, rel.includes('*') ? rel.slice(0, rel.indexOf('*')) : rel).replace(/\/$/u, '');
    if (full === dir || full.includes('node_modules/')) continue;
    const holdsTracked = trackedSet.has(full) || tracked.some((file) => file.startsWith(`${full}/`));
    if (!holdsTracked) outputs.add(full);
  }
  return [...outputs].sort();
}
