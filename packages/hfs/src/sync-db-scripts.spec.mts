// proves: DB_MIGRATION_PATH
// Managed database scripts, codegen and CI drive the self-hosted PostgreSQL through `starci app db ... --db-url-env DATABASE_URL`,
// with `db/bootstrap.sql` as the managed bootstrap and the local db container running the digest-pinned StarCi PostgreSQL directly.
import test from 'node:test';
import assert from 'node:assert/strict';
import type { AppSourceFacts, RenderedTarget } from '../sync/index.mjs';
import { renderTargets } from '../sync/index.mjs';
import { bundledPresets } from '../sync/index.mjs';
import { starterDeclaration } from '../scaffold/app.mjs';

const starter = starterDeclaration('demo', undefined);
// reason: the spec renders from a source with no files, so the source facts are the minimal pair sync reads, not a full AppSourceFacts.
const targets = renderTargets(starter, bundledPresets(), { source: { files: [], read: () => '' } as unknown as AppSourceFacts });
const byPath = new Map(targets.map((target): [string, RenderedTarget] => [target.path, target]));
/** The rendered target at `file`; a spec that names an unrendered file fails here, as reading its content would. */
const targetAt = (file: string): RenderedTarget => byPath.get(file) as RenderedTarget;

test('an app has no Supabase reference in its managed files but the bootstrap', () => {
  for (const target of targets) {
    if (target.path === 'db/bootstrap.sql') continue;
    assert.equal(/supabase/i.test(String(target.content)), false, `${target.path} names Supabase`);
  }
  assert.ok(byPath.has('db/bootstrap.sql'), 'the bootstrap is managed');
  assert.equal(byPath.has('db/Dockerfile'), false, 'db/ keeps schema and data only');
});

test('the local db container runs the digest-pinned StarCi PostgreSQL directly and no workflow builds a database image', () => {
  assert.equal(targets.some((target) => target.path.startsWith('.starcistacks/images/')), false, 'sync renders no backing image folder');
  const scripts = String(targetAt('package.json').content);
  assert.equal(scripts.includes('db:image'), false);
  assert.match(scripts, /^db:create: docker create .* ghcr\.io\/starci183\/postgresql:17\.\d+-starci\.\d+@sha256:[a-f0-9]{64}$/mu);
  assert.doesNotMatch(String(targetAt('.github/workflows/images.yml').content), /images\/(?:db|storage)\/Dockerfile/u, 'the release builds the app images only');
});

test('the managed db scripts, codegen and CI drive the self-hosted database', () => {
  const scripts = String(targetAt('package.json').content);
  for (const script of ['db:push: starci app db migrate --db-url-env DATABASE_URL --execute', 'db:new: starci app db new', 'db:plan: starci app db migrate --db-url-env DATABASE_URL', 'db:dump: starci app db dump --db-url-env DATABASE_URL', 'db:lint: starci app check --gate db', 'db:start: docker start demo-dev-db']) {
    assert.ok(scripts.includes(script), script);
  }
  assert.equal(scripts.includes('db:types'), false);
  // The database deploy workflow is retired: the stack deploy backs up and migrates inside the database container.
  assert.equal(byPath.has('.github/workflows/db-deploy.yml'), false);
  assert.ok(String(targetAt('.github/workflows/stack-deploy.yml').content).includes('starci app stack deploy'));
  assert.equal(String(targetAt('.github/workflows/ci.yml').content).includes('db-types'), false);
  assert.equal(String(targetAt('scripts/codegen.mjs').content).includes('database.types'), false);
  assert.deepEqual(starter.sides.fe.reads, ['be/contracts/']);
  assert.equal((starter.sides.be.connections[0] as { provider?: string } | undefined)?.provider, 'postgres');
});
