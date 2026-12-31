// The image rules of an app (hfs-docker-rules.heavy.spec.mts says the set-up): `docker-entry` HFS_DOCKER_ENTRY and the Dockerfile reader.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execForm, parseDockerfile, shellCommands, words } from '../../lib/dockerfile.mjs';
import { APP } from '../../../../test/helpers/hfs-cli-fixture.mjs';
import { cleanupDockerRuleFixtures } from '../../../../test/helpers/hfs-hfs-docker-rules-fixture.mjs';
import { BE, FE, MIXED, checked, judged, only, put, repoOf, replace, withoutLines } from '../../../../test/helpers/hfs-docker-rule-cases.mjs';

test.after(cleanupDockerRuleFixtures);

// ------------------------------------------------------------------------------------------------ `docker-entry` HFS_DOCKER_ENTRY

test('HFS_DOCKER_ENTRY: the runtime must start the app entry built from this app, in exec form', () => {
  const cmd = 'CMD ["node", "be/dist/apps/core/src/main.js"]';
  assert.equal(judged('HFS_DOCKER_ENTRY', BE, replace(cmd, 'CMD ["node", "be/dist/apps/other/src/main.js"]')).length, 1);
  assert.equal(judged('HFS_DOCKER_ENTRY', BE, replace(cmd, 'CMD node be/dist/apps/core/src/main.js')).length, 1);
  assert.equal(judged('HFS_DOCKER_ENTRY', FE, replace('CMD ["node", "fe/apps/web/server.js"]', 'CMD ["npm", "start"]')).length, 1);
  assert.deepEqual(judged('HFS_DOCKER_ENTRY', BE, replace(cmd, 'ENTRYPOINT ["node", "be/dist/apps/core/src/main.js"]')), []);
  for (const options of ['"--import", "/app/be/dist/keep-alive.mjs"', '"--import=/app/be/dist/keep-alive.mjs", "--enable-source-maps"', '"-r", "./hook.cjs", "--max-old-space-size=512"']) {
    assert.deepEqual(judged('HFS_DOCKER_ENTRY', BE, replace(cmd, `CMD ["node", ${options}, "be/dist/apps/core/src/main.js"]`)), [], options);
    assert.equal(judged('HFS_DOCKER_ENTRY', BE, replace(cmd, `CMD ["node", ${options}, "be/dist/apps/other/src/main.js"]`)).length, 1, options);
  }
  assert.equal(judged('HFS_DOCKER_ENTRY', BE, replace(cmd, 'CMD ["node", "--import", "be/dist/apps/core/src/main.js"]')).length, 1, 'the value of an option is not the entry');
  assert.equal(judged('HFS_DOCKER_ENTRY', BE, replace(cmd, 'CMD ["node", "-e", "0", "be/dist/apps/core/src/main.js"]')).length, 1, 'code given on the line is what runs');
});

test('HFS_DOCKER_ENTRY: an api or Next app declares its port and carries a HEALTHCHECK', () => {
  const dropped = judged('HFS_DOCKER_ENTRY', BE, withoutLines('HEALTHCHECK'));
  assert.equal(dropped.length, 1);
  assert.match(dropped[0]!.message!, /no HEALTHCHECK/);
  assert.equal(judged('HFS_DOCKER_ENTRY', BE, replace('EXPOSE 3000', 'EXPOSE 8080')).length, 1);
  assert.equal(judged('HFS_DOCKER_ENTRY', FE, replace('ENV PORT=3000\n', '')).length, 1);
  assert.equal(judged('HFS_DOCKER_ENTRY', FE, withoutLines('HEALTHCHECK')).length, 1);
});

test('HFS_DOCKER_ENTRY: a worker has a process healthcheck and listens on nothing; a cli says HEALTHCHECK NONE and listens on nothing', () => {
  const worker = 'be/apps/jobs/Dockerfile';
  const cli = 'be/apps/cli/Dockerfile';
  assert.equal(judged('HFS_DOCKER_ENTRY', worker, withoutLines('HEALTHCHECK'), MIXED).length, 1);
  assert.equal(judged('HFS_DOCKER_ENTRY', worker, replace('USER node\n', 'USER node\nEXPOSE 3000\n'), MIXED).length, 1);
  assert.equal(judged('HFS_DOCKER_ENTRY', cli, replace('HEALTHCHECK NONE', 'HEALTHCHECK CMD true'), MIXED).length, 1);
  assert.equal(judged('HFS_DOCKER_ENTRY', cli, replace('HEALTHCHECK NONE', 'HEALTHCHECK NONE\nEXPOSE 3000'), MIXED).length, 1);
});

test('HFS_DOCKER_ENTRY: a Next image builds its own workspace through turbo and its config ships the standalone output', () => {
  assert.equal(judged('HFS_DOCKER_ENTRY', FE, replace('--filter=@demo/web', '--filter=@demo/other')).length, 1);
  const config = only(checked(repoOf(APP, (dir) => put(dir, 'fe/apps/web/next.config.ts', 'export default { reactStrictMode: true };\n'))), 'HFS_DOCKER_ENTRY');
  assert.deepEqual(config.map((f) => f.path), ['fe/apps/web/next.config.ts']);
  const standalone = 'const config = { output: "standalone", reactStrictMode: true };\nexport default config;\n';
  assert.deepEqual(only(checked(repoOf(APP, (dir) => put(dir, 'fe/apps/web/next.config.ts', standalone))), 'HFS_DOCKER_ENTRY'), []);
});

// ------------------------------------------------------------------------------------------------ the Dockerfile reader

test('the Dockerfile reader joins continuations, drops comments inside them and keeps stages, directives and comments apart', () => {
  const source = '# syntax=docker/dockerfile:1\n# header\nARG BASE=node:22\nFROM ${BASE} AS build\nRUN npm ci \\\n  # a comment inside\n  --ignore-scripts \\\n  && npm cache clean --force\n\nFROM build as runtime\nCMD ["node", "x.js"]\n';
  const parsed = parseDockerfile(source);
  assert.deepEqual(parsed.comments.map((c) => c.text), ['header']);
  assert.deepEqual(parsed.preamble.map((i) => i.keyword), ['ARG']);
  assert.deepEqual(parsed.stages.map((s) => [s.name, s.image]), [['build', '${BASE}'], ['runtime', 'build']]);
  const run = parsed.stages[0]!.instructions.find((i) => i.keyword === 'RUN')!;
  assert.equal(run.text, 'npm ci --ignore-scripts && npm cache clean --force');
  assert.deepEqual(shellCommands(run.text), [['npm', 'ci', '--ignore-scripts'], ['npm', 'cache', 'clean', '--force']]);
  assert.deepEqual(execForm(parsed.stages[1]!.instructions[1]!.text), ['node', 'x.js']);
  assert.equal(execForm('node x.js'), null);
  assert.deepEqual(words('a "b c" \'d\' e=f'), ['a', 'b c', 'd', 'e=f']);
});
