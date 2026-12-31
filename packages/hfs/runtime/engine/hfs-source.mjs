// hfs-source.mjs - the one reader of the catalog of packages/hfs/catalog: one yaml file a rule, a slot or a harness slot, put back
// together as the three documents the loaders validate. Hand-written and tracked (like yaml.mjs): the CLI reads the folder of a
// harness checkout with it and the build of @starci/hfs bundles the folder with it. The caller passes its yaml parser.
import fs from 'node:fs';
import path from 'node:path';

const isMap = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Every file of the catalog below `folder` as {name, doc}, in the order of its path. */
const filesOf = (hfsDir, folder, parse) => {
  const base = path.join(hfsDir, folder);
  return fs.readdirSync(base, { recursive: true, encoding: 'utf8' })
    .map((file) => file.replaceAll('\\', '/'))
    .filter((file) => file.endsWith('.yaml'))
    .sort()
    .map((file) => {
      const doc = parse(fs.readFileSync(path.join(base, file), 'utf8'));
      if (!isMap(doc)) throw new Error(`HFS_SOURCE_INVALID: ${folder}/${file} holds no map`);
      return { topic: path.posix.dirname(file), name: path.posix.basename(file, '.yaml'), doc };
    });
};

/** The keys of every file of a folder in one map, each key held by one file. */
const headOf = (hfsDir, folder, parse) => {
  const out = {};
  for (const { name, doc } of filesOf(hfsDir, folder, parse)) {
    for (const [key, value] of Object.entries(doc.data)) {
      if (Object.hasOwn(out, key)) throw new Error(`HFS_SOURCE_INVALID: ${folder}/${name}.yaml states ${key} a second time`);
      out[key] = value;
    }
  }
  return out;
};

/** The slots of a folder in the order their files state: a file is a slot, its name the id. */
const slotsOf = (hfsDir, folder, parse) => {
  const rows = filesOf(hfsDir, folder, parse).map(({ name, doc: { data: { order, ...slot } } }) => ({ order, slot: { id: name, ...slot } }));
  const seen = new Set();
  for (const { order, slot } of rows) {
    if (!Number.isInteger(order) || seen.has(order)) throw new Error(`HFS_SOURCE_INVALID: ${folder} ${slot.id} needs an order of its own`);
    seen.add(order);
  }
  return rows.sort((a, b) => a.order - b.order).map((row) => row.slot);
};

/** The slot manifest: manifest/, params/<profile>/ and slot/. */
export function readSlotSource(hfsDir, parse) {
  const ruleParams = {};
  for (const profile of fs.readdirSync(path.join(hfsDir, 'params'), { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort()) {
    ruleParams[profile] = headOf(hfsDir, `params/${profile}`, parse);
  }
  return { ...headOf(hfsDir, 'manifest', parse), ruleParams, slots: slotsOf(hfsDir, 'slot', parse) };
}

/** The rules of rule/ in the order of their ids: a file is a rule, its name the id and its folder the topic; it states the law and the codes that report it. */
export function readRuleSource(hfsDir, parse) {
  return filesOf(hfsDir, 'rule', parse)
    .map(({ topic, name, doc }) => ({ id: name, topic, ...doc }))
    .sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/** The shape of the harness repository itself: harness-manifest/ and harness-slot/. */
export function readHarnessSource(hfsDir, parse) {
  return { ...headOf(hfsDir, 'harness-manifest', parse), slots: slotsOf(hfsDir, 'harness-slot', parse) };
}
