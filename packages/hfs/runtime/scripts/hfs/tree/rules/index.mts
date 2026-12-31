// index.mts - every rule of the tree.
import { DECLARED_MOLDS } from '../mold.mjs';
import type { TreeRule } from '../rule.mjs';
import { COMPOSED_RULES } from './composed.mjs';
import { COPY_RULES } from './copies.mjs';
import { DEAD_EXPORT_RULES } from './dead-exports.mjs';
import { GUARD_RULES } from './guards.mjs';
import { OWNER_RULES } from './owners.mjs';
import { STANDING_RULES } from './standing.mjs';
import { SYMBOL_RULES } from './symbols.mjs';
import { TIER_RULES } from './tiers.mjs';
import { UNUSED_SYMBOL_RULES } from './unused-symbols.mjs';

export const TREE_RULES: readonly TreeRule[] = [
  DECLARED_MOLDS, ...STANDING_RULES, ...TIER_RULES, ...OWNER_RULES, ...COMPOSED_RULES, ...DEAD_EXPORT_RULES, ...SYMBOL_RULES, ...UNUSED_SYMBOL_RULES, ...COPY_RULES, ...GUARD_RULES,
];
