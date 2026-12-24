// The bus package (R90 BE_INFRA_OWNER): @starci/bus is owned by platform/event-bus and integrations/bus alone,
// eventemitter2 and nats are owned by nobody, and the stack pins @starci/bus at its own package version.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parseYaml } from '../runtime/engine/yaml.mjs';
import { loadSlotManifest } from '../runtime/scripts/hfs/slots.mjs';

const REPOSITORY = path.resolve(import.meta.dirname, '..', '..', '..');
const STARTER = path.join(import.meta.dirname, '..', 'templates', 'be', 'skeleton');
const manifest = loadSlotManifest();
const readJson = (file: string) => JSON.parse(fs.readFileSync(file, 'utf8')); // reason: parsed package.json

const sources = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const full = path.join(dir, entry.name);
  if (entry.isDirectory()) return sources(full);
  return /\.(?:ts|tsx|partial|tpl)$/.test(entry.name) ? [full] : [];
});

test('the manifest gives @starci/bus to platform/event-bus and integrations/bus, and eventemitter2 and nats to nobody', () => {
  const owners = manifest.ruleParams.be.infraOwners;
  assert.deepEqual(owners['@starci/bus'], ['platform/event-bus', 'integrations/bus']);
  assert.deepEqual(owners.eventemitter2, []);
  assert.deepEqual(owners.nats, []);
});

test('the stack pins @starci/bus at the version declared in packages/bus/package.json', () => {
  const manifestOf = readJson(path.join(REPOSITORY, 'packages', 'bus', 'package.json'));
  const stack = parseYaml(fs.readFileSync(path.join(REPOSITORY, 'contexts', 'package', 'stack', 'pins.yaml'), 'utf8')).pins;
  assert.equal(stack['@starci/bus'].version, manifestOf.version);
});

test('the starter imports eventemitter2 and nats nowhere', () => {
  for (const file of sources(STARTER)) {
    const text = fs.readFileSync(file, 'utf8');
    assert.doesNotMatch(text, /from\s+['"](?:eventemitter2|nats)(?:\/|['"])|require\(['"](?:eventemitter2|nats)(?:\/|['"])/, path.relative(STARTER, file));
  }
});
