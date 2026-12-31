// standing.mts - what the slot manifest asks of the folders of a side: what must be there, what may lie at its root, and documents in English.
import { DOC_LANGUAGE_RULE_IDS, checkDocLanguage } from '../../architecture/doc-language.mjs';
import { HFS_RULE_IDS, checkHfs } from '../../architecture/hfs.mjs';
import { REQUIRED_FILE_RULE_IDS, checkRequiredFiles } from '../../architecture/required-files.mjs';
import { adopt } from '../adopt.mjs';
import type { TreeRule } from '../rule.mjs';
import { atOf } from '../skeleton.mjs';

export const STANDING_RULES: readonly TreeRule[] = [
  { codes: HFS_RULE_IDS, sides: ['be', 'fe'], judge(judging) { adopt(judging, checkHfs(judging.tree.config).violations); } },
  { codes: REQUIRED_FILE_RULE_IDS, sides: ['be', 'fe'], judge(judging) { adopt(judging, checkRequiredFiles({ config: judging.tree.config }).violations); } },
  { codes: DOC_LANGUAGE_RULE_IDS, sides: ['be', 'fe'], judge(judging) { adopt(judging, checkDocLanguage({ config: judging.tree.config, graph: { resolver: judging.tree.config.hfs } }).violations); } },
  {
    codes: ['HFS_ARCH_CONFIG_UNREAD'], sides: ['be', 'fe'],
    judge({ tree, report }) {
      if (tree.files.size > 0) return;
      report('HFS_ARCH_CONFIG_UNREAD', 'hfs.json', atOf(1, 1), 'hfs.json and the TypeScript projects load but the machine analysed no production source file, so it judged nothing. Declare the apps that hold source in hfs.json, or fix the tsconfig include so the source is in the program.');
    },
  },
];
