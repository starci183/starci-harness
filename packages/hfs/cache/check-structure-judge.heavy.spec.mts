// The rules of the structure step run in a process of their own (cache/structure-judge.mts): what they find, what they report and the records they write are those of the same rules
// in this process, and an error of the rules is the error of the step. check-structure-judge-child holds what the child is and what it is handed.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { judgeStructure, HFS_FOLDER, type JudgeInput } from './hfs-family.mjs';
import { sideAnswers, type SideAnswerEntry } from './side-analysis.mjs';
import { judgeStructureApart } from './structure-judge.mjs';
import { appRepo, FILES } from '../test/helpers/check-cache-structure-support.mjs';
import { passWith, type Judge } from '../test/helpers/structure-rest-judge.mjs';

/** Plain data, as a record file or the printed result holds it, without the time a pass took. */
const plain = (value: unknown): unknown => JSON.parse(JSON.stringify(value), (key, held: unknown) => (key === 'seconds' ? undefined : held));

/** An app with a finding of the rules, one of the machine and a secret. */
const FAULTY = {
  ...FILES,
  'fe/src/action.ts': "'use server';\n\nexport const act = async (): Promise<null> => null;\n",
  'be/.env.production': 'DATABASE_PASSWORD=hunter2hunter2\n',
};

test('the rules judged apart answer, report and record what they do in this process, on an empty cache and on a filled one', async (t) => {
  const [here, apart] = [appRepo(t, FAULTY), appRepo(t, FAULTY)];
  for (const round of ['no cache', 'cache held']) {
    // two apps of their own, so the two passes run side by side
    const [one, other] = await Promise.all([passWith(here, judgeStructure), passWith(apart, judgeStructureApart)]);
    // The two apps differ in the name of their folder alone, which a path and the README rule name.
    const asHere = (value: unknown): unknown => plain(JSON.parse(JSON.stringify(value).replaceAll(path.basename(apart), path.basename(here))));
    assert.ok(one.pass.result.findings.length > 0, `${round}: the fixture has findings`);
    assert.deepEqual(asHere(other.pass), plain(one.pass), `${round}: the same answer, its findings in the same order`);
    assert.deepEqual(asHere(other.records), plain(one.records), `${round}: the same records`);
    assert.deepEqual(asHere(other.reports), plain(one.reports), `${round}: the same reports`);
  }
});

/** `judge` with the analyses answering `answers`. */
const answering = (judge: Judge, answers: readonly SideAnswerEntry[]): Judge => (session, input, analyses) => judge(session, input, { ...analyses, answers: sideAnswers(answers) });

test('what lint reports itself is left out of the answer of the child too, and stays in the record', async (t) => {
  const root = appRepo(t);
  const clean = { ok: true, files: 1, kinds: [], violations: [], errors: [] };
  const violations = ['BE_JWT_ALG_PINNED', 'BE_ERROR_HOME'].map((ruleId) => ({ ruleId, path: 'src/notes.ts', message: ruleId }));
  const judge = answering(judgeStructureApart, [['machine be', { value: { ...clean, ok: false, violations } }], ['machine fe', { value: clean }], ['unused-symbol be', { value: [] }], ['unused-symbol fe', { value: [] }]]);
  const found = async (nativeLint?: JudgeInput['nativeLint']): Promise<string[]> => {
    const { pass, records } = await passWith(root, judge, { nativeLint });
    const record = records[HFS_FOLDER]?.find((one) => one.step === 'machine' && one.path === 'be');
    assert.deepEqual(record?.findings.map((finding) => finding.rule).sort(), ['BE_ERROR_HOME', 'BE_JWT_ALG_PINNED'], 'the record holds every violation');
    return pass.result.findings.map((finding) => finding.code).filter((code) => violations.some((violation) => violation.ruleId === code)).sort();
  };
  assert.deepEqual(await found(new Map([['be', new Set(['src/notes.ts'])]])), ['BE_ERROR_HOME'], 'lint judged the file and reports the rule it owns');
  assert.deepEqual(await found(new Map([['be', new Set(['src/other.ts'])]])), ['BE_ERROR_HOME', 'BE_JWT_ALG_PINNED'], 'lint did not judge the file');
  assert.deepEqual(await found(), ['BE_ERROR_HOME', 'BE_JWT_ALG_PINNED'], 'no lint judged anything');
});

test('an error the rules throw in the child is the error of the step', async (t) => {
  const root = appRepo(t);
  const thrown = async (judge: Judge): Promise<string> => passWith(root, answering(judge, [['machine be', { error: 'the machine broke' }]])).then(() => 'none', (error: Error) => error.message);
  const here = await thrown(judgeStructure);
  assert.notEqual(here, 'none');
  assert.equal(await thrown(judgeStructureApart), here);
});
