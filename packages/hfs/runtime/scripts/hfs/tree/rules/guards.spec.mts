import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judged, said } from '../../../../../test/helpers/tree-fixture.mjs';
import { GUARD_RULES } from './guards.mjs';

const HEAD = "import { Inject, type CanActivate } from '@nestjs/common';\nimport { TokenGuard } from './token.guard';\nimport type { Clock } from './clock';\n";
const dir = 'src/modules/platform/auth';

test('a guard takes no other guard, by type or by token', (t) => {
  assert.deepEqual(said(judged(t, GUARD_RULES, { files: {
    [`${dir}/a.guard.ts`]: `${HEAD}export class AGuard { constructor(private readonly token: TokenGuard) {} }\n`,
    [`${dir}/b.guard.ts`]: `${HEAD}export class Session implements CanActivate { constructor(@Inject(TokenGuard) private readonly token: unknown, readonly other: Clock | CanActivate) {} }\n`,
  } })), [`BE_DEFAULT_DENY ${dir}/a.guard.ts:4`, `BE_DEFAULT_DENY ${dir}/b.guard.ts:4`, `BE_DEFAULT_DENY ${dir}/b.guard.ts:4`]);
});

test('a guard may take anything else, and what is no guard may take a guard', (t) => {
  assert.deepEqual(said(judged(t, GUARD_RULES, { files: {
    [`${dir}/a.guard.ts`]: `${HEAD}export class AGuard { constructor(private readonly clock: Clock) {} }\n`,
    [`${dir}/chain.ts`]: `${HEAD}export class Chain { constructor(private readonly token: TokenGuard) {} }\n`,
  } })), []);
});
