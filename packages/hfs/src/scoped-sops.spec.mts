// R451 public metadata fixtures, constructed from non-secret public byte patterns.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import { stringifyYaml } from '../runtime/engine/yaml.mjs';
import { sopsRecipientFindings } from '../runtime/scripts/hfs/rules/sops-recipients.mjs';
import { configuredRecipients, policyCreationRules, type SopsRule } from '../runtime/scripts/hfs/secret-init.mjs';
import { expectedRecipients, firstRuleFor, recipientPolicyOf, transportMember, type CreationRule } from '../runtime/scripts/lib/sops-recipients.mjs';
import { scopedSealRecipients, transportRule } from '../runtime/scripts/lib/sops-scoped.mjs';

const STAGING = 'age1qnxevlj9ct73yh2asrkfu0z4gmwp586dqnxevlj9ct73yh2asrkqfce4ck';
const PROD = 'age1n8m0rhtln8m0rhtln8m0rhtln8m0rhtln8m0rhtln8m0rhtln8mqr4t3cj';
const OLD = 'age1xms960yewrcdzhvpktq42l5f7ngaj8u3xms960yewrcdzhvpktqqs7rw8h';
const HOST = 'age1e09m38anfl4tphdre09m38anfl4tphdre09m38anfl4tphdre09qadjpsh';
const BACKUP = 'age1vr63glkdymjfqhw9un2pc0xa5tzes874vr63glkdymjfqhw9un2q2twlew';
const DEV = 'age1lh08lh08lh08lh08lh08lh08lh08lh08lh08lh08lh08lh08lh0qrgkafg';

const grants = { 'prod/app': PROD, 'staging/app': STAGING };
const policyDoc = {
  schema: 'starci/sops-recipients', enforce: false, harness: DEV,
  servers: { shared: { server: HOST, backup: BACKUP, enforce: false } },
  apps: { shop: { ciByUnit: grants } },
  environments: { dev: ['harness'] }, otherwise: ['server', 'backup', 'ci'],
};
const policy = recipientPolicyOf(policyDoc);
const deployed = { deploy: { remote: { serverRecipient: HOST } } };
const stackDoc = { environments: { 'dev/app': {}, 'prod/app': deployed, 'staging/app': deployed, 'prod/jobs': deployed } };
const transport = transportMember('prod/app');
const db = transport.replace('vps-ci', 'db');
const regular = [HOST, BACKUP];
const expected = [...regular, PROD];

function project(t: TestContext): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'r451-scoped-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, '.starcistacks'));
  fs.writeFileSync(path.join(dir, 'hfs.json'), JSON.stringify({ project: 'shop' }));
  fs.writeFileSync(path.join(dir, '.starcistacks', 'application-stacks.yaml'), stringifyYaml(stackDoc));
  return dir;
}

function member(file: string, keys: readonly string[], other: Record<string, unknown> = {}) {
  const age = keys.map((recipient) => ({ recipient, enc: '-----BEGIN AGE ENCRYPTED FILE-----\nfixture\n-----END AGE ENCRYPTED FILE-----\n' }));
  return { file, text: stringifyYaml({ DEMO: 'ENC[AES256_GCM,data:x]', sops: { age, ...other } }) };
}

function judge(rules: readonly CreationRule[], members: { file: string; text: string | null }[] = []) {
  return sopsRecipientFindings({ app: 'shop', rules, stackDoc, policy, members });
}

test('ciByUnit is a closed, explicit, unique set of deployed-unit grants', () => {
  const one = (key: unknown) => ({ ciByUnit: { 'prod/app': key } });
  for (const shop of [
    {}, { ciByUnit: [] }, { ciByUnit: {} }, { ciByUnit: null },
    { ci: OLD, ciByUnit: grants }, { ci: null, ciByUnit: grants }, { ciByUnit: grants, extra: true },
    ...['dev/app', 'prod', 'prod/*', 'stage/app', 'prod/app/other', 'prod/secrets'].map((unit) => ({ ciByUnit: { [unit]: PROD } })),
    one('age1invalid'), one(PROD.slice(0, -1) + (PROD.endsWith('q') ? 'p' : 'q')), one(null), one([PROD]),
    one(HOST), one(BACKUP), one(DEV), { ciByUnit: { 'prod/app': PROD, 'staging/app': PROD } },
  ]) assert.throws(() => recipientPolicyOf({ ...policyDoc, apps: { shop } }));
  for (const other of [one(PROD), { ci: PROD }]) assert.throws(() => recipientPolicyOf({ ...policyDoc, apps: { ...policyDoc.apps, other } }));
  for (const otherwise of [['server', 'ci'], ['harness', 'server', 'backup', 'ci'], ['server', 'backup'], ['server', 'server', 'backup', 'ci']])
    assert.throws(() => recipientPolicyOf({ ...policyDoc, otherwise }));
  assert.throws(() => recipientPolicyOf({ ...policyDoc, environments: { dev: ['harness', 'ci'] } }));
  assert.throws(() => recipientPolicyOf({ ...policyDoc, schema: 'other' }));
});

test('the exact transport of the exact project and unit is the only scoped CI grant', () => {
  const resolve = (unit: string, file: string, app = 'shop') => expectedRecipients(policy, unit, HOST, app, file).recipients;
  assert.deepEqual(resolve('prod/app', transport), expected);
  assert.deepEqual(resolve('staging/app', transportMember('staging/app')), [...regular, STAGING]);
  assert.deepEqual(resolve('dev/app', transportMember('dev/app')), [DEV]);
  assert.deepEqual(resolve('prod/jobs', transportMember('prod/jobs')), regular);
  assert.deepEqual(resolve('prod/app', transport, 'another'), regular);
  for (const file of [transportMember('staging/app'), db, transport.replace('vps-ci', 'vps-ci-extra'), transport.slice(0, -5), 'nested/' + transport])
    assert.deepEqual(resolve('prod/app', file), regular);
});

test('initialization writes the exact transport before the default and is idempotent', (t) => {
  const dir = project(t);
  const made = policyCreationRules(dir, [], policy);
  assert.equal(made.rules.length, 6);
  assert.deepEqual(judge(made.rules), []);
  fs.writeFileSync(path.join(dir, '.sops.yaml'), stringifyYaml({ creation_rules: made.rules }));
  for (const unit of Object.keys(grants)) {
    const file = transportMember(unit);
    const index = firstRuleFor(made.rules, file);
    assert.equal(made.rules[index]?.path_regex, transportRule(unit));
    assert.equal(firstRuleFor(made.rules, file.replaceAll('/', '\\')), index);
    assert.equal(firstRuleFor(made.rules, file.replace('vps-ci', 'db')), index + 1);
  }
  assert.deepEqual(configuredRecipients(dir, path.join(dir, transport)), expected);
  assert.deepEqual(scopedSealRecipients(dir, path.join(dir, db), [], policy), regular);
  assert.deepEqual(scopedSealRecipients(dir, path.join(dir, transport), expected, policy), expected);
  assert.throws(() => scopedSealRecipients(dir, path.join(dir, db), expected, policy));
  assert.throws(() => scopedSealRecipients(dir, path.join(dir, transport), [...regular, OLD], policy));
  const kept = policyCreationRules(dir, made.rules, policy);
  assert.deepEqual(kept.written, []);
  assert.deepEqual(kept.rules, made.rules);
  const incomplete = made.rules.filter((rule) => rule.path_regex !== transportRule('prod/app'));
  assert.deepEqual(policyCreationRules(dir, incomplete, policy).rules, made.rules);
  fs.writeFileSync(path.join(dir, '.sops.yaml'), stringifyYaml({ creation_rules: incomplete }));
  assert.throws(() => scopedSealRecipients(dir, path.join(dir, transport), [], policy));
});

test('malformed or shadowed rules are blocking on scoped projects even if the server is report-only', (t) => {
  const dir = project(t);
  const { rules } = policyCreationRules(dir, [], policy);
  const index = firstRuleFor(rules, transport);
  const exact = rules[index]!;
  const broad = rules[index + 1]!;
  const altered = (at: number, change: SopsRule) => rules.map((rule, i) => i === at ? { ...rule, ...change } : rule);
  for (const wrong of [
    rules.slice().reverse(), rules.filter((_, i) => i !== index), [...rules, exact],
    altered(index, { path_regex: transportRule('prod/app').slice(1) }), altered(index, { age: [...regular, STAGING].join(',') }),
    altered(index + 1, { age: [...regular, OLD].join(',') }), altered(index, { age: [...expected, PROD].join(',') }),
    altered(index, { pgp: 'extra' }), [{ age: broad.age }, ...rules], [...rules, { path_regex: '.*', age: OLD }],
  ]) {
    assert.ok(judge(wrong).some(({ level, code }) => level === 'error' && code === 'HFS_SOPS_RECIPIENTS'));
  }
  assert.throws(() => policyCreationRules(dir, altered(index + 1, { age: [...regular, OLD].join(',') }), policy));
  const unbound = recipientPolicyOf({ ...policyDoc, apps: { shop: { ciByUnit: { 'prod/undeclared': PROD } } } });
  assert.throws(() => policyCreationRules(dir, [], unbound), /declared deployed units/u);
});

test('actual envelopes must carry server and backup with no stale project, other unit, other member or duplicate grant', (t) => {
  const { rules } = policyCreationRules(project(t), [], policy);
  assert.deepEqual(judge(rules, [member(transport, expected), member(db, regular), member(transportMember('staging/app'), [...regular, STAGING])]), []);
  for (const wrong of [
    member(transport, [...regular, OLD]), member(transport, [...regular, STAGING]), member(transport, regular),
    member(transport, [HOST, PROD]), member(transport, [BACKUP, PROD]), member(db, expected), member(db, [...regular, OLD]),
    member(transport, [...expected, PROD]), member(db, regular, { pgp: ['extra'] }), member(db, regular, { key_groups: [] }),
    member(db, regular, { unknown_provider: ['extra'] }),
    member(transportMember('prod/other'), regular), { file: transport, text: null }, { file: transport, text: 'invalid' },
  ]) assert.ok(judge(rules, [wrong]).some(({ level, code }) => level === 'error' && code === 'HFS_SOPS_MEMBER_RECIPIENTS'));
});
