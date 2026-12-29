// The sign-up option of a back end (hfs.json `sides.be.signUp`, contexts/code/be/api-auth/sign-up.yaml): left out or `mail`, a sign-up is confirmed by a
// mail and the managed sign-in renders as it always did; `direct`, a sign-up signs the person in and the mail doors have no file at all.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parseYaml } from '../runtime/engine/yaml.mjs';
import { loadSlotManifest, resolveRepoDeclaration } from '../runtime/scripts/hfs/slots.mjs';
import { manifestShapeProblems } from '../runtime/scripts/hfs/slot-manifest-shape.mjs';
import { requiredPathsIn } from '../runtime/scripts/hfs/slot-required.mjs';
import { render, renderTargets } from '../managed/index.mjs';
import { managedFindings } from '../managed/managed.mjs';
import { writeTargets } from '../scaffold/write-targets.mjs';
import { mkdtemp } from './helpers/tmpdir.mjs';
import { PRESETS, appOf, type AppDeclaration } from './helpers/hfs-cli-fixture.mjs';

const IDENTITY = 'be/src/modules/domain/identity/';
const AUTH = 'be/src/features/api/auth/';
const CONTROLLER = `${AUTH}transport/http/auth.controller.ts`;
const REQUEST = `${AUTH}transport/http/dto/signup.request.ts`;
const MAIL_DOORS = ['confirm', 'resend', 'forgot', 'reset'];
const MAIL_FILES = [
  ...['identity-email.log-events.ts', 'identity-email.service.spec.ts', 'identity-email.service.ts', 'persistence/entities/identity-email-token.entity.ts'].map((file) => `${IDENTITY}${file}`),
  ...MAIL_DOORS.flatMap((door) => [`${AUTH}application/${door}.command.ts`, `${AUTH}application/${door}.handler.ts`]),
  ...['forgot', 'resend', 'reset', 'token'].map((dto) => `${AUTH}transport/http/dto/${dto}.request.ts`),
].sort();
const DIRECT_FILES = ['account-credentials.port.ts', 'sign-up.service.spec.ts', 'sign-up.service.ts'].map((file) => `${IDENTITY}${file}`);

const declaring = (signUp?: string, contract = 'rest'): AppDeclaration => {
  const app = appOf({ be: { apps: [{ name: 'core', kind: 'api', contract } as { name: string; kind: string }] } });
  if (signUp !== undefined) app.sides.be.signUp = signUp;
  return app;
};
const rendered = (declaration: AppDeclaration): Map<string, string> => new Map(renderTargets(declaration, PRESETS).map((target) => [target.path, target.content]));

test('an app that leaves signUp out and one that says mail render the same files, and none of the direct sign-up', () => {
  for (const contract of ['rest', 'graphql']) {
    const silent = rendered(declaring(undefined, contract));
    assert.deepEqual([...rendered(declaring('mail', contract))], [...silent]);
    for (const file of MAIL_FILES) assert.ok(silent.has(file), file);
    for (const file of DIRECT_FILES) assert.ok(!silent.has(file), file);
  }
});

test('a direct sign-up renders no file of the mail doors, and none that names them or the mail glue', () => {
  const direct = rendered(declaring('direct'));
  const silent = rendered(declaring());
  assert.deepEqual([...silent.keys()].filter((file) => !direct.has(file)).sort(), MAIL_FILES);
  assert.deepEqual([...direct.keys()].filter((file) => !silent.has(file)).sort(), DIRECT_FILES);
  for (const [file, text] of direct) {
    if (!file.startsWith(IDENTITY) && !file.startsWith(AUTH)) continue;
    assert.doesNotMatch(text, /integrations\/mail|IdentityEmail|EmailNotConfirmed|ResetTokenInvalid|\{\{/u, file);
  }
  const controller = direct.get(CONTROLLER) ?? '';
  for (const door of MAIL_DOORS) assert.ok(!controller.includes(`@Post("${door}")`), door);
});

test('only the direct sign-up empties the profile of an account it gives back, and its web client knows no mail door', () => {
  const direct = rendered(declaring('direct'));
  const silent = rendered(declaring());
  const reclaims = (files: Map<string, string>): string[] => [...files].filter(([, text]) => text.includes('be_auth_clear_profile')).map(([file]) => file).sort();
  assert.deepEqual(reclaims(silent), []);
  assert.deepEqual(reclaims(direct), ['authenticator.service.spec.ts', 'persistence/account-doors.port.ts'].map((file) => `${IDENTITY}${file}`));
  const client = 'fe/apps/web/src/modules/auth/email-doors.ts';
  assert.match(direct.get(client) ?? '', /EmailDoorName = "signup"\n/u);
  assert.match(silent.get(client) ?? '', /EmailDoorName = "signup" \| "resend" \| "confirm" \| "forgot" \| "reset"\n/u);
});

test('the direct sign-up door documents and answers the grant of the login door, with its status and its limit', () => {
  const door = (text: string, name: string): string => new RegExp(String.raw`@Post\("${name}"\)[\s\S]*?\n    \}\n`, 'u').exec(text)?.[0] ?? '';
  const controller = rendered(declaring('direct')).get(CONTROLLER) ?? '';
  for (const name of ['login', 'signup']) {
    const text = door(controller, name);
    for (const part of ['@ApiOkResponse({ type: AccessGrantResponse })', '@HttpCode(200)', '@RateLimit(RateTier.Strict)', 'Promise<AccessGrant>', '@Res({ passthrough: true }) res: Response']) assert.ok(text.includes(part), `${name}: ${part}`);
  }
  const refusals = { ApiBadRequestResponse: 'IDENTITY_PASSWORD_INVALID', ApiConflictResponse: 'IDENTITY_EMAIL_TAKEN', ApiForbiddenResponse: 'HTTP_SECURITY_ORIGIN_REJECTED', ApiTooManyRequestsResponse: 'IDENTITY_TOO_MANY_ATTEMPTS' };
  for (const [decorator, code] of Object.entries(refusals)) assert.match(door(controller, 'signup'), new RegExp(String.raw`@${decorator}\(\{\s+type: ErrorResponse,\s+description: "[^"]*${code}`, 'u'), decorator);
  assert.equal([...(rendered(declaring('direct')).get(REQUEST) ?? '').matchAll(/@ApiProperty\(/gu)].length, 3);
  for (const file of [CONTROLLER, REQUEST]) assert.doesNotMatch(rendered(declaring('direct', 'graphql')).get(file) ?? '', /@nestjs\/swagger|@Api/u);
  assert.match(door(rendered(declaring()).get(CONTROLLER) ?? '', 'signup'), /@HttpCode\(204\)/u);
});

test('the mail files an app keeps after it takes the direct sign-up are asked to go, and so are the direct ones after it leaves it', async (t) => {
  const root = mkdtemp(t, 'starci-sign-up-');
  const codes = async (signUp: string | undefined, before: AppDeclaration) => {
    fs.rmSync(root, { recursive: true, force: true });
    fs.mkdirSync(root, { recursive: true });
    const own = renderTargets(before, PRESETS);
    const now = declaring(signUp);
    writeTargets(root, own);
    writeTargets(root, renderTargets(now, PRESETS));
    fs.writeFileSync(path.join(root, 'hfs.json'), JSON.stringify(now));
    const tracked = [...new Set([...own.map((target) => target.path), ...renderTargets(now, PRESETS).map((target) => target.path)])];
    return (await managedFindings({ repoRoot: root, tracked, presets: PRESETS })).filter((finding) => /signUp/u.test(finding.message)).map((finding) => [finding.code, finding.path]);
  };
  assert.deepEqual((await codes('direct', declaring())).sort(), MAIL_FILES.map((file) => ['HFS_MANAGED_FILE_DRIFT', file]));
  assert.deepEqual((await codes(undefined, declaring('direct'))).sort(), DIRECT_FILES.map((file) => ['HFS_MANAGED_FILE_DRIFT', file]));
  assert.deepEqual(await codes('direct', declaring('direct')), []);
});

test('the mail glue is owed by an app whose sign-up is confirmed by mail, and by no other', () => {
  const manifest = loadSlotManifest();
  const owes = (signUp?: string): boolean => {
    const repo = resolveRepoDeclaration(manifest, declaring(signUp), { side: 'be' });
    return requiredPathsIn({ repo, slots: manifest.slots.filter((slot) => slot.id === 'be.integrations.mail') } as unknown as Parameters<typeof requiredPathsIn>[0]).paths.length > 0; // reason: the reader takes a scope of these two fields only
  };
  assert.equal(owes(), true);
  assert.equal(owes('mail'), true);
  assert.equal(owes('direct'), false);
});

test('signUp takes mail or direct, on the back end alone', () => {
  const manifest = loadSlotManifest();
  assert.throws(() => resolveRepoDeclaration(manifest, declaring('none')), /sides\.be\.signUp/u);
  const front = declaring();
  front.sides.fe.signUp = 'direct';
  assert.throws(() => resolveRepoDeclaration(manifest, front), /sides\.fe\.signUp belongs to the be side/u);
});

test('a block of a template stays when its variable has a value and goes when it is empty; one left open or unknown is refused', () => {
  const text = 'a\n    // {{#on}}\n    b\n    // {{/on}}\nc\n';
  assert.equal(render(text, { on: 'yes' }), 'a\n    b\nc\n');
  assert.equal(render(text, { on: '' }), 'a\nc\n');
  assert.throws(() => render(text, {}), /on/u);
  assert.throws(() => render('a\n// {{#on}}\nb\n', { on: 'yes' }), /on/u);
});

test('a slot names the condition of files of its own path only', () => {
  const file = path.join(import.meta.dirname, '..', 'runtime', 'knowledge', 'hfs', 'slots.json');
  const problems = (change: (slot: Record<string, unknown>) => void): string[] => {
    const document = parseYaml(fs.readFileSync(file, 'utf8')); // reason: the bundled manifest is parsed JSON
    change(document.slots.find((slot: { id: string }) => slot.id === 'be.feature.auth'));
    return manifestShapeProblems(document);
  };
  assert.deepEqual(problems(() => {}), []);
  assert.match(problems((slot) => { slot.managedFilesWhen = { 'sign-up-mail': ['src/elsewhere.ts'] }; }).join('\n'), /managedFilesWhen/u);
  assert.match(problems((slot) => { slot.managedFilesWhen = { weekday: ['src/features/api/auth/index.ts'] }; }).join('\n'), /managedFilesWhen/u);
});
