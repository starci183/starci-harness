import path from 'node:path';
import type { ArchitectureConfig } from './config.mjs';
import type { ArchitectureViolation } from './hfs-graph.mjs';
import { treeOf } from './required-files.mjs';
import { documentLanguageHits, isDocument, isLocalizedDataFile } from '../../lib/language.mjs';
import { byCodeUnit } from '../../lib/list.mjs';
import { fileText } from '../../lib/tree-texts.mjs';

/**
 * `doc-not-english` `doc-language` (HFS_DOC_NOT_ENGLISH). Every Markdown and YAML document under knowledge/, docs/, src/ and apps/ is English:
 * prose, patterns and examples alike, and a code fence inside Markdown counts because an example is read exactly like the
 * prose around it. Detection is structural on characters (scripts/lib/language.mts), never a word list.
 *
 * The one exception is data, decided by placement: a YAML file that sits in a slot carrying localized text (a message
 * catalog slot or an i18n fixtures slot, listed in scripts/lib/language.mts) may hold another language. Markdown is never data, so a README
 * inside a catalog slot is judged like any other document. No comment pragma, no path pattern.
 */
export const DOC_LANGUAGE_RULE_IDS = ['HFS_DOC_NOT_ENGLISH'];

const RULE = 'HFS_DOC_NOT_ENGLISH';
/** What a check returns: its findings and how much it could judge. */
export interface CheckResult {
  violations: ArchitectureViolation[];
  coverage: { status: string; [detail: string]: unknown };
}

/** The top-level folders whose documents this check reads. */
const DOCUMENT_ROOTS = Object.freeze(['knowledge', 'docs', 'src', 'apps']);

export function checkDocLanguage({ config, graph }: { config: ArchitectureConfig; graph: { readonly resolver: ArchitectureConfig['hfs'] } }): CheckResult {
  const resolver = graph.resolver;
  const tree = treeOf(config.root);
  const violations: ArchitectureViolation[] = [];
  let files = 0;
  for (const file of [...tree.files].sort(byCodeUnit)) {
    if (!DOCUMENT_ROOTS.includes(file.split('/')[0] ?? '') || !isDocument(file) || file.split('/').includes('node_modules')) continue;
    const classified = resolver.classifyPath(file);
    const dataSlot = classified.status === 'owned' ? classified.slot : null;
    if (dataSlot !== null && isLocalizedDataFile(file, dataSlot)) continue;
    let text: string;
    try { text = fileText(path.join(config.root, ...file.split('/'))); } catch { continue; }
    files += 1;
    const hits = documentLanguageHits(file, text);
    const [first] = hits;
    if (first) {
      violations.push({ ruleId: RULE, path: file, line: first.line, column: first.column,
        message: `${file} carries a Vietnamese letter on ${hits.length === 1 ? 'line' : `${hits.length} lines, the first`} ${first.line}. Documents are English (prose, patterns, examples and code fences); only YAML data in a message-catalog or i18n-fixtures slot may hold another language. Write the document in English.` });
    }
  }
  return { violations, coverage: { status: 'checked', files } };
}
