/** The shared-service defaults @starci/hfs carries are the harness catalog's own: this package cannot read infra/ at run time. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseYaml } from '../runtime/engine/yaml.mjs';
import { SHARED_SERVICES } from '../stack/shared-services.mjs';

/** The `network:` line and the `app:` block of a catalog: the rest of the file uses YAML aliases, which the engine's parser refuses. */
const headOf = (text: string): string => ['network', 'app'].map((key) => new RegExp(`^${key}:.*\\r?\\n(?:[ \\t]+.*\\r?\\n)*`, 'mu').exec(text)?.[0] ?? '').join('');

test('SHARED_SERVICES holds the defaults of infra/vps/services/<name>/components.yaml', () => {
  for (const [name, defaults] of Object.entries(SHARED_SERVICES)) {
    // reason: the catalog is parsed YAML, read for four of its keys
    const catalog = parseYaml(headOf(fs.readFileSync(new URL(`../../../infra/vps/services/${name}/components.yaml`, import.meta.url), 'utf8'))) as any;
    assert.deepEqual(defaults, { network: catalog.network, url: catalog.app.url, urlEnv: catalog.app.urlEnv, key: catalog.app.key }, name);
  }
});
