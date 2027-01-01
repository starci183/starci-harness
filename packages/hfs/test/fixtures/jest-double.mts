// A Jest that writes what the real one writes, its JSON report and its coverage report, and runs nothing; and the install an app resolves it from.
import fs from 'node:fs';
import path from 'node:path';
import type { HeavyNodeRequest, HeavyNodeRun } from '../../runtime/scripts/api/node/run-node.mjs';

/** Gives the app at `root` a Jest that is only resolved, never loaded, and a preset whose merge names what it was given and from where. */
export function installJest(root: string): void {
  const put = (file: string, text: string): void => { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), text); };
  put('package.json', '{}');
  put('be/package.json', '{}');
  put('node_modules/jest/bin/jest.js', '');
  put('node_modules/@starci/jest-preset/merge.js', `const fs = require("node:fs"), path = require("node:path")
exports.mergeCoverage = ({ inputs, outDir }) => {
  fs.mkdirSync(outDir, { recursive: true })
  fs.writeFileSync(path.join(outDir, "lcov.info"), path.basename(process.cwd()) + ":" + inputs.map((file) => fs.readFileSync(file, "utf8")).join())
}
`);
}

/** What a run answers; `prints` is what its stderr says while it runs, chunk by chunk. */
export interface Said { readonly specs?: Readonly<Record<string, { status: string; message?: string }>>; readonly status?: number | null; readonly stderr?: string; readonly report?: false; readonly coverage?: false; readonly prints?: readonly string[] | undefined }
/** A Jest that answers `said`, keeping what it was asked. */
export function jestSaying(root: string, said: Said, asked: HeavyNodeRequest[] = []): HeavyNodeRun {
  return async (request) => {
    asked.push(request);
    for (const chunk of said.prints ?? []) request.onOutput?.(Buffer.from(chunk), 'stderr');
    const after = (flag: string): string => request.args[request.args.indexOf(flag) + 1] as string;
    const results = Object.entries(said.specs ?? {});
    fs.mkdirSync(path.dirname(after('--outputFile')), { recursive: true });
    if (said.report !== false) fs.writeFileSync(after('--outputFile'), JSON.stringify({ testResults: results.map(([spec, one]) => ({ name: path.join(fs.realpathSync(root), spec), ...one })) }));
    if (said.coverage !== false && request.args.includes('--coverage')) fs.writeFileSync(path.join(after('--coverageDirectory'), 'coverage-final.json'), 'measured');
    return { status: said.status === undefined ? Number(results.some(([, one]) => one.status === 'failed')) : said.status, signal: null, stdout: '', stderr: said.stderr ?? '' };
  };
}
