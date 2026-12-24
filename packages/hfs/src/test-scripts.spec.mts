// proves: managed package scripts of the app profile name the world kinds the app runs
// An app has the e2e slot (contexts/code/be/test/no-own-world.yaml), so its managed scripts carry `test:e2e` beside `test:integration`; they come from the template, and the
// app has no `test:world` or `test:browser`. Every world script typechecks the tests first and selects one jest project.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { managedScriptNames } from '../runtime/scripts/hfs/architecture/managed-scripts.mjs';

const template = (group: string): string => fs.readFileSync(new URL(`../templates/app/${group}/package.json`, import.meta.url), 'utf8');

test('the app renders test:integration, test:e2e and test:contract, never test:world or test:browser', () => {
  const names = managedScriptNames('app');
  for (const name of ['test', 'test:integration', 'test:e2e', 'test:contract', 'typecheck:tests']) assert.equal(names.has(name), true, `app renders ${name}`);
  for (const name of ['test:world', 'test:browser']) assert.equal(names.has(name), false, `app renders no ${name}`);
});

test('a world script typechecks the tests, then runs one jest project from the back end', () => {
  for (const group of ['package-scripts']) {
    for (const kind of ['integration', 'e2e', 'contract']) {
      assert.match(template(group), new RegExp(`"test:${kind}": "npm run typecheck:tests && cd be && jest --selectProjects ${kind}"`), `${group} test:${kind}`);
    }
  }
});
