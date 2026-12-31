// index.mts - every rule of the tree.
import { DECLARED_MOLDS } from '../mold.mjs';
import type { TreeRule } from '../rule.mjs';
import { COMPOSE_APP_RULES } from './be-compose-app.mjs';
import { COMPOSE_CONNECTION_RULES } from './be-compose-connections.mjs';
import { COMPOSE_CONTEXT_RULES } from './be-compose-contexts.mjs';
import { COMPOSE_ERROR_RULES } from './be-compose-errors.mjs';
import { COMPOSE_JOB_RULES } from './be-compose-jobs.mjs';
import { COMPOSE_MODULE_RULES } from './be-compose-modules.mjs';
import { COMPOSE_OWNER_RULES } from './be-compose-owners.mjs';
import { COMPOSE_PATH_RULES } from './be-compose-paths.mjs';
import { CONTRACT_GUARD_RULES } from './be-contracts-guard.mjs';
import { LAYER_RULES } from './be-contracts-layers.mjs';
import { SOURCE_NAME_RULES } from './be-contracts-names.mjs';
import { PUBLIC_CONTRACT_RULES } from './be-contracts-public.mjs';
import { READONLY_RULES } from './be-contracts-readonly.mjs';
import { TEST_WORLD_RULES } from './be-contracts-world.mjs';
import { COPY_RULES } from './copies.mjs';
import { FE_CLIENT_RULES } from './fe-client.mjs';
import { FE_COMPONENT_RULES } from './fe-components.mjs';
import { FE_GRAMMAR_RULES } from './fe-grammar.mjs';
import { FE_HOOK_RULES } from './fe-hooks.mjs';
import { FE_LAYOUT_RULES } from './fe-layout.mjs';
import { FE_OWNER_RULES } from './fe-owners.mjs';
import { FE_TRANSPORT_RULES } from './fe-transport.mjs';
import { GUARD_RULES } from './guards.mjs';
import { OWNER_RULES } from './owners.mjs';
import { STANDING_RULES } from './standing.mjs';
import { SYMBOL_RULES } from './symbols.mjs';
import { TIER_RULES } from './tiers.mjs';

export const TREE_RULES: readonly TreeRule[] = [
  DECLARED_MOLDS, ...STANDING_RULES, ...TIER_RULES, ...OWNER_RULES, ...SYMBOL_RULES, ...COPY_RULES, ...GUARD_RULES,
  ...LAYER_RULES, ...SOURCE_NAME_RULES, ...PUBLIC_CONTRACT_RULES, ...READONLY_RULES, ...CONTRACT_GUARD_RULES, ...TEST_WORLD_RULES,
  ...COMPOSE_CONTEXT_RULES, ...COMPOSE_CONNECTION_RULES, ...COMPOSE_MODULE_RULES, ...COMPOSE_APP_RULES, ...COMPOSE_ERROR_RULES, ...COMPOSE_JOB_RULES, ...COMPOSE_OWNER_RULES, ...COMPOSE_PATH_RULES,
  ...FE_LAYOUT_RULES, ...FE_HOOK_RULES, ...FE_CLIENT_RULES, ...FE_COMPONENT_RULES, ...FE_OWNER_RULES, ...FE_TRANSPORT_RULES, ...FE_GRAMMAR_RULES,
];
