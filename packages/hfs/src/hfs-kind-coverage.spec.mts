// proves: BE_KIND_DECLARATION
// proves: BE_KIND_DECLARATION
// proves: BE_KIND_EMPTY
// proves: BE_KIND_EMPTY
// proves: BE_KIND_UNKNOWN
// proves: BE_KIND_UNKNOWN
// proves: BE_KIND_TRANSPORT
// proves: BE_KIND_TRANSPORT
// proves: BE_SSE_DOOR_PLACEMENT
// proves: BE_SSE_DOOR_PLACEMENT
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { kindFindings } from '../runtime/scripts/hfs/rules/kinds.mjs';

const api = ['be/src/features/api/orders/index.ts', 'be/src/features/api/orders/orders.module.ts'];
const job = ['be/src/features/jobs/send/index.ts', 'be/src/features/jobs/send/transport/queue/send.processor.ts'];
const platform = ['be/src/modules/platform/jobs/index.ts', 'be/src/modules/platform/queue/index.ts'];
const declaration = { kinds: ['api', 'jobs'], patterns: ['fenced-job', 'queue'] };
const context = (files: string[], be: Record<string, unknown>) => ({ files, repo: { sides: { be } } });

test(`BE_KIND_DECLARATION rejects an undeclared kind and an unused declaration`, () => {
  const undeclared = kindFindings(context([...api, ...job, ...platform], {
    kinds: ['api'], patterns: ['fenced-job', 'queue'],
  }));
  assert.deepEqual(undeclared.map((finding) => finding.code), ['BE_KIND_DECLARATION']);
  assert.equal(undeclared[0]!.kind, 'jobs');
  const unused = kindFindings(context(api, { kinds: ['api', 'reactors'] }));
  assert.deepEqual(unused.map((finding) => finding.code), ['BE_KIND_DECLARATION']);
  assert.match(unused[0]!.message, /no feature of that kind exists/);
});

test(`BE_KIND_DECLARATION rejects missing patterns and platform capabilities`, () => {
  const missingPattern = kindFindings(context([...api, ...job, ...platform], {
    kinds: ['api', 'jobs'], patterns: ['queue'],
  }));
  assert.deepEqual(missingPattern.map((finding) => finding.code), ['BE_KIND_DECLARATION']);
  assert.equal(missingPattern[0]!.pattern, 'fenced-job');
  const missingCapability = kindFindings(context([...api, ...job, platform[1]!], declaration));
  assert.deepEqual(missingCapability.map((finding) => finding.code), ['BE_KIND_DECLARATION']);
  assert.equal(missingCapability[0]!.capability, 'jobs');
});

test(`BE_KIND_DECLARATION accepts used kinds with their declared patterns and tracked capabilities`, () => {
  assert.deepEqual(kindFindings(context([...api, ...job, ...platform], declaration)), []);
  assert.deepEqual(kindFindings(context(api, { kinds: ['api'] })), []);
});

test(`BE_KIND_EMPTY rejects a file directly in a kind folder`, () => {
  const findings = kindFindings(context([...api, 'be/src/features/jobs/.gitkeep'], { kinds: ['api'] }));
  assert.deepEqual(findings.map((finding) => finding.code), ['BE_KIND_EMPTY']);
  assert.equal(findings[0]!.path, 'be/src/features/jobs/.gitkeep');
});

test(`BE_KIND_EMPTY rejects a kind member without TypeScript source`, () => {
  const files = [...api, 'be/src/features/jobs/send/README.md', ...platform];
  const findings = kindFindings(context(files, declaration));
  assert.deepEqual(findings.map((finding) => finding.code), ['BE_KIND_EMPTY']);
  assert.equal(findings[0]!.path, 'be/src/features/jobs/send/');
});

test(`BE_KIND_EMPTY accepts populated kind members`, () => {
  assert.deepEqual(kindFindings(context([...api, ...job, ...platform], declaration)), []);
});

test(`BE_KIND_UNKNOWN names a features folder that is not a trigger kind, once, with the kinds`, () => {
  const license = ['be/src/features/license/index.ts', 'be/src/features/license/license.module.ts', 'be/src/features/license/seats/seats.service.ts'];
  const findings = kindFindings(context([...api, ...license], { kinds: ['api'] })).filter((finding) => finding.code === 'BE_KIND_UNKNOWN');
  assert.equal(findings.length, 1);
  assert.equal(findings[0]!.path, 'be/src/features/license/');
  assert.equal(findings[0]!.folder, 'license');
  assert.match(findings[0]!.message, /api, webhooks, realtime, saga, reactors, jobs, cli, client-cli/);
});

test(`BE_KIND_UNKNOWN accepts every trigger kind folder`, () => {
  const files = [...api, ...job, ...platform, 'be/src/features/cli/db/db.cli.ts', 'be/src/features/client-cli/tool/index.ts'];
  const findings = kindFindings(context(files, { kinds: ['api', 'jobs', 'cli', 'client-cli'], patterns: ['fenced-job', 'queue'] }));
  assert.deepEqual(findings.filter((finding) => finding.code === 'BE_KIND_UNKNOWN'), []);
});

test(`BE_KIND_TRANSPORT rejects a protocol the kind does not accept, once per folder`, () => {
  const files = [
    ...api,
    'be/src/features/api/orders/transport/sse/orders.controller.ts',
    'be/src/features/api/orders/transport/sse/orders-sse.module.ts',
    'be/src/features/jobs/send/transport/http/send.controller.ts',
    'be/src/features/webhooks/stripe/transport/graphql/stripe.resolver.ts',
  ];
  const findings = kindFindings(context(files, { kinds: ['api'] })).filter((finding) => finding.code === 'BE_KIND_TRANSPORT');
  assert.deepEqual(findings.map((finding) => finding.path), [
    'be/src/features/api/orders/transport/sse/',
    'be/src/features/jobs/send/transport/http/',
    'be/src/features/webhooks/stripe/transport/graphql/',
  ]);
  assert.deepEqual(findings[0]!.accepted, ['graphql', 'http', 'message']);
  assert.deepEqual(findings[1]!.accepted, ['queue']);
});

test(`BE_KIND_TRANSPORT accepts the transports each kind declares`, () => {
  const files = [
    'be/src/features/api/orders/transport/http/orders.controller.ts',
    'be/src/features/api/orders/transport/graphql/orders.resolver.ts',
    'be/src/features/realtime/room/transport/sse/room.controller.ts',
    'be/src/features/realtime/room/transport/websocket/room.gateway.ts',
    'be/src/features/realtime/room/transport/graphql/room.subscription.ts',
    'be/src/features/webhooks/stripe/transport/http/stripe.webhook.ts',
    'be/src/features/reactors/mail/transport/message/mail.consumer.ts',
    'be/src/features/saga/checkout/transport/message/checkout.consumer.ts',
    ...job,
  ];
  assert.deepEqual(kindFindings(context(files, { kinds: [] })).filter((finding) => finding.code === 'BE_KIND_TRANSPORT'), []);
});

function sseRepo(files: Record<string, string>) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-sse-door-'));
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  test.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return { root, files: Object.keys(files) };
}
const sseFindings = ({ root, files }: { root: string; files: string[] }) =>
  kindFindings({ files, repo: { sides: { be: { kinds: ['api'] } } }, repoRoot: root }).filter((finding) => finding.code === 'BE_SSE_DOOR_PLACEMENT');

test(`BE_SSE_DOOR_PLACEMENT rejects @Sse and a text/event-stream header outside a realtime sse transport`, () => {
  const repo = sseRepo({
    'be/src/features/api/orders/transport/http/orders.controller.ts': `@Controller()\nclass C { @Sse('stream') s() {} }\n`,
    'be/src/features/api/orders/transport/http/export.controller.ts': `res.setHeader('Content-Type', 'text/event-stream');\n`,
    'be/src/features/realtime/room/transport/websocket/room.gateway.ts': `@Header('Content-Type', 'text/event-stream')\n`,
    'be/src/modules/platform/realtime/hub.service.ts': `reply.type('text/event-stream')\n`,
  });
  assert.deepEqual(sseFindings(repo).map((finding) => finding.path), repo.files);
});

test(`BE_SSE_DOOR_PLACEMENT accepts the door of a realtime channel and files that only mention a stream`, () => {
  const repo = sseRepo({
    'be/src/features/realtime/room/transport/sse/room.controller.ts': `@Controller()\nclass C { @Sse() s() {} }\n`,
    'be/src/features/realtime/room/transport/sse/room.controller.spec.ts': `@Sse()\n`,
    'be/src/features/api/orders/transport/http/orders.controller.spec.ts': `@Sse()\n`,
    'be/src/features/api/orders/transport/http/notes.controller.ts': `// use @Sse( in realtime\n/** Sets Content-Type: text/event-stream there. */\nclass N {}\n`,
    'be/src/tests/integration/room.integration.spec.ts': `headers: { Accept: 'text/event-stream' }\n`,
    'be/src/features/api/orders/transport/http/orders.controller.ts': `headers: { Accept: 'text/event-stream' } // Sse is documented elsewhere\n`,
  });
  assert.deepEqual(sseFindings(repo), []);
});
