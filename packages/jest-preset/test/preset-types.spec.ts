import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { require } from './preset-fixture.ts';

/** TS2345 (an argument the parameter does not accept), TS2322 (a value the type does not accept) and TS2339 (a property the type does not have). */
const EXPECTED_ARGUMENT_CODE = 2345;
const EXPECTED_NOT_ASSIGNABLE_CODE = 2322;
const EXPECTED_MISSING_MEMBER_CODE = 2339;
// The @types folder that holds the jest types this package's own install resolves (a devDependency), never a path above it.
const jestTypeRoot = (): string => path.dirname(path.dirname(require.resolve('@types/jest/package.json')));

/**
 * Compiles `fixtures` (names of fixture files beside this spec, each written to the scratch folder as `<name>.ts`) with
 * the declaration files in `declarations` (the built `dist/*.d.ts`), as an app's strict tsc would. Answers the diagnostics as `{ file, line, code }`
 * so a spec can assert an error from the compiler output itself: no directive in a fixture hides one.
 */
const compileFixtures = ({ declarations, fixtures, stubs = {} }: { declarations: string[]; fixtures: string[]; stubs?: Record<string, string> }): Array<{ file: string | null; line: number | null; code: number; text: string }> => {
  const ts: typeof import('typescript') = require('typescript');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'starci-types-'));
  try {
    for (const file of declarations) fs.copyFileSync(path.join(import.meta.dirname, '..', 'dist', file), path.join(dir, file));
    for (const [module, fixture] of Object.entries(stubs)) {
      fs.mkdirSync(path.join(dir, 'node_modules', module), { recursive: true });
      fs.writeFileSync(path.join(dir, 'node_modules', module, 'index.d.ts'), fs.readFileSync(new URL(fixture, import.meta.url), 'utf8'));
    }
    const roots = fixtures.map((name) => {
      const target = path.join(dir, `${name}.ts`);
      fs.writeFileSync(target, fs.readFileSync(new URL(`${name}.fixture`, import.meta.url), 'utf8'));
      return target;
    });
    const program = ts.createProgram(roots, {
      strict: true, noEmit: true, types: ['jest'], typeRoots: [jestTypeRoot()],
      module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.NodeNext, target: ts.ScriptTarget.ES2022,
    });
    return ts.getPreEmitDiagnostics(program).map((d) => ({
      file: d.file === undefined ? null : path.basename(d.file.fileName, '.ts'),
      line: d.file === undefined ? null : d.file.getLineAndCharacterOfPosition(d.start ?? 0).line + 1,
      code: d.code,
      text: ts.flattenDiagnosticMessageText(d.messageText, '\n'),
    }));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
};

test('the mock<T>() types replace `as unknown as`: typed jest.Mock members, assignable to T', () => {
  const problems = compileFixtures({ declarations: ['mock.d.ts'], fixtures: ['probe-mock'] });
  assert.deepEqual(problems, []);
});

test('the mock<T>() types reject a stub of the wrong shape and a member the interface does not have, as the compiler reports them', () => {
  const problems = compileFixtures({ declarations: ['mock.d.ts'], fixtures: ['probe-mock-rejected'] });
  assert.deepEqual(problems.map(({ file, line, code }) => ({ file, line, code })), [
    { file: 'probe-mock-rejected', line: 4, code: EXPECTED_ARGUMENT_CODE },
    { file: 'probe-mock-rejected', line: 5, code: EXPECTED_MISSING_MEMBER_CODE },
  ]);
});

const KIT_DECLARATIONS = ['mock.d.ts', 'entity-manager.d.ts', 'ids.d.ts', 'matchers.d.ts', 'clock.d.ts'];

test('the kit types: mockEntityManager() is assignable to EntityManager with no cast, stubs are typed, the matchers and ids type-check', () => {
  const problems = compileFixtures({ declarations: KIT_DECLARATIONS, fixtures: ['probe-kit'], stubs: { typeorm: 'typeorm-stub.fixture' } });
  assert.deepEqual(problems, []);
});

test('the kit types reject a result of the wrong type, a method the double cannot stub, a stub without the entity class and a member EntityManager does not have, as the compiler reports them', () => {
  const problems = compileFixtures({ declarations: KIT_DECLARATIONS, fixtures: ['probe-kit-rejected'], stubs: { typeorm: 'typeorm-stub.fixture' } });
  assert.deepEqual(problems.map(({ file, line, code }) => ({ file, line, code })), [
    { file: 'probe-kit-rejected', line: 4, code: EXPECTED_NOT_ASSIGNABLE_CODE },
    { file: 'probe-kit-rejected', line: 5, code: EXPECTED_NOT_ASSIGNABLE_CODE },
    { file: 'probe-kit-rejected', line: 6, code: EXPECTED_NOT_ASSIGNABLE_CODE },
    { file: 'probe-kit-rejected', line: 7, code: EXPECTED_MISSING_MEMBER_CODE },
  ]);
});
