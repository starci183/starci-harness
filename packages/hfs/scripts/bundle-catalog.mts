// bundle-catalog.mts - the last step of the build: the hfs truths of packages/hfs/catalog (one yaml file a rule or a slot), the files
// Next.js pins to a source root (packages/hfs/catalog/stack/framework-pinned.yaml) and the front-end stack
// (packages/hfs/catalog/stack/fe.yaml) as the data files the package ships and its readers read. Never edited and never tracked.
import fs from 'node:fs';
import { parseYaml } from '../runtime/engine/yaml.mjs';
import { readRuleSource, readSlotSource } from '../runtime/engine/hfs-source.mjs';
import { fileURLToPath } from 'node:url';

const write = (file: string, data: unknown) => fs.writeFileSync(new URL(`../runtime/knowledge/hfs/${file}`, import.meta.url), `${JSON.stringify(data)}\n`);
const source = fileURLToPath(new URL('../../../packages/hfs/catalog', import.meta.url));
write('slots.json', readSlotSource(source, parseYaml));
write('rules.json', readRuleSource(source, parseYaml));
write('framework-pinned.json', parseYaml(fs.readFileSync(new URL('../../../packages/hfs/catalog/stack/framework-pinned.yaml', import.meta.url), 'utf8')).data);
// JSON is yaml: the released lint packages parse this file by its .yaml name out of any @starci/hfs of their peer range. A message prints `pattern`,
// so it is the file of the truth that teaches the library, the stack itself where the choice leaves nothing more to teach.
const stack: { concerns: { pattern?: string }[] } = parseYaml(fs.readFileSync(new URL('../../../packages/hfs/catalog/stack/fe.yaml', import.meta.url), 'utf8')).data;
write('fe-stack.yaml', { schema: 'starci/fe-stack', concerns: stack.concerns.map((concern) => ({ ...concern, pattern: `contexts/${concern.pattern ?? 'package/stack/fe'}.yaml` })) });
