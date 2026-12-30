// proves: BE_CLI_FAILURE_EXIT
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import type { TestContext } from 'node:test';
import ts from 'typescript';
import { cliFailureFindings } from './cli-failure.mjs';
import { mkdtemp } from '../../../../test/helpers/tmpdir.mjs';

const TEMPLATES = path.join(import.meta.dirname, '..', '..', '..', '..', 'templates', 'be', 'skeleton');
const template = (file: string): string => fs.readFileSync(path.join(TEMPLATES, file), 'utf8').replaceAll('\r\n', '\n');
const MAIN = template('apps/cli/src/main.ts');

const judge = (t: TestContext, main: string, kind = 'cli'): string[] => {
  const root = mkdtemp(t, 'cli-failure-');
  const file = 'be/apps/tool/src/main.ts';
  fs.mkdirSync(path.join(root, path.dirname(file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), main);
  // reason: the rule reads only sides.be.apps of the resolved declaration.
  return cliFailureFindings({ repoRoot: root, files: [file], repo: { sides: { be: { apps: [{ name: 'tool', kind }] } } } as never, ts }).map((finding) => finding.code);
};
const run = (options: string): string => `void CommandFactory.run(AppModule, ${options})`;

test('BE_CLI_FAILURE_EXIT: the template passes, and without its serviceErrorHandler it is refused, in an ops cli and a client cli', (t) => {
  const before = MAIN.replace(/^ *serviceErrorHandler:.*\n/mu, '');
  assert.notEqual(before, MAIN);
  for (const kind of ['cli', 'client-cli']) assert.deepEqual([judge(t, MAIN, kind), judge(t, before, kind)], [[], ['BE_CLI_FAILURE_EXIT']]);
});

test('BE_CLI_FAILURE_EXIT: a logger alone, an errorHandler alone, and an inline handler that keeps exit 0 are refused', (t) => {
  for (const main of [run('logger'), run('{ errorHandler: () => process.exit(1) }'), run('{ serviceErrorHandler: (error) => log(error) }'), run('{ serviceErrorHandler(error) { log(error); process.exitCode = 0 } }')]) assert.deepEqual(judge(t, main), ['BE_CLI_FAILURE_EXIT'], main);
});

test('BE_CLI_FAILURE_EXIT: an inline handler that sets the code, ends the process or throws passes, and so does one defined elsewhere', (t) => {
  for (const main of [run('{ serviceErrorHandler: (error) => { log(error); process.exitCode = 1 } }'), run('{ serviceErrorHandler: (error) => process.exit(error.exitCode) }'), run('{ serviceErrorHandler: (error) => { throw error } }'), run('{ serviceErrorHandler }'), run('{ serviceErrorHandler: createCommandFailureHandler(logger) }')]) assert.deepEqual(judge(t, main), [], main);
});

test('BE_CLI_FAILURE_EXIT: an api app, and an entry that runs no command, are not judged', (t) => {
  assert.deepEqual([judge(t, run('logger'), 'api'), judge(t, 'serve()')], [[], []]);
});

/** Starts the template's own entry in a process of its own with a command that throws; its capability modules are stood in for, nest-commander and the handler are real. */
function start(t: TestContext, main: string, ...args: string[]) {
  const root = mkdtemp(t, 'cli-failure-run-');
  const compile = (text: string): string => ts.transpileModule(text, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, experimentalDecorators: true, emitDecoratorMetadata: true, esModuleInterop: true } }).outputText;
  const write = (file: string, text: string): void => fs.writeFileSync(path.join(root, file), compile(text));
  write('main.js', main.replace(/from "@modules\/platform\/logging"/u, 'from "./logging"').replaceAll(/from "@modules\/platform\/[^"]+"/gu, 'from "./platform"').replace('"./cli.options"', '"./platform"').replace('"./cli.env"', '"./platform"'));
  write('platform.js', 'export class SystemClockService {}\nexport class SystemIds {}\nexport class EnvSource { static fromProcess() { return {} } }\nexport const readCliEnv = (env: unknown) => env\nexport const createCliAppOptions = (env: unknown) => env\n');
  write('logging.js', 'export const drainOutputAtExit = () => undefined\nexport { createCommandFailureHandler } from "./command-failure"\nexport { LoggingLogEvent } from "./logging.log-events"\nexport const createJsonLogger = (..._: unknown[]) => ({ error: (event: string, error: Error) => { process.stderr.write(event + " " + error.message + "\\n") } })\nexport const createNestLogger = (_: unknown) => false as const\n');
  write('command-failure.js', template('src/modules/platform/logging/command-failure.service.ts'));
  write('logging.log-events.js', template('src/modules/platform/logging/logging.log-events.ts'));
  write('app.module.js', `import { Module } from "@nestjs/common"
import { Command, CommandRunner } from "nest-commander"
@Command({ name: "fail" })
class Fail extends CommandRunner { async run() { throw new Error("relation does not exist") } }
@Command({ name: "pass" })
class Pass extends CommandRunner { async run() { process.stdout.write("done") } }
@Module({ providers: [Fail, Pass] })
export class AppModule { static register(_: unknown) { return AppModule } }
`);
  const modules = createRequire(import.meta.url).resolve('nest-commander/package.json').replace(/[\\/]nest-commander[\\/]package\.json$/u, '');
  return spawnSync(process.execPath, [path.join(root, 'main.js'), ...args], { env: { ...process.env, NODE_PATH: modules }, encoding: 'utf8', windowsHide: true });
}

test('a real process: a command that throws exits 1 and logs the failure once; one that succeeds exits 0; without the handler the failure exits 0', (t) => {
  const failed = start(t, MAIN, 'fail');
  assert.equal(failed.status, 1, failed.stderr);
  assert.equal(failed.stderr.trim(), 'cli.command_failed relation does not exist');
  const passed = start(t, MAIN, 'pass');
  assert.deepEqual([passed.status, passed.stdout], [0, 'done'], passed.stderr);
  assert.equal(start(t, MAIN, '--unknown').status, 1);
  assert.equal(start(t, MAIN.replace(/^ *serviceErrorHandler:.*\n/mu, ''), 'fail').status, 0, 'the default of nest-commander this guards against');
});
