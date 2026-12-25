// The delivery id of a resumed parked job (contexts/code/be/jobs/hand-back.yaml): `<jobKey>.r<n>`. BullMQ refuses a custom id with a colon, so the old `<jobKey>:r<n>` left every
// resumed job parked for good; `jobKeyOf` parses the suffix back from the end, once.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const TEMPLATE = path.join(import.meta.dirname, '..', 'templates', 'be', 'patterns', 'jobs', 'platform', 'jobs.contracts.ts.tpl');
const transpiled = ts.transpileModule(fs.readFileSync(TEMPLATE, 'utf8'), { compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 } }).outputText;
const contracts = await import(`data:text/javascript;base64,${Buffer.from(transpiled).toString('base64')}`) as {
  resumedDeliveryId: (jobKey: string, resumeCount: number) => string;
  jobKeyOf: (deliveryId: string) => string;
};

test('a resumed delivery id is <jobKey>.r<n> and holds no colon, which BullMQ refuses in a custom id', () => {
  assert.equal(contracts.resumedDeliveryId('mail-1', 3), 'mail-1.r3');
  assert.doesNotMatch(contracts.resumedDeliveryId('9f1c2f8e-3f0e-4f0e-9d0e-0b9a4f6f2a11', 1), /:/u);
});

test('the suffix parses back to the job key, from the last .r<digits>, once', () => {
  assert.equal(contracts.jobKeyOf('mail-1.r3'), 'mail-1');
  assert.equal(contracts.jobKeyOf('mail-1'), 'mail-1', 'a first delivery is its job key');
  for (const key of ['tenant.42.send', 'a.b.c', 'x.r5.y', 'mail-1-r1']) {
    assert.equal(contracts.jobKeyOf(key), key, `${key} holds no resume suffix`);
    for (const count of [1, 12]) assert.equal(contracts.jobKeyOf(contracts.resumedDeliveryId(key, count)), key, `${key} round-trips at resume ${String(count)}`);
  }
  assert.equal(contracts.jobKeyOf('a.r5.r2'), 'a.r5', 'only the last suffix is removed');
});
