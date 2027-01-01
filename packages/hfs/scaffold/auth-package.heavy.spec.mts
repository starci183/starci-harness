// proves: BE_AUTH_PASSPORT_OWNER
// The sign-in is the package @starci/auth: a starter depends on it and on none of the identity libraries it owns, its
// session tables are the package's migration byte for byte, its passport integration is the thin glue the slot lists, the
// identity libraries are owned by no app file and the package only by integrations/passport, and its front end uses the one client.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadSlotManifest } from '../runtime/scripts/hfs/slot/slots.mjs';
import type { LockResult } from './app.mjs';
import { bundledPresets } from '../managed/index.mjs';
import { coreFeStackPackages, scaffoldApp } from './app.mjs';
import { init } from '../runtime/scripts/api/git/init.mjs';
import { mkdtemp } from '../test/helpers/tmpdir.mjs';
import { renderRepo } from '../managed/index.mjs';
import { writeTargets } from './write-targets.mjs';
import { managedFindings } from '../managed/managed.mjs';
import { APP, PRESETS } from '../test/helpers/hfs-cli-fixture.mjs';
import { specPins } from '../test/helpers/spec-pins.mjs';

const REPOSITORY = path.resolve(import.meta.dirname, '..', '..', '..');
const AUTH_SQL = path.join(REPOSITORY, 'packages', 'auth', 'migrations', 'identity-sessions.sql');
const DOORS_SQL = path.join(REPOSITORY, 'packages', 'hfs', 'templates', 'app', 'auth-doors.sql.partial');
const PROVIDER_DOORS_SQL = path.join(REPOSITORY, 'packages', 'hfs', 'templates', 'app', 'auth-provider-doors.sql.partial');
const RECLAIM_DOOR_SQL = path.join(REPOSITORY, 'packages', 'hfs', 'templates', 'app', 'auth-reclaim-door.sql.partial');
const RECLAIM_DOOR = 'be_auth_clear_profile';
const ACCOUNT_DOORS = ['be_auth_user_by_email', 'be_auth_user_by_id', 'be_auth_user_by_google', 'be_auth_create_user', 'be_auth_link_google', 'be_auth_touch_user', 'be_auth_confirm_user', 'be_auth_set_password', 'be_auth_user_by_provider', 'be_auth_link_provider'];
const IDENTITY_LIBRARIES = ['@nestjs/passport', 'passport', 'passport-google-oauth20', 'passport-local', 'passport-oauth2', '@nestjs/jwt', 'jose', 'bcryptjs'];

const lockedOk = (root: string): LockResult => {
  fs.writeFileSync(path.join(root, 'package-lock.json'), '{}\n');
  return { ok: true };
};

const starter = (t: Parameters<typeof mkdtemp>[0]) =>
  scaffoldApp({ name: 'demo', into: mkdtemp(t, 'starci-auth-package-'), harness: { version: '1.1.0-alpha.3' }, pins: specPins({ version: '1.1.0-alpha.3' }), presets: bundledPresets(), lock: lockedOk, initGit: init }).root;

test('the starter depends on @starci/auth at its pin and on none of the identity libraries, in the root and in the web app', (t) => {
  const root = starter(t);
  const pin = specPins()['@starci/auth'];
  assert.ok(pin, 'the pins name @starci/auth');
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.equal(manifest.dependencies['@starci/auth'], pin.version);
  for (const library of [...IDENTITY_LIBRARIES, '@types/passport-google-oauth20', '@types/passport-local']) {
    assert.equal(manifest.dependencies?.[library], undefined, library);
    assert.equal(manifest.devDependencies?.[library], undefined, library);
  }
  const web = JSON.parse(fs.readFileSync(path.join(root, 'fe', 'apps', 'web', 'package.json'), 'utf8').replace(/^\uFEFF/, ''));
  assert.equal(web.dependencies['@starci/auth'], pin.version);
});

test('the baseline migration of the starter holds the package\'s session tables and the account doors byte for byte, and grants core_app nothing on schema auth', (t) => {
  const root = starter(t);
  const [baseline] = fs.readdirSync(path.join(root, 'db', 'migrations', 'core')).filter((name) => name.endsWith('_baseline.sql'));
  assert.ok(baseline);
  const text = fs.readFileSync(path.join(root, 'db', 'migrations', 'core', baseline), 'utf8');
  // The package's SQL names the role `app_be` it was written for; the starter's database `core` has the configured app role `core_app` (db-roles.mts), so the starter holds the package's text with that one name replaced.
  assert.ok(text.includes(fs.readFileSync(AUTH_SQL, 'utf8').replaceAll('app_be', 'core_app')), 'packages/auth/migrations/identity-sessions.sql is the owner of the tables');
  assert.doesNotMatch(text, /refresh_sessions/u);
  assert.ok(text.includes(fs.readFileSync(DOORS_SQL, 'utf8')), 'templates/app/auth-doors.sql.partial is the owner of the account doors');
  assert.ok(text.includes(fs.readFileSync(PROVIDER_DOORS_SQL, 'utf8')), 'templates/app/auth-provider-doors.sql.partial is the owner of the provider doors');
  assert.doesNotMatch(text, /grant [^;]* on (?:schema auth|(?:table )?auth\.)/iu, 'core_app reaches accounts through the doors only');
  for (const door of ACCOUNT_DOORS) {
    assert.match(text, new RegExp(String.raw`create function public\.${door}\([^)]*\)[^$]*security definer\s+set search_path to ''`, 'iu'), `${door} is a definer with a pinned search_path`);
    assert.match(text, new RegExp(String.raw`revoke execute on function public\.${door}\([^)]*\) from public, anon, authenticated;\s+grant execute on function public\.${door}\([^)]*\) to core_app;`, 'iu'), `${door} is executable by core_app alone`);
  }
});

test('the reclaim door of the direct sign-up is a definer core_app alone may run, listed by the canon, and no baseline of the starter holds it', (t) => {
  const text = fs.readFileSync(RECLAIM_DOOR_SQL, 'utf8');
  assert.match(text, new RegExp(String.raw`create function public\.${RECLAIM_DOOR}\([^)]*\)[^$]*security definer\s+set search_path to ''`, 'iu'));
  assert.match(text, new RegExp(String.raw`revoke execute on function public\.${RECLAIM_DOOR}\([^)]*\) from public, anon, authenticated;\s+grant execute on function public\.${RECLAIM_DOOR}\([^)]*\) to core_app;`, 'iu'));
  const listed = (loadSlotManifest().ruleParams.be?.dbFunctions ?? []).find((entry) => entry.name === `public.${RECLAIM_DOOR}`);
  assert.match(String(listed?.reason), /^domain\/identity \(sign-in, direct sign-up\)/u);
  const root = starter(t);
  const folder = path.join(root, 'db', 'migrations', 'core');
  for (const file of fs.readdirSync(folder)) assert.ok(!fs.readFileSync(path.join(folder, file), 'utf8').includes(RECLAIM_DOOR), file);
});

test('the ten account doors (eight, and the two provider doors) are the canon\'s listed database functions, so an app lists none of them in hfs.json', () => {
  const listed = Object.fromEntries((loadSlotManifest().ruleParams.be?.dbFunctions ?? []).map((entry) => [entry.name, entry.reason]));
  for (const door of ACCOUNT_DOORS) assert.match(String(listed[`public.${door}`]), /^domain\/identity \(sign-in\)/u, door);
});

test('the starter\'s passport integration is the glue the slot lists and its front end keeps one auth client', (t) => {
  const root = starter(t);
  const slot = loadSlotManifest().slots.find((entry) => entry.id === 'be.integrations.passport');
  assert.ok(slot);
  const folder = path.join(root, 'be', 'src', 'modules', 'integrations', 'passport');
  const files = fs.readdirSync(folder, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile())
    .map((entry) => path.relative(folder, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'));
  for (const required of slot.requires ?? []) assert.ok(files.includes(required), required);
  const allowed = [...(slot.allows ?? [])];
  for (const file of files.filter((name) => !name.endsWith('.spec.ts'))) {
    assert.ok(allowed.some((entry) => entry === file || (entry.endsWith('/') && file.startsWith(entry))), `${file} is admitted by the slot`);
  }
  const auth = path.join(root, 'fe', 'apps', 'web', 'src', 'modules', 'auth');
  assert.deepEqual(fs.readdirSync(auth).sort(), ['client.ts', 'contracts.ts', 'email-doors.ts', 'index.ts']);
  assert.ok(fs.readFileSync(path.join(auth, 'client.ts'), 'utf8').startsWith('// Managed by @starci/hfs (slot fe.modules.auth.client)'));
  assert.match(fs.readFileSync(path.join(auth, 'client.ts'), 'utf8'), /from "@starci\/auth\/client"/u);
  assert.ok(fs.readFileSync(path.join(auth, 'email-doors.ts'), 'utf8').startsWith('// Managed by @starci/hfs (slot fe.modules.auth.client)'));
});

test('a mailed link cut short reaches the look-up, which answers as for any link that is not one: its token has no least length', () => {
  const dto = path.resolve(import.meta.dirname, '../templates/be/auth/src/features/api/auth/transport/http/dto');
  for (const name of ['token', 'reset']) {
    const field = /@IsString\(\)\n([^]*?)\n {4}token!: string/u.exec(fs.readFileSync(path.join(dto, `${name}.request.ts`), 'utf8'))?.[1];
    assert.equal(field?.trim(), '@MaxLength(2048)', name);
  }
});

test('the identity libraries are owned by no app file, and each entry of @starci/auth by its own glue', () => {
  const owners = loadSlotManifest().ruleParams.be.infraOwners;
  for (const library of IDENTITY_LIBRARIES) assert.deepEqual(owners[library], [], library);
  assert.deepEqual(owners['@starci/auth'], ['integrations/passport']);
  assert.deepEqual(owners['@starci/auth/server'], ['integrations/passport']);
  assert.deepEqual(owners['@starci/auth/oidc'], ['integrations/keycloak']);
  assert.deepEqual(owners['@starci/auth/contracts'], ['integrations/passport', 'integrations/keycloak']);
  assert.deepEqual(owners['@starci/auth/testing'], ['integrations/passport', 'integrations/keycloak']);
});

test('only a starter with a sign-in client installs auth, data and i18n, without unused icon packages', (t) => {
  const { app } = coreFeStackPackages();
  const root = starter(t);
  const web = JSON.parse(fs.readFileSync(path.join(root, 'fe/apps/web/package.json'), 'utf8'));
  for (const name of ['@starci/auth', '@starci/next-data', '@starci/next-i18n', '@starci/heroicons']) {
    assert.ok(!app.includes(name), name);
    assert.equal(Boolean(web.dependencies[name]), name !== '@starci/heroicons', name);
  }
});

test('the sign-in glue is managed: the doors, the stores and their specs render with the starter, and an edit is drift', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-proof-auth-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const declaration = structuredClone(APP);
  
  declaration.sides.be.connections = [{ name: 'core', envPrefix: 'CORE_DB', owner: 'core', isolation: 'schema', provider: 'postgres' }];
  fs.writeFileSync(path.join(root, 'hfs.json'), JSON.stringify(declaration));
  const { targets } = await renderRepo(root, { presets: PRESETS });
  writeTargets(root, targets);
  const tracked = ['hfs.json', ...targets.map((target) => target.path)];
  const controller = 'be/src/features/api/auth/transport/http/auth.controller.ts';
  const managed = ['be/src/modules/domain/identity/persistence/account-doors.port.ts', 'be/src/modules/domain/identity/identity-sign-in.log-events.ts', 'be/src/modules/domain/identity/session-store.service.ts', 'be/src/modules/domain/identity/account-directory.service.ts', 'be/src/modules/domain/identity/rate-counter.service.ts',
    'be/src/modules/domain/identity/authenticator.service.ts', 'be/src/modules/domain/identity/sign-in.service.ts', 'be/src/modules/domain/identity/sign-in.service.spec.ts', 'be/src/tests/fixtures/builders/identity.builder.ts', controller];
  for (const file of managed) assert.ok(tracked.includes(file), file);
  const identity = tracked.filter((file) => file.startsWith('be/src/modules/domain/identity/persistence/'));
  assert.deepEqual(identity.filter((file) => /auth-(?:user|identity)\.entity/u.test(file)), [], 'no entity maps auth.users or auth.identities');
  for (const file of identity) assert.doesNotMatch(fs.readFileSync(path.join(root, file), 'utf8'), /schema: "auth"/u, file);
  // The cookie session itself (login, an authenticated request, refresh with rotation, reuse of the old token rejected, logout) runs in the package's own spec over its in-memory stores.
  assert.match(fs.readFileSync(path.join(REPOSITORY, 'packages/auth/src/server/auth.module.spec.ts'), 'utf8'), /login, an authenticated request, refresh with rotation, reuse of the old refresh token rejected, and logout/u);
  for (const door of ['login', 'refresh', 'session', 'logout', 'google', 'google/callback', 'github', 'github/callback', 'jwks']) assert.ok(fs.readFileSync(path.join(root, controller), 'utf8').includes(`("${door}")`), door);
  const input = { repoRoot: root, tracked, presets: PRESETS };
  assert.deepEqual((await managedFindings(input)).map((finding) => finding.code), []);
  const rendered = fs.readFileSync(path.join(root, controller), 'utf8');
  fs.writeFileSync(path.join(root, controller), `${rendered}// edited\n`);
  assert.deepEqual((await managedFindings(input)).map((finding) => [finding.code, finding.path]), [['HFS_MANAGED_FILE_DRIFT', controller]]);
  fs.writeFileSync(path.join(root, controller), rendered);
  assert.deepEqual((await managedFindings(input)).map((finding) => finding.code), []);
});
