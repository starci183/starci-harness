// index.mts - every rule of the tree.
import { DECLARED_MOLDS } from '../mold.mjs';
import type { TreeRule } from '../rule.mjs';
import { GUARD_RULES } from './guards.mjs';

export const TREE_RULES: readonly TreeRule[] = [DECLARED_MOLDS, ...GUARD_RULES];
