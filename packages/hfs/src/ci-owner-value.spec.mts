import test from 'node:test';
import assert from 'node:assert/strict';
import { setVariable, syncVariables } from '../ci/vars.mjs';
import { verifyCi } from '../ci/verify.mjs';
import { declaredEntry } from '../ci/secret.mjs';
import type { CiOptions, Gh, StdinSource } from '../ci/github.mjs';
import type { ValidCiDeclaration } from '../runtime/scripts/hfs/ci-declaration.mjs';
import { isValidCiDeclaration, readCiDeclaration } from '../runtime/scripts/hfs/ci-declaration.mjs';

const owner = { name: 'VPS_USER', scope: 'environment', environment: 'prod/app', ownerValue: true };
const literal = { name: 'PUBLIC_HOST', scope: 'repository', value: 'https://example.invalid' };
const declarationOf = (...vars: unknown[]) => readCiDeclaration({ ci: { vars } });

const transport = (environment: string) => ({ name: 'SOPS_AGE_KEY', scope: 'environment', environment });
const staging = transport('staging/app'), live = transport('prod/app');
test('the transport key resolves by unit in either declaration order', () => {
  for (const secrets of [[staging, live], [live, staging]]) {
    const ci = readCiDeclaration({ ci: { secrets } });
    assert.ok(isValidCiDeclaration(ci));
    for (const { environment } of secrets) assert.equal(declaredEntry(ci.secrets, live.name, { env: environment }).environment, environment);
    for (const request of [{}, { env: 'prod/other' }, { env: live.environment, dependabot: true }]) {
      assert.throws(() => declaredEntry(ci.secrets, live.name, request), /CI_SCOPE_MISMATCH/);
    }
  }
});
test('a repeated unit, malformed unit, repository shadow, or second CI class still fails', () => {
  const repository = { name: live.name, scope: 'repository' };
  for (const ci of [
    { secrets: [staging, live, staging] }, { secrets: [staging, transport('prod')] },
    { secrets: [staging, live, repository] }, { secrets: [repository, staging, live] },
    { secrets: [staging, live], vars: [{ ...repository, value: 'never' }] },
    { secrets: [staging, live], dependabot: { secrets: [repository] } },
    { secrets: [staging, live].map(unit => ({ ...unit, name: 'OTHER_KEY' })) },
  ]) assert.ok(readCiDeclaration({ ci }).problems.length > 0);
});

/** The fake GitHub seam records writes and repository lookups without invoking any child process. */
function harness(declaration: ReturnType<typeof declarationOf>, options: CiOptions = {}) {
  const calls: Parameters<Gh['run']>[] = [], lookups: (string | undefined)[] = [], output: string[] = [];
  // reason: only the specs that verify install gh.json, so the seam starts as the two members the others call.
  const gh = {
    repository: (repo?: string) => { lookups.push(repo); return 'example/app'; },
    run: (...args: Parameters<Gh['run']>) => calls.push(args),
  } as unknown as Gh;
  // reason: every declaration passed here is one without problems, which is what the CI verbs take.
  return { declaration: declaration as ValidCiDeclaration, options, gh, calls, lookups, output, stdout: (text: string) => output.push(text) };
}

test('sync skips owner values and executes the remaining public plan', () => {
  const context = harness(declarationOf(owner, literal), { execute: true });
  assert.equal(syncVariables(context), 0);
  assert.deepEqual(context.calls, [[['variable', 'set', 'PUBLIC_HOST', '--body', literal.value, '--repo', 'example/app']]]);
  assert.match(context.output[0] as string, /^skip variable VPS_USER \(environment:prod-app\): owner-supplied value; the owner runs starci app ci var set VPS_USER \[--env ENV\] --execute with the value on stdin\n$/);
  assert.equal(context.output[1], 'set variable PUBLIC_HOST (repository)\n');
});

test('dry sync stays offline and owner-only execution does not look up GitHub', () => {
  const dry = harness(declarationOf(owner, literal));
  assert.equal(syncVariables(dry), 0);
  assert.equal(dry.output[1], 'would set variable PUBLIC_HOST (repository)\n');
  assert.deepEqual(dry.calls, []);
  assert.deepEqual(dry.lookups, []);
  const only = harness(declarationOf(owner), { execute: true });
  assert.equal(syncVariables(only), 0);
  assert.deepEqual(only.calls, []);
  assert.deepEqual(only.lookups, []);
});

test('owner set reads async stdin once and passes the body without echoing it', async () => {
  const context = harness(declarationOf(owner), { env: 'prod/app', execute: true });
  let reads = 0;
  const body = 'synthetic-owner-input';
  assert.equal(await setVariable({ ...context, name: owner.name, stdin: async () => { reads += 1; return `${body}\r\n`; } }), 0);
  assert.equal(reads, 1);
  assert.deepEqual(context.calls, [[['variable', 'set', owner.name, '--body', body, '--env', 'prod-app', '--repo', 'example/app']]]);
  assert.equal(context.output.join(''), 'set variable VPS_USER (environment:prod-app)\n');
  assert.ok(!context.output.join('').includes(body));
});

test('owner set refuses argv and empty input before GitHub access', async () => {
  const context = harness(declarationOf(owner), { env: 'prod/app', value: 'synthetic-argv', execute: true });
  let reads = 0;
  await assert.rejects(setVariable({ ...context, name: owner.name, stdin: () => { reads += 1; return 'unused'; } }), { code: 'CI_VALUE_ARGV', message: 'CI_VALUE_ARGV: an owner-supplied variable takes its value on stdin' });
  assert.equal(reads, 0);
  // reason: null is a deliberately malformed stdin source the verb must refuse as empty.
  for (const stdin of ['', '\n', '\r\n', null] as unknown as StdinSource[]) {
    await assert.rejects(setVariable({ ...context, options: { env: 'prod/app', execute: true }, name: owner.name, stdin }), { code: 'CI_VALUE_EMPTY' });
  }
  assert.deepEqual(context.calls, []);
  assert.deepEqual(context.lookups, []);
  assert.deepEqual(context.output, []);
});

test('owner input strips only one newline and literal vars retain argv agreement', async () => {
  const context = harness(declarationOf(owner), { env: 'prod/app', execute: true });
  await setVariable({ ...context, name: owner.name, stdin: 'synthetic\n\n' });
  assert.equal((context.calls[0] as Parameters<Gh['run']>)[0][4], 'synthetic\n');
  const publicContext = harness(declarationOf(literal), { value: literal.value, execute: true });
  assert.equal(await setVariable({ ...publicContext, name: literal.name, stdin: undefined }), 0);
  await assert.rejects(setVariable({ ...publicContext, name: literal.name, stdin: undefined, options: { value: 'different', execute: true } }), { code: 'CI_VAR_DRIFT' });
});

test('declarations normalize ownerValue and refuse both or neither source', () => {
  const declaration = declarationOf(owner, literal);
  assert.deepEqual(declaration.problems, []);
  assert.equal(declaration.vars[0]?.ownerValue, true);
  assert.equal(declaration.vars[0]?.value, undefined);
  assert.equal(declaration.vars[1]?.ownerValue, false);
  for (const ownerValue of [true, false]) {
    assert.deepEqual(declarationOf({ ...literal, ownerValue }).problems, [{ code: 'CI_DECLARATION_INVALID', at: 'ci.vars[0]', message: 'a variable has either a value or ownerValue' }]);
  }
  for (const entry of [{ name: 'PUBLIC_HOST', scope: 'repository' }, { name: 'PUBLIC_HOST', scope: 'repository', ownerValue: false }]) {
    assert.deepEqual(declarationOf(entry).problems, [{ code: 'CI_DECLARATION_INVALID', at: 'ci.vars[0]', message: 'a variable needs a value or ownerValue: true' }]);
  }
});

test('verification checks owner variable presence without comparing its body', () => {
  const context = harness(declarationOf(owner));
  context.gh.json = (args: string[]) => args[0] === 'variable' && args.includes('prod-app') ? [{ name: owner.name, value: 'synthetic-live-value' }] : [];
  assert.equal(verifyCi({ ...context, sealed: [] }), 0);
  assert.equal(context.output.join(''), 'CI verification passed\n');
  context.gh.json = () => [];
  context.output.length = 0;
  assert.equal(verifyCi({ ...context, sealed: [] }), 1);
  assert.equal(context.output.join(''), 'CI_VAR_MISSING: VPS_USER (environment:prod-app)\n');
});
