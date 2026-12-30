// The dev mail sink of the starter: the dev compose runs an unmodified upstream Mailpit pinned by digest in
// contexts/package/stack/pins.yaml, `starci app stack up` starts it and waits for its healthcheck, the api sends to it over a plain channel on
// loopback only, its web UI is a declared origin, and the dev runbook says how to read the mails.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parseYaml } from '../../engine/yaml.mjs';
import { normalizeLocal } from './stack-local-config.mjs';
import { scaffoldPorts } from '../../../scaffold/app.mjs';

const REPOSITORY = path.resolve(import.meta.dirname, '..', '..', '..', '..', '..');
const STACKS = path.join(import.meta.dirname, '..', '..', '..', 'templates', 'app', 'skeleton', '.starcistacks');
const read = (...parts: string[]): string => fs.readFileSync(path.join(STACKS, ...parts), 'utf8');
const pins = parseYaml(fs.readFileSync(path.join(REPOSITORY, 'contexts', 'package', 'stack', 'pins.yaml'), 'utf8')).images;
// The template carries the project and base port placeholders; the parsers see a project name and a base port.
const render = (text: string): string => Object.entries(scaffoldPorts(3000)).reduce((out, [name, port]) => out.replaceAll(`{{${name}}}`, port), text.replaceAll('{{project}}', 'demo')).replaceAll('{{stackSidesNote}}', 'This project has a back end (be) and a front end (fe).').replaceAll('{{stackSides}}', '{be: true, fe: true, packages: false}');
const compose = parseYaml(render(read('dev', 'app', 'infra', 'compose', 'compose.yaml')));
const stacks = parseYaml(render(read('application-stacks.yaml')));
const local = normalizeLocal(stacks.environments['dev/app'].local, { project: 'demo', env: 'dev/app' });

test('the dev compose runs Mailpit as the mail service, the image the stack pins and nothing built or mounted into it', () => {
  const mail = compose.services.mail;
  assert.equal(mail.image, `axllent/mailpit:${pins.mailpit.version}`);
  assert.match(mail.image, /@sha256:[0-9a-f]{64}$/u);
  assert.equal(mail.build, undefined);
  assert.equal(mail.volumes, undefined);
  assert.deepEqual(mail.healthcheck.test, ['CMD', '/mailpit', 'readyz']);
});

test('both Mailpit ports publish on loopback only, from the ports the local block declares', () => {
  assert.deepEqual(compose.services.mail.ports, ['127.0.0.1:${STACK_PORT_MAIL}:1025', '127.0.0.1:${STACK_PORT_MAILUI}:8025']);
});

test('the local block starts the mail service, waits for it, declares its two ports and shows its web UI as an origin', () => {
  assert.deepEqual(local.problems, []);
  const block = local.config;
  assert.ok(block);
  assert.deepEqual(block.services.map((service) => [service.name, service.wait]), [['db', 'healthy'], ['mail', 'healthy'], ['storage', 'healthy']]);
  assert.equal(block.ports.mail, 3091, 'the SMTP port is basePort + 91');
  assert.equal(block.ports.mailui, 3092, 'the web UI is basePort + 92');
  assert.deepEqual(block.origins.find((origin) => origin.name === 'mail'), { name: 'mail', url: 'http://localhost:${port.mailui}' });
});

test('the api of the dev environment sends to the sink: its port, a plain channel on loopback and the sender', () => {
  const api = stacks.environments['dev/app'].local.processes.find((process: { name: string }) => process.name === 'api');
  assert.equal(api.env.MAIL_HOST, '127.0.0.1');
  assert.equal(api.env.MAIL_PORT, '${port.mail}');
  assert.equal(api.env.MAIL_SECURITY, 'none');
  assert.match(api.env.MAIL_FROM, /@/u);
});

test('a deployed environment never sends over a plain channel', () => {
  const production = parseYaml(render(read('prod', 'app', 'infra', 'swarm', 'stack.yaml')));
  assert.equal(production.services.api.environment.MAIL_SECURITY, 'starttls');
  assert.equal(production.services.mail, undefined);
});

test('the dev runbook names the sink and where to read the mails', () => {
  const runbook = read('dev', 'app', 'README.md');
  assert.match(runbook, /Mailpit/u);
  assert.match(runbook, /\*\*Mail\.\*\*/u);
  assert.match(runbook, /base \+ 92/u);
});
