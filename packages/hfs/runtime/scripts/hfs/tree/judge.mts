// judge.mts - one side of an app judged by its tree: read every file once, join them, ask every rule.
import type { ArchitectureConfig, TypeScriptApi } from '../architecture/config.mjs';
import { loadArchitectureConfig, withCanonicalPaths } from '../architecture/config.mjs';
import { checkHfsWithoutConfig, HFS_RULE_IDS } from '../architecture/hfs.mjs';
import { withTreeCache } from '../architecture/required-files.mjs';
import { loadTargetTypeScript } from '../architecture/typescript.mjs';
import type { ArchitectureError } from '../architecture/typescript.mjs';
import { sameOrUnder } from '../../lib/path-key.mjs';
import { runRules } from './rule.mjs';
import type { Finding, TreeRule } from './rule.mjs';
import { TREE_RULES } from './rules/index.mjs';
import { treeReader } from './side-tree.mjs';

export interface JudgeOptions {
  readonly repositoryRoot: string;
  /** The compiler of the app stands in its `node_modules`; a spec hands in its own. */
  readonly injectedTypeScript?: TypeScriptApi | null | undefined;
  /** Judge the whole side and hand back the findings below these paths. */
  readonly paths?: readonly string[] | undefined;
  readonly rules?: readonly TreeRule[];
}

export interface Judgement {
  readonly ok: boolean;
  readonly files: number;
  readonly kinds: string[];
  readonly violations: Finding[];
  /** What kept a file or an import from being judged. */
  readonly errors: ArchitectureError[];
}

/** What keeps a side, or a file of it, from being judged. */
const READING_CODES = ['ARCH_COMPILER_FAILURE', 'ARCH_CONFIG_INVALID', 'ARCH_DYNAMIC_DEPENDENCY_UNPROVEN', 'ARCH_EXECUTION_UNAVAILABLE', 'ARCH_INTERNAL_IMPORT_OUTSIDE', 'ARCH_NO_SOURCE', 'ARCH_SYNTAX_INVALID', 'ARCH_TSCONFIG_INVALID', 'ARCH_TSCONFIG_MISSING', 'ARCH_TSCONFIG_REFERENCE_OUTSIDE', 'ARCH_TYPESCRIPT_INVALID', 'ARCH_TYPESCRIPT_MISSING'] as const;

/** Every code a judgement can hold. */
export const MOLD_CODES: readonly string[] = [...new Set([...HFS_RULE_IDS, ...READING_CODES, ...TREE_RULES.flatMap(rule => rule.codes)])];

/** Nobody edits what a generator wrote for the front end. */
const GENERATED = /(?:^|\/)__generated__\//u;
const CODED = /^((?:ARCH|HFS)_[A-Z_]+):\s*/u;

type Placed = { readonly ruleId: string; readonly path?: string | null | undefined; readonly line?: number | undefined; readonly column?: number | undefined };
const placeOf = ({ path, line, column, ruleId }: Placed): string => `${path ?? ''}:${String(line ?? 0)}:${String(column ?? 0)}:${ruleId}`;
const sorted = <T extends Placed>(items: readonly T[]): T[] => {
  const order = new Intl.Collator().compare;
  return items.map(item => ({ item, place: placeOf(item) })).sort((a, b) => order(a.place, b.place)).map(({ item }) => item);
};

/** An error of the reading with the code its words begin with. */
const coded = (error: unknown, otherwise: string): ArchitectureError => {
  const message = error instanceof Error ? error.message : String(error);
  return { ruleId: CODED.exec(message)?.[1] ?? otherwise, message: message.replace(CODED, '') };
};
const refused = (kinds: string[], violations: readonly Finding[], error: ArchitectureError): Judgement => ({ ok: false, files: 0, kinds, violations: sorted(violations), errors: [error] });

const listed = (violations: readonly { readonly ruleId: string; readonly path?: string | null | undefined; readonly message: string }[]): Finding[] => violations.map(item => ({ ...item, path: item.path ?? null }));

const judge = ({ repositoryRoot, injectedTypeScript, paths = [], rules = TREE_RULES }: JudgeOptions): Judgement => {
  let config: ArchitectureConfig;
  try { config = loadArchitectureConfig(repositoryRoot); } catch (error) {
    return refused([], listed(checkHfsWithoutConfig(repositoryRoot).violations), coded(error, 'ARCH_CONFIG_INVALID'));
  }
  let ts: TypeScriptApi;
  try { ts = injectedTypeScript ?? loadTargetTypeScript(config.root).ts; } catch (error) {
    return refused(config.kinds, listed(checkHfsWithoutConfig(repositoryRoot).violations), coded(error, 'ARCH_COMPILER_FAILURE'));
  }
  const tree = treeReader(ts).side(config);
  const isAsked = (rel: string | null | undefined): boolean => paths.length === 0 || (typeof rel === 'string' && paths.some(item => sameOrUnder(rel, item.replace(/\/$/u, ''))));
  const errors = tree.errors.filter(item => !item.path || item.ruleId.startsWith('ARCH_TSCONFIG_') || isAsked(item.path));
  const violations = runRules(tree, rules).filter(item => isAsked(item.path) && !(tree.profile === 'fe' && GENERATED.test(item.path ?? '')));
  return { ok: violations.length === 0 && errors.length === 0, files: tree.files.size, kinds: config.kinds, violations: sorted(violations), errors: sorted(errors) };
};

export const judgeSide = (options: JudgeOptions): Judgement => withTreeCache(() => withCanonicalPaths(() => judge(options)));
