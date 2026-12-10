import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { addWebhookInbox } from '../scaffold/add-webhook-inbox.mjs';
import { TEMPLATES_DIR } from '../sync/index.mjs';
import { parseSql } from '../runtime/scripts/hfs/sql/pg-parse.mjs';
// reason: parsed-input boundary; the statements are the parsed SQL AST
import type { Parsed } from '../runtime/scripts/hfs/rules/rule-types.mjs';

const write = (root: string, relative: string, text: string) => {
  const file = path.join(root, relative);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};

test('the inbox scaffold installs client replay declarations and migrates its one shared inbox', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-client-inbox-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  write(root, 'hfs.json', JSON.stringify({ kind: 'app', sides: { be: { patterns: [] } }, databases: { core: { schema: 'public', apps: ['api'] } } }));
  write(root, 'be/src/modules/domain/calendars/calendars.service.ts', 'export class CalendarsService {}\n');
  write(root, 'be/src/modules/platform/database/index.ts', 'export { DatabaseError, DatabaseErrorCode } from "./errors/database.error"\n');
  write(root, 'be/src/modules/platform/database/errors/database.error.ts', fs.readFileSync(path.join(
    TEMPLATES_DIR, 'be/skeleton/src/modules/platform/database/errors/database.error.ts',
  ), 'utf8'));
  write(root, 'be/src/modules/platform/database/entities.ts', fs.readFileSync(path.join(
    TEMPLATES_DIR, 'be/skeleton/src/modules/platform/database/entities.ts',
  ), 'utf8'));

  const created = addWebhookInbox({
    root, repo: {}, noun: 'webhook', provider: 'calendar',
    values: { service: 'CalendarsService', serviceModule: '@modules/domain/calendars' },
    now: () => Date.UTC(2026, 9, 24, 11),
  });

  for (const relative of [
    'be/src/modules/platform/inbox/client-operation.policy.ts',
    'be/src/modules/platform/inbox/request-fingerprint.policy.ts',
    'be/src/modules/platform/idempotency/index.ts',
    'be/src/modules/platform/idempotency/errors/idempotency.error.ts',
    'be/src/modules/platform/idempotency/messages/idempotency.messages.ts',
  ]) assert.ok(created.includes(relative) && fs.existsSync(path.join(root, relative)), relative);
  const inboxRoot = path.join(root, 'be/src/modules/platform/inbox');
  const barrel = fs.readFileSync(path.join(inboxRoot, 'index.ts'), 'utf8');
  assert.doesNotMatch(barrel, /\bEffectful\b/);
  // An entity-receipt capability injects the same INBOX provider typed as EntityInbox, so no app hand-rolls the decorator.
  assert.match(fs.readFileSync(path.join(inboxRoot, 'inbox.decorators.ts'), 'utf8'),
    /export const InjectEntityInbox = \(\): TypedParameterDecorator<EntityInbox> => injector<EntityInbox>\(INBOX\)/);
  assert.match(barrel, /export \{ INBOX, InjectEntityInbox, InjectInbox \} from "\.\/inbox\.decorators"/);
  assert.match(barrel, /export type \{ EntityInbox, Inbox, InboxEntityReceipt, InboxEventId \} from "\.\/inbox\.port"/);
  assert.match(fs.readFileSync(path.join(inboxRoot, 'inbox.service.ts'), 'utf8'), /export class PostgresInbox implements Inbox, EntityInbox \{/);
  assert.equal(fs.existsSync(path.join(inboxRoot, 'effectful.decorators.ts')), false, 'a delivery-only inbox does not adopt the client command pattern');
  // The provider intake claims through claimRow: its receipt is an entity row of the provider inbox table, listed in CORE_ENTITIES.
  const domain = path.join(root, 'be/src/modules/domain/calendar-inbox');
  const service = fs.readFileSync(path.join(domain, 'calendar-inbox.service.ts'), 'utf8');
  assert.match(service, /@InjectEntityInbox\(\) private readonly inbox: EntityInbox/);
  assert.match(service, /const receiptId = await this\.inbox\.claimRow\("webhook\.calendar", request\.eventId, manager, \{\n\s+entity: CalendarInboxEntity,/);
  assert.match(service, /if \(receiptId === undefined\) return/);
  assert.match(fs.readFileSync(path.join(domain, 'persistence/entities/calendar-inbox.entity.ts'), 'utf8'),
    /@Entity\(\{ schema: "public", name: "calendar_inbox" \}\)\n\/\*\* [^\n]+ \*\/\nexport class CalendarInboxEntity \{/);
  assert.match(fs.readFileSync(path.join(domain, 'persistence/entities/index.ts'), 'utf8'), /export const calendarInboxEntities: ReadonlyArray<typeof CalendarInboxEntity> = \[CalendarInboxEntity\]/);
  assert.match(fs.readFileSync(path.join(domain, 'index.ts'), 'utf8'), /export \{ calendarInboxEntities \} from "\.\/persistence\/entities\/index"/);
  const entities = fs.readFileSync(path.join(root, 'be/src/modules/platform/database/entities.ts'), 'utf8');
  assert.match(entities, /import \{ calendarInboxEntities \} from "@modules\/domain\/calendar-inbox"/);
  assert.match(entities, /CORE_ENTITIES: ReadonlyArray<EntityClass> = \[\.\.\.httpSecurityEntities, \.\.\.identityEntities, \.\.\.calendarInboxEntities\]/);
  // No raw receipt insert remains: the claim writes the receipt.
  assert.equal(fs.existsSync(path.join(root, 'be/src/modules/platform/database/webhook-inbox.client.ts')), false);
  assert.doesNotMatch(fs.readFileSync(path.join(root, 'be/src/modules/platform/database/index.ts'), 'utf8'), /recordWebhookDelivery/);
  const migration = created.find((relative) => relative.startsWith('db/migrations/'));
  const parsed = await parseSql(fs.readFileSync(path.join(root, migration!), 'utf8'));
  const statements = parsed.stmts.map((statement: Parsed) => statement.stmt);
  const tables = statements.map((statement: Parsed) => statement.CreateStmt?.relation?.relname).filter(Boolean);
  assert.equal(tables.filter((table: Parsed) => table === 'inbox').length, 1);
  const extension = statements.map((statement: Parsed) => statement.AlterTableStmt).find((statement: Parsed) =>
    statement?.relation?.relname === 'inbox' && statement.cmds.some((command: Parsed) => command.AlterTableCmd?.subtype === 'AT_AddColumn'));
  assert.deepEqual(extension.cmds.map((command: Parsed) => command.AlterTableCmd.def.ColumnDef.colname), ['request_fingerprint', 'outcome']);
  const policies = statements.map((statement: Parsed) => statement.CreatePolicyStmt).filter((statement: Parsed) => statement?.table?.relname === 'inbox');
  assert.deepEqual(policies.map((policy: Parsed) => policy.cmd_name).sort(), ['delete', 'insert', 'select', 'update']);
});

test('a second lite provider is refused while the shared inbox predates the EntityInbox port it claims through', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-entity-inbox-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  write(root, 'hfs.json', JSON.stringify({ kind: 'app', sides: { be: { patterns: [] } }, databases: { core: { schema: 'public', apps: ['api'] } } }));
  write(root, 'be/src/modules/domain/calendars/calendars.service.ts', 'export class CalendarsService {}\n');
  write(root, 'be/src/modules/platform/inbox/index.ts', 'export { INBOX, InjectInbox } from "./inbox.decorators"\n');

  assert.throws(() => addWebhookInbox({
    root, repo: {}, noun: 'webhook', provider: 'calendar',
    values: { service: 'CalendarsService', serviceModule: '@modules/domain/calendars' },
    now: () => Date.UTC(2026, 9, 24, 11),
  }), (error: unknown) => (error as { code?: string }).code === 'HFS_ADD_INBOX_ENTITY_PORT');
  assert.equal(fs.existsSync(path.join(root, 'be/src/modules/domain/calendar-inbox')), false);
});
