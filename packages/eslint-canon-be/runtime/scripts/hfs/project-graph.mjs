// project-graph.mjs - the ONE project graph the lint canon shares: the architecture machine's module graph and slot manifest,
// built for a repository and kept while the work tree stands, so every file a lint rule visits looks itself up in it.
//
// Both @starci/eslint-canon-be and @starci/eslint-canon-fe ship a byte copy of this file (and of the machine it imports) in their
// runtime/ bundle (scripts/hfs/sync-runtime.mjs). There is no second graph: `projectGraph` runs `checkArchitecture`
// (scripts/hfs/architecture/index.mjs) with `surface: 'lint'`, which judges exactly the checks whose findings attach to a
// TypeScript file, and indexes the findings by repository-relative path. `starci app check` runs the other surface ('check') and never
// the lint one, so no rule has two enforcers.
//
// The per-path judgements of the slot manifest (hfs-path-findings.mjs: slot ownership, source file name, spec placement) over the
// tracked tree join the same index, so a file looks up all of its findings in one place.
//
// A graph that cannot be built (no tsconfig, unresolvable import, invalid declaration) is an error: a check that cannot run is
// never a pass, so `projectGraph` throws the machine's own message and the lint run stops.
import fs from 'node:fs';
import path from 'node:path';
import { checkArchitecture } from '@starci/hfs/runtime/scripts/hfs/architecture/index.mjs';
import { locateDeclaration, openHfs } from '@starci/hfs/runtime/scripts/hfs/slots.mjs';
import { pathFindings } from '@starci/hfs/runtime/scripts/hfs/path-findings.mjs';
import { lsFiles } from '@starci/hfs/runtime/scripts/api/git/ls-files.mjs';
import { fileCache } from '@starci/hfs/runtime/scripts/lib/file-cache.mjs';
import { posixPath } from '@starci/hfs/runtime/scripts/lib/path-key.mjs';
import { onLintSurface } from '@starci/hfs/runtime/scripts/hfs/architecture/surface.mjs';

const graphs = fileCache();

/** Every file a graph of `key` is read from: what Git holds or would hold in the whole work tree, and the app's declaration. */
function graphInputs(key) {
  const listed = lsFiles(['-z', '--cached', '--others', '--exclude-standard', '--', ':/'], { dir: key, maxBuffer: 256 * 1024 * 1024 });
  if (listed.error || listed.status !== 0) throw new Error(`the project graph of ${key} needs a Git work tree (git ls-files failed)`);
  return [...listed.stdout.split('\0').filter(Boolean).map((file) => path.resolve(key, file)), locateDeclaration(key).file];
}

/**
 * The graph findings of the repository at `repoRoot`, built on the first call and built again when a file of the work tree moved.
 *
 * @param {{ repoRoot: string, runtimeRoot: string, injectedTypeScript?: object }} input - `runtimeRoot` holds the slot manifest copy; `injectedTypeScript` is for hermetic fixtures only.
 * @returns {{ byFile: Map<string, object[]>, files: number }} Findings of the lint surface keyed by repository-relative path.
 */
export function projectGraph({ repoRoot, runtimeRoot, injectedTypeScript }) {
  const key = fs.realpathSync(repoRoot);
  return graphs.read(key, () => graphInputs(key), () => {
    const opened = openHfs({ root: runtimeRoot, repoRoot: key });
    const report = checkArchitecture({ repositoryRoot: key, hfs: opened, injectedTypeScript, surface: 'lint' });
    if (report.errors.length) {
      const errors = report.errors.map((error) => `${error.ruleId}: ${error.message}`).join('; ');
      throw new Error(`the project graph of ${key} cannot be built: ${errors}`);
    }
    const listed = lsFiles(['-z', '--cached', '--exclude-standard'], { dir: key, maxBuffer: 256 * 1024 * 1024 });
    if (listed.error || listed.status !== 0) throw new Error(`the project graph of ${key} needs a Git work tree (git ls-files failed)`);
    const tracked = listed.stdout.split('\0').filter(Boolean).map(posixPath);
    const repoFindings = pathFindings({ files: tracked, resolver: opened, profile: opened.repo.profile }).filter((finding) => onLintSurface(key, finding));
    const byFile = new Map();
    for (const violation of [...report.violations, ...repoFindings]) {
      const file = posixPath(violation.path ?? '');
      byFile.set(file, [...(byFile.get(file) ?? []), violation]);
    }
    return { byFile, files: report.files };
  });
}

/** Forget every built graph (fixtures that rewrite a repository between cases). */
export const resetProjectGraphs = () => graphs.clear();
