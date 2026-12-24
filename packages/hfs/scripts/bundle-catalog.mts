// bundle-catalog.mts - the last step of the build: the hfs truths of contexts/hfs (one yaml file a rule or a slot) and the files
// Next.js pins to a source root (contexts/code/fe/folder/framework-pinned.yaml) as the data files the package ships and its
// readers read. Never edited and never tracked.
import fs from 'node:fs';
import { parseYaml } from '../runtime/engine/yaml.mjs';
import { readRuleSource, readSlotSource } from '../runtime/engine/hfs-source.mjs';
import { fileURLToPath } from 'node:url';

const write = (name: string, data: unknown) => fs.writeFileSync(new URL(`../runtime/knowledge/hfs/${name}.json`, import.meta.url), `${JSON.stringify(data)}\n`);
const source = fileURLToPath(new URL('../../../contexts/hfs', import.meta.url));
write('slots', readSlotSource(source, parseYaml));
write('rules', readRuleSource(source, parseYaml));
write('framework-pinned', parseYaml(fs.readFileSync(new URL('../../../contexts/code/fe/folder/framework-pinned.yaml', import.meta.url), 'utf8')).data);
