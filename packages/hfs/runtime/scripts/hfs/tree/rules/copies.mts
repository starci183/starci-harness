// copies.mts - code that stands twice: a block of it anywhere on the side, and a whole file in two apps of the front end.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import type { SourceFile } from 'typescript';
import { CLONE_RULE_IDS, findClones, isCompared } from '../../architecture/clones.mjs';
import { CROSS_APP_DUPLICATE_RULE_IDS, checkCrossAppDuplicate } from '../../architecture/cross-app-duplicate.mjs';
import { byCodeUnit } from '../../../lib/list.mjs';
import { adopt } from '../adopt.mjs';
import type { Judging, TreeRule } from '../rule.mjs';

const judgeBlocks = (judging: Judging): void => {
  const { tree } = judging;
  const { hfs } = tree.config;
  const entries = [...tree.files.keys()].sort(byCodeUnit).flatMap((rel) => {
    const unit = isCompared(hfs, rel) ? tree.unit(rel) : null;
    const tokens = unit === null ? null : tree.tokens(rel);
    return unit !== null && tokens ? [{ rel, unit, ...tokens }] : [];
  });
  adopt(judging, findClones(entries, hfs, tree.profile).violations);
};

/** Files of two apps are read again, and compared word for word, only when they are alike without their names and values. */
const judgeFiles = (judging: Judging): void => {
  const { tree, ask } = judging;
  const { ts } = tree;
  const alike = new Map<string, { readonly rel: string; readonly app: string }[]>();
  for (const rel of tree.files.keys()) {
    const app = ask.classify(rel).bindings?.['app'] ?? tree.config.apps.find(item => rel.startsWith(`apps/${item.name}/`))?.name;
    const kinds = tree.tokens(rel)?.kinds;
    if (app === undefined || !kinds?.length) continue;
    const key = createHash('sha256').update(new Uint8Array(kinds.buffer, kinds.byteOffset, kinds.byteLength)).digest('base64');
    alike.set(key, [...alike.get(key) ?? [], { rel, app }]);
  }
  const files = new Map<string, { rel: string; sourceFile: SourceFile }>();
  for (const group of alike.values()) {
    if (new Set(group.map(item => item.app)).size < 2) continue;
    for (const { rel } of group) {
      const absolute = path.join(tree.config.root, rel);
      files.set(rel, { rel, sourceFile: ts.createSourceFile(absolute, fs.readFileSync(absolute, 'utf8'), ts.ScriptTarget.Latest, true) });
    }
  }
  if (files.size > 0) adopt(judging, checkCrossAppDuplicate({ graph: { files, resolver: tree.config.hfs }, context: { ts } }).violations);
};

export const COPY_RULES: readonly TreeRule[] = [
  { codes: CLONE_RULE_IDS, sides: ['be', 'fe'], judge: judgeBlocks },
  { codes: CROSS_APP_DUPLICATE_RULE_IDS, sides: ['fe'], judge: judgeFiles },
];
