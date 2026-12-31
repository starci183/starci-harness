// be-core-data.spec.mts - each demand on entities and on who receives a connection: a file that keeps it and one that breaks it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judged, said } from '../../../../../../../test/helpers/tree-fixture.mjs';
import { BE_CORE_DATA_RULES } from './be-core-data.mjs';

const declaration = { connections: [{ name: 'core', envPrefix: 'CORE_DB', owner: 'core', isolation: 'database' }] };
const orm = "import { EntityManager, DataSource, Repository } from 'typeorm';\n";
const inject = "import { InjectEntityManagerOf } from '@modules/platform/database';\nimport { InjectRepository, TypeOrmModule } from '@nestjs/typeorm';\n";
const DIR = 'src/modules/domain/orders';

test('an EntityManager is injected by the named injector, in a file that may reach the database', (t) => {
  const found = judged(t, BE_CORE_DATA_RULES, { declaration, files: {
    [`${DIR}/right.service.ts`]: `${orm}${inject}export class Right { constructor(@InjectEntityManagerOf('core') private readonly em: EntityManager) {} }\n`,
    [`${DIR}/wrong.service.ts`]: `${orm}${inject}export class Wrong {\n  constructor(private readonly em: EntityManager,\n    @InjectEntityManagerOf('other') readonly x: EntityManager) {}\n  readonly own: EntityManager;\n}\n`,
    [`${DIR}/orders.policy.ts`]: `${orm}${inject}export class Policy { constructor(@InjectEntityManagerOf('core') readonly em: EntityManager) {} }\n`,
  } });
  assert.deepEqual(said(found), [
    `BE_UNNAMED_DATA_ACCESS ${DIR}/orders.policy.ts:4`,
    `BE_UNNAMED_DATA_ACCESS ${DIR}/wrong.service.ts:5`, `BE_UNNAMED_DATA_ACCESS ${DIR}/wrong.service.ts:7`,
  ]);
});

test('a connection is held, written and provided only by the platform database, the cli and the test world', (t) => {
  const wrapper = 'export class Store {\n  get source(): DataSource { return null as never; }\n}\n';
  const found = judged(t, BE_CORE_DATA_RULES, { declaration, files: {
    'src/modules/platform/database/database.service.ts': `${orm}${wrapper}export class Own { constructor(readonly source: DataSource, readonly store: Store) {} }\n`,
    [`${DIR}/store.ts`]: `${orm}${wrapper}`,
    [`${DIR}/right.service.ts`]: "export class Right { constructor(readonly name: string) {} }\nexport const providers = [{ provide: 'A', useValue: 'a' }];\n",
    [`${DIR}/wrong.service.ts`]: `${orm}import { Store } from './store';\nexport class Wrong {\n  constructor(readonly store: Store,\n    readonly source: DataSource) {}\n  open(): Promise<DataSource> { return null as never; }\n}\nconst built = new DataSource({});\nexport const providers = [{ provide: 'A', useValue: built },\n  { provide: 'B', useFactory: (): DataSource => built }];\n`,
  } });
  // `store.ts` itself writes the type it hands out
  assert.deepEqual(said(found), [
    `BE_UNNAMED_DATA_ACCESS ${DIR}/store.ts:3`,
    ...[4, 5, 6, 9, 10, 10].map(line => `BE_UNNAMED_DATA_ACCESS ${DIR}/wrong.service.ts:${line}`),
  ].sort());
});

test('no repository is injected, written or registered, and every entity names its table', (t) => {
  const found = judged(t, BE_CORE_DATA_RULES, { declaration, files: {
    [`${DIR}/right.service.ts`]: "import { Entity } from 'typeorm';\n@Entity('plan')\nexport class A {}\n@Entity({ name: `plan_item` })\nexport class B {}\n",
    [`${DIR}/wrong.service.ts`]: `${orm}${inject}import { Entity } from 'typeorm';\nexport class Wrong {\n  constructor(@InjectRepository(Wrong) readonly a: Repository<object>) {}\n  list(): Repository<object>[] { return []; }\n}\nexport const imports = [TypeOrmModule.forFeature([])];\n@Entity()\nexport class Unnamed {}\n`,
  } });
  assert.deepEqual(said(found), [`BE_SCHEMA_OWNER ${DIR}/wrong.service.ts:10`, ...[6, 7, 9].map(line => `BE_UNNAMED_DATA_ACCESS ${DIR}/wrong.service.ts:${line}`)].sort());
});

test('an entity inherits the columns every table shares', (t) => {
  const head = "import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';\n";
  const found = judged(t, BE_CORE_DATA_RULES, { files: {
    'src/modules/platform/database/abstract.entity.ts': `${head}@Entity('base')\nexport class Base { @CreateDateColumn({ name: 'created_at' }) createdAt: Date; }\n`,
    [`${DIR}/persistence/entities/right.entity.ts`]: `${head}@Entity('a')\nexport class A {\n  @Column({ name: 'created_at', insert: false, update: false }) createdAt: Date;\n}\n@Entity('b')\nexport class B { @Column() updatedAt: Date; }\n`,
    [`${DIR}/persistence/entities/wrong.entity.ts`]: `${head}@Entity('a')\nexport class A {\n  @PrimaryGeneratedColumn('uuid') id: string;\n  @CreateDateColumn({ name: 'created_at' }) createdAt: Date;\n  @UpdateDateColumn({ name: 'updated_at' }) updatedAt: Date;\n}\n`,
  } });
  assert.deepEqual(said(found), [4, 5, 6].map(line => `BE_ENTITY_EXTENDS_BASE ${DIR}/persistence/entities/wrong.entity.ts:${line}`));
});

test('persistence is held by no class and no free function of its own', (t) => {
  const orm = "import { EntityManager, Repository } from 'typeorm';\n";
  const text = `${orm}export class Store {\n  find(em: EntityManager) {}\n}\nexport function save(em: EntityManager) {}\nexport const load = (em: EntityManager) => em;\nconst own = (em: EntityManager) => em;\nexport class Other { repository(): Repository<object> { return null as never; } }\n`;
  const found = judged(t, BE_CORE_DATA_RULES, { files: { [`${DIR}/orders.service.ts`]: `${orm}export class Right { constructor(readonly em: EntityManager) {} }\n`, [`${DIR}/wrong.ts`]: text } });
  // `Right` holds a manager no injector names: the injector line, on its own file
  assert.deepEqual(said(found), [`BE_UNNAMED_DATA_ACCESS ${DIR}/orders.service.ts:2`, ...[2, 5, 6, 8].map(line => `BE_UNNAMED_DATA_ACCESS ${DIR}/wrong.ts:${line}`)]);
});
