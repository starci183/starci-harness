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
import { BE_CORE_APP_RULES } from './be-core-app.mjs';
import { BE_CORE_CONNECTION_RULES } from './be-core-connection.mjs';
import { BE_CORE_DATA_RULES } from './be-core-data.mjs';
import { BE_CORE_ENV_RULES } from './be-core-env.mjs';
import { BE_CORE_INJECTION_RULES } from './be-core-injection.mjs';
import { BE_CORE_INJECTOR_RULES } from './be-core-injector.mjs';
import { BE_CORE_LAYERING_RULES } from './be-core-layering.mjs';
import { BE_CORE_MODULE_RULES } from './be-core-module.mjs';
import { BE_CORE_OWNER_RULES } from './be-core-owner.mjs';
import { BE_CORE_SCHEMA_RULES } from './be-core-schema.mjs';
import { DOOR_CLASS_RULES } from './be-doors-classes.mjs';
import { DOOR_DECORATOR_RULES } from './be-doors-decorators.mjs';
import { DOOR_IMPORT_RULES } from './be-doors-imports.mjs';
import { DOOR_OWNER_RULES } from './be-doors-owners.mjs';
import { DOOR_REST_RULES } from './be-doors-rest.mjs';
import { DOOR_WEBHOOK_RULES } from './be-doors-webhooks.mjs';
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
  ...BE_CORE_APP_RULES, ...BE_CORE_CONNECTION_RULES, ...BE_CORE_DATA_RULES, ...BE_CORE_ENV_RULES, ...BE_CORE_INJECTION_RULES, ...BE_CORE_INJECTOR_RULES, ...BE_CORE_LAYERING_RULES, ...BE_CORE_MODULE_RULES, ...BE_CORE_OWNER_RULES, ...BE_CORE_SCHEMA_RULES,
  ...DOOR_CLASS_RULES, ...DOOR_DECORATOR_RULES, ...DOOR_IMPORT_RULES, ...DOOR_OWNER_RULES, ...DOOR_REST_RULES, ...DOOR_WEBHOOK_RULES,
  ...FE_LAYOUT_RULES, ...FE_HOOK_RULES, ...FE_CLIENT_RULES, ...FE_COMPONENT_RULES, ...FE_OWNER_RULES, ...FE_TRANSPORT_RULES, ...FE_GRAMMAR_RULES,
];
