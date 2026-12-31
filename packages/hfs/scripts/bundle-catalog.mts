// bundle-catalog.mts - the last step of the build: the catalog of packages/hfs/catalog (one yaml file a rule or a slot), the files
// Next.js pins to a source root (catalog/stack/framework-pinned.yaml) and the front-end stack (catalog/stack/fe.yaml) as the data
// files the package ships and its readers read. Never edited and never tracked.
import fs from 'node:fs';
import { parseYaml } from '../runtime/engine/yaml.mjs';
import { readRuleSource, readSlotSource } from '../runtime/engine/hfs-source.mjs';
import { fileURLToPath } from 'node:url';

const write = (file: string, data: unknown) => fs.writeFileSync(new URL(`../runtime/knowledge/hfs/${file}`, import.meta.url), `${JSON.stringify(data)}\n`);
const source = new URL('../catalog/', import.meta.url);
const read = (file: string) => parseYaml(fs.readFileSync(new URL(file, source), 'utf8'));
write('slots.json', readSlotSource(fileURLToPath(source), parseYaml));
write('rules.json', readRuleSource(fileURLToPath(source), parseYaml));
write('framework-pinned.json', read('stack/framework-pinned.yaml').data);
// JSON is yaml: the released lint packages parse this file by its .yaml name out of any @starci/hfs of their peer range. A message prints
// `pattern`, so it is the page that teaches the library.
const stack: { concerns: { pattern?: string }[] } = read('stack/fe.yaml').data;
write('fe-stack.yaml', { schema: 'starci/fe-stack', concerns: stack.concerns.map((concern) => ({ ...concern, pattern: concern.pattern ?? 'contexts/code/fe.md' })) });
