// proves: BE_APP_BOOT_PROOF_MISSING
// The skeleton's wiring proof hands the compiled root a double of each data source. The database module of the same skeleton reads that double when it
// builds the entity manager, so a double that lacks what it reads makes `starci app ci boot` red in every new app.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';

const SKELETON = new URL('../templates/be/skeleton/src/', import.meta.url);
type Factory = { useFactory: (source: unknown) => unknown };
type Proof = { overrides: ReadonlyArray<{ token: unknown; value: unknown }> };

/** Loads one skeleton file as CommonJS; every module it imports is the one `modules` holds. */
function load(file: string, modules: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const source = fs.readFileSync(new URL(file, SKELETON), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, experimentalDecorators: true } });
  const exports: Record<string, unknown> = {};
  new Function('exports', 'require', compiled.outputText)(exports, (name: string) => {
    assert.ok(name in modules, `${file} imports ${name}, which this spec does not stand in for`);
    return modules[name];
  });
  return exports;
}

/** The entity-manager factory of the skeleton's DatabaseModule, with the real pool guard. */
function managerFactory(): Factory {
  const token = Symbol('core-manager');
  const { DatabaseModule } = load('modules/platform/database/database.module.ts', {
    '@nestjs/common': { Module: () => (target: unknown) => target },
    '@nestjs/typeorm': { TypeOrmModule: { forRoot: () => ({}) }, getDataSourceToken: () => 'source' },
    './pool-guard.policy': load('modules/platform/database/pool-guard.policy.ts', {}),
    './database-probe.service': { DatabaseProbeService: class {} },
    './database.port': { DATABASE_OPTIONS: Symbol('options') },
    './database.module-definition': { ConfigurableModuleClass: class { static register() { return { module: this }; } }, OPTIONS_TYPE: {} },
    './database.decorators': { DATABASE_PROBE: Symbol('probe'), ENTITY_MANAGER_TOKENS: { core: token } },
  }) as { DatabaseModule: { register: (options: unknown) => { providers: Array<Factory & { provide: unknown }> } } };
  const provider = DatabaseModule.register({ connections: [{ name: 'core', url: { reveal: () => '' }, entities: [] }] }).providers.find((entry) => entry.provide === token);
  assert.ok(provider);
  return provider;
}

for (const app of ['api', 'cli']) {
  test(`the data source double of the ${app} wiring proof is one the database module can read`, () => {
    const { buildWiringProof } = load(`tests/fixtures/builders/${app}.builder.ts`, {
      '@modules/platform/config': { Secret: class {} },
      '@modules/platform/database': { dataSourceToken: (name: string) => `source:${name}` },
      '@modules/domain/identity': { ACCESS_TOKEN_VERIFIER: 'access' },
      '@modules/integrations/passport': { OWN_TOKEN_VERIFIER: 'own' },
      '@modules/integrations/object-storage': { OBJECT_STORAGE: 'storage' },
    }) as { buildWiringProof: () => Proof };
    const double = buildWiringProof().overrides.find((override) => override.token === 'source:core')?.value;
    assert.ok(double);
    assert.equal(managerFactory().useFactory(double), (double as { manager: unknown }).manager);
  });
}
