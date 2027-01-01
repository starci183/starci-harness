// hfs-threads.heavy.spec.mts - the structure pass over threads judges what it judges on one: the same findings in the same order, and a part nobody could judge ends it.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { bundledPresets } from '../managed/index.mjs';
import { managedFindings } from '../managed/managed.mjs';
import { checkRepository, checkScope, trackedFiles, type CheckFinding, type Scope } from '../runtime/scripts/hfs/check/check-structure.mjs';
import { withoutBootProof } from '../runtime/scripts/hfs/rules/be/boot-proof.mjs';
import { shareReading, SourceReading, withReading } from '../runtime/scripts/hfs/tree/source-reading.mjs';
import { shareTexts, TreeTexts, withTexts } from '../runtime/scripts/lib/tree-texts.mjs';
import { appRepo, FAKE_KEY, FILES } from '../test/helpers/structure-fixture.mjs';
import { judgeApart, partsOf, rulesThreads, type Part } from './hfs-threads.mjs';

const DEFINITION = 'be/src/modules/domain/notes/list.module-definition.ts';
const APP: Readonly<Record<string, string>> = {
  ...FILES,
  'package.json': JSON.stringify({ name: 'demo', private: true, workspaces: ['packages/*'] }),
  'be/apps/api/src/main.ts': 'void 0;\n',
  'be/apps/api/src/app.module.ts': 'export const AppModule = 1;\n',
  'fe/apps/web/src/app/page.tsx': 'export default function Page() { return null; }\n',
  // One call that gives three names is one finding, on whatever thread the file was parsed.
  [DEFINITION]: "import { defineCapabilityModule } from '@starci/nest-kit';\n\nexport const { ConfigurableModuleClass, MODULE_OPTIONS_TOKEN, OPTIONS_TYPE } = defineCapabilityModule<object>();\n",
  'be/src/modules/domain/notes/notes.service.ts': "import { rest } from '../../../nowhere';\n// eslint-disable-next-line no-console\nexport class NotesService { rest = rest; }\n",
  'fe/src/key.ts': `export const held = '${FAKE_KEY}';\n`,
  'fe/src/cross.ts': "import { notes } from '../../be/src/notes';\nexport const crossed = notes;\n",
  'packages/lib/package.json': JSON.stringify({ name: '@demo/lib', private: true }),
  'packages/lib/src/index.ts': 'export const lib = 1;\n',
};
const harness = { version: '0.0.0' };

const judged = async (t: TestContext, parts: readonly Part[]) => {
  const repoRoot = appRepo(t, APP), tracked = trackedFiles(repoRoot), presets = bundledPresets(), texts = shareTexts(repoRoot, tracked), reading = shareReading(tracked.length);
  const alone = async () => { const extraFindings = await managedFindings({ repoRoot, tracked, presets }) as CheckFinding[]; return withoutBootProof(() => checkRepository({ repoRoot, harness, extraFindings })); };
  const apart = () => withTexts(new TreeTexts(texts), () => withReading(new SourceReading(reading), async () => {
    const { root, managed, molds, scopes } = await judgeApart({ repoRoot, harness, presets, tracked, texts, reading, parts }, 2, () => withoutBootProof(() => checkScope({ repoRoot, harness, scope: 'root', tracked: [...tracked] })));
    return withoutBootProof(() => checkRepository({ repoRoot, harness, extraFindings: managed, judged: { molds, scopes: new Map<Scope, CheckFinding[]>([['root', root], ...scopes]) } }));
  }));
  return { alone, apart };
};

test('the threads judge what one thread judges', async (t) => {
  const { alone, apart } = await judged(t, partsOf(['be', 'fe']));
  const wanted = await alone(), given = await apart();
  assert.deepEqual(given, wanted);
  assert.ok(Number(given.molds?.files) >= 8, 'the molds judged the files of both sides');
  assert.equal(given.findings.filter(({ code, path }) => code === 'BE_MODULE_SHAPE' && path === DEFINITION).length, 1);
  for (const side of ['be', 'fe']) assert.ok(given.findings.some((finding) => finding.side === side), side);
});

test('a part that could not be judged ends the pass: nothing is answered for it', async (t) => {
  const { apart } = await judged(t, [...partsOf(['be', 'fe']), { is: 'scope', side: 'nowhere' as 'be' }]);
  await assert.rejects(apart());
});

test('the pass is split only where there are sides, and by what the computer has left', () => {
  assert.deepEqual(partsOf([]), []);
  assert.deepEqual(partsOf(['be', 'fe']).map((part) => (part.is === 'managed' ? part.is : `${part.is} ${part.side}`)), ['molds be', 'molds fe', 'scope be', 'scope fe', 'managed']);
  assert.equal(rulesThreads(5, 16, 16_000), 2);
  assert.equal(rulesThreads(0, 16, 16_000), 0);
  assert.equal(rulesThreads(5, 2, 16_000), 1);
  assert.equal(rulesThreads(5, 1, 16_000), 0);
  assert.equal(rulesThreads(5, 16, 900), 1);
  assert.equal(rulesThreads(5, 16, 300), 0);
});
