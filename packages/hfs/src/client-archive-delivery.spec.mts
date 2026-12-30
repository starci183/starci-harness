// proves: BE_CLI_CLIENT
// The packer `be-cli-client` orders must itself pass the slot rule and the runtime command rule (`starciwork-forbidden`): an app cannot be green otherwise.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cliFindings } from '../runtime/scripts/hfs/rules/cli.mjs';
import { workspaceCommandFindings } from '../runtime/scripts/hfs/rules/package-use.mjs';
import { pathFindings } from '../runtime/scripts/hfs/path-findings.mjs';
import { createSlotResolver, loadSlotManifest, resolveRepoDeclaration } from '../runtime/scripts/hfs/slots.mjs';

const CLIENT = { name: 'courier', kind: 'client-cli', package: '@acme/courier', bin: 'courier', archiveServer: 'depot' };
const SERVER = { name: 'depot', kind: 'server', transports: ['http'] };
const PACK = 'scripts/pack-courier.mts';
const BUILD = 'scripts/build-courier.mts';

test('the ordered packer passes `be-cli-client`, the slot of scripts/ and the runtime command rule', (t) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-archive-delivery-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const put = (file: string, value: string): void => {
        fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
        fs.writeFileSync(path.join(root, file), value);
    };
    const template = fs.readFileSync(new URL('../templates/app/pack-client.mts', import.meta.url), 'utf8')
        .replaceAll('{{client}}', CLIENT.name).replaceAll('{{bin}}', CLIENT.bin).replaceAll('{{package}}', CLIENT.package);
    put('package.json', JSON.stringify({ name: 'courier-proof', private: true, dependencies: { '@starci/execa': '0.1.0' } }));
    put(PACK, template);
    put(BUILD, '// build the private cli');
    put('be/apps/courier/package.json', JSON.stringify({ name: CLIENT.package, version: '0.1.0', private: true, bin: { courier: 'dist/apps/courier/src/main.js' },
        files: ['dist'], scripts: { prepack: 'node ../../../scripts/build-courier.mts' } }));
    put('be/apps/courier/tsconfig.build.json', JSON.stringify({ extends: '../../tsconfig.build.json', compilerOptions: { outDir: './dist', rootDir: '../..' }, files: ['src/main.ts'], include: [] }));
    put('be/apps/depot/Dockerfile', ['FROM node AS build', 'COPY be/apps/courier be/apps/courier', 'COPY scripts/build-courier.mts scripts/pack-courier.mts scripts/',
        'RUN node scripts/pack-courier.mts', 'FROM node AS runtime', 'COPY --from=build /app/be/courier-download be/courier-download'].join('\n'));
    const files = ['package.json', PACK, BUILD, 'be/apps/courier/package.json', 'be/apps/courier/tsconfig.build.json', 'be/apps/depot/Dockerfile',
        'be/src/features/client-cli/courier/index.ts'];
    const manifest = loadSlotManifest();
    const repo = resolveRepoDeclaration(manifest, { hfs: 3, kind: 'app', project: 'courier-proof',
        sides: { be: { apps: [SERVER, CLIENT], connections: [], kinds: ['client-cli'] }, fe: { apps: [{ name: 'web', kind: 'next' }] } } });
    const resolver = createSlotResolver(manifest, repo);
    const findings = [
        ...cliFindings({ repoRoot: root, files, repo, resolver }),
        ...pathFindings({ files: [PACK, BUILD], resolver, profile: 'app' }),
        ...workspaceCommandFindings(root, files, manifest.ruleParams.be),
    ];
    assert.deepEqual(findings.map((finding) => `${finding.code} ${finding.path}`), []);
});
