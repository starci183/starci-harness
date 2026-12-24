// bundle-catalog.mts - the last step of the build: the hfs truths of contexts/hfs (one yaml file a rule or a slot) as the two
// data files the package ships and the loaders read. Never edited and never tracked.
import fs from 'node:fs';
import { parseYaml } from '../runtime/engine/yaml.mjs';
import { readRuleSource, readSlotSource } from '../runtime/engine/hfs-source.mjs';
import { fileURLToPath } from 'node:url';

const source = fileURLToPath(new URL('../../../contexts/hfs', import.meta.url));
for (const [name, read] of [['slots', readSlotSource], ['rules', readRuleSource]] as const) {
  fs.writeFileSync(new URL(`../runtime/knowledge/hfs/${name}.json`, import.meta.url), `${JSON.stringify(read(source, parseYaml))}\n`);
}
