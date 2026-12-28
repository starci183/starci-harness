import { moldCheck, type Mold } from './mold-core.mjs';
import { DATA_MOLDS } from './mold-core-data.mjs';
import { OWNER_MOLDS } from './mold-core-owner.mjs';
import { INJECTION_MOLDS } from './mold-core-injection.mjs';
import { APP_MOLDS } from './mold-core-app.mjs';
import { ENV_MOLDS } from './mold-core-env.mjs';
import { LAYERING_MOLDS } from './mold-core-layering.mjs';
import { MODULE_MOLDS } from './mold-core-module.mjs';

/** Every mold that moved here from the back-end canon; each is one machine check under the name of the canon rule it replaced. */
export const CORE_MOLDS: readonly Mold[] = [...MODULE_MOLDS, ...LAYERING_MOLDS, ...DATA_MOLDS, ...OWNER_MOLDS, ...INJECTION_MOLDS, ...ENV_MOLDS, ...APP_MOLDS];

export const CORE_MOLD_MACHINE: Record<string, [ReturnType<typeof moldCheck>, readonly string[]]> = Object.fromEntries(
  CORE_MOLDS.map((mold) => [mold.id, [moldCheck(mold.id, () => CORE_MOLDS), [mold.code, ...mold.also ?? []]]]),
);
