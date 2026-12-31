import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { distPath, require } from './preset-fixture.ts';
import { node } from './spawn.ts';

// -- e2e isolation: a real jest run of the preset's e2e project ----------------------------------------------------------
// A stand-in for @nestjs/graphql's type registry, with its exact mechanism: the storage lives on the process global
// (`global.GqlTypeMetadataStorage || (global.GqlTypeMetadataStorage = new Storage())`) and two different classes under one
// type name are refused with the error a Nest boot reports. The globalSetup loads it in jest's main process, as the test
// world's migrate step loads the application's modules there.
export const FAKE_GRAPHQL = `"use strict"
class TypeMetadataStorageHost {
  constructor() { this.types = new Map() }
  add(name, target) {
    const known = this.types.get(name)
    if (known !== undefined && known !== target) throw new Error('Cannot determine a GraphQL output type for the "' + name + '": two classes declare it')
    this.types.set(name, target)
  }
}
const globalRef = global
exports.TypeMetadataStorage = globalRef.GqlTypeMetadataStorage || (globalRef.GqlTypeMetadataStorage = new TypeMetadataStorageHost())
exports.ObjectType = (name) => (target) => { exports.TypeMetadataStorage.add(name, target); return target }
`;
// Each file logs `start <label> <slot> <pid>` and, a little later, `end <label> <slot> <pid>` to timeline.log at the repository
// root, so a spec can see which files ran at the same time, in which process and on which data slot.
export const E2E_SPEC = (label: string): string => `const { ObjectType } = require("fake-graphql")
const fs = require("fs")
const log = (event) => fs.appendFileSync(require("path").join(process.cwd(), "timeline.log"), event + " ${label} " + process.env.STARCI_TEST_WORLD_SLOT + " " + process.pid + String.fromCharCode(10))
class Person {}
ObjectType("Person")(Person)
test("${label} boots with its own Person type", async () => {
  log("start")
  await new Promise((resolve) => setTimeout(resolve, 1500))
  expect(require("fake-graphql").TypeMetadataStorage.types.get("Person")).toBe(Person)
  log("end")
})
`;

export interface WorldState { version: number; library?: string; runId: string; slots?: Array<{ slot: number }>; workers?: Record<string, number> }

/** The state file @starci/test-world 1.1 and later publishes (protocol 2), with `slots` data slots. */
export const worldState = (slots: number, workers?: Record<string, number>): WorldState => ({ version: 2, library: '@starci/test-world@1.1.0', runId: 'r', slots: Array.from({ length: slots }, (_, index) => ({ slot: index + 1 })), ...(workers === undefined ? {} : { workers }) });

/**
 * A repository with the preset's jest config, a world that loads the registry in the main process and publishes `state` as
 * its state file (as the test world's globalSetup does), and three e2e files.
 */
export function isolationRepo({ stockRunner, state = worldState(2) }: { stockRunner: boolean; state?: WorldState }): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'preset-isolation-'));
  const put = (file: string, text: string): void => { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), text); };
  put('package.json', JSON.stringify({ name: 'isolation-fixture', private: true }));
  put('node_modules/fake-graphql/package.json', JSON.stringify({ name: 'fake-graphql', main: 'index.js' }));
  put('node_modules/fake-graphql/index.js', FAKE_GRAPHQL);
  // The fixture's files are plain JavaScript, so ts-jest is not needed: its preset and transform are dropped, nothing else changes.
  put('jest.config.js', `const config = require(${JSON.stringify(distPath('index.js'))}).starciJestConfig({ coverage: { roots: ['src/modules/*/'], roles: ['service'], excludes: [], perFile: { lines: 100, branches: 100, functions: 100, statements: 100 } } })
for (const project of config.projects) {
  delete project.preset
  project.transform = {}
  ${stockRunner ? 'delete project.runner' : ''}
}
module.exports = config
`);
  put('src/tests/world/global-setup.ts', `module.exports = async () => {
  require("fake-graphql")
  require("fs").mkdirSync(require("path").join(process.cwd(), ".world"), { recursive: true })
  const file = require("path").join(process.cwd(), ".world", "world-state.json")
  require("fs").writeFileSync(file, ${JSON.stringify(JSON.stringify(state))})
  process.env.STARCI_TEST_WORLD_STATE = file
  require("fs").appendFileSync(require("path").join(process.cwd(), "world.log"), "up ")
}
`);
  put('src/tests/world/global-teardown.ts', 'module.exports = async () => { require("fs").appendFileSync(require("path").join(process.cwd(), "world.log"), "down ") }\n');
  put('apps/.keep', ''); // the preset's roots are src/ and apps/
  put('src/tests/e2e/people/first.e2e-spec.ts', E2E_SPEC('the first file'));
  put('src/tests/e2e/people/second.e2e-spec.ts', E2E_SPEC('the second file'));
  put('src/tests/e2e/people/third.e2e-spec.ts', E2E_SPEC('the third file'));
  return root;
}

/** Runs the repository's jest (the preset's peer) on the e2e project and answers its exit status and output. */
export async function spawnE2e(root: string, extra: string[], env: Record<string, string> = {}): Promise<{ status: number | null; output: string }> {
  const jestPackage = require.resolve('jest/package.json');
  const jestBin = path.join(path.dirname(jestPackage), 'bin', 'jest.js');
  const result = await node([jestBin, '--selectProjects', 'e2e', '--ci', '--json', '--outputFile', path.join(root, '.world', 'report.json'), '--cacheDirectory', path.join(root, '.jest-cache'), ...extra], {
    cwd: root,
    // the fixture resolves jest (and the world runner its jest-runner) from the same installation as this spec
    env: { ...process.env, NODE_PATH: path.dirname(path.dirname(jestPackage)), ...env },
    timeout: 240_000,
  });
  const error = result.error ? '\n' + result.error.message : '';
  return { status: result.status, output: `${result.stdout}\n${result.stderr}${error}` };
}

export interface JestReport { testResults: Array<{ name: string; status: string; message: string }> }

/** Runs the repository's jest on the e2e project and answers its JSON report. */
export async function runE2e(root: string, extra: string[], env: Record<string, string> = {}): Promise<{ status: number | null; report: JestReport; output: string }> {
  fs.rmSync(path.join(root, '.world', 'report.json'), { force: true });
  const { status, output } = await spawnE2e(root, extra, env);
  assert.equal(fs.existsSync(path.join(root, '.world', 'report.json')), true, `jest wrote no report:\n${output}`);
  return { status, report: JSON.parse(fs.readFileSync(path.join(root, '.world', 'report.json'), 'utf8')), output };
}

export const resultsOf = (report: JestReport): Record<string, { status: string; message: string }> => Object.fromEntries(report.testResults.map((file) => [path.basename(file.name), { status: file.status, message: file.message }]));

export interface TimelineEvent { event: string; label: string; slot: string; pid: string }

/** The timeline the files logged: `{ event, label, slot, pid }` in the order they happened. */
export function timelineOf(root: string): TimelineEvent[] {
  return fs.readFileSync(path.join(root, 'timeline.log'), 'utf8').trim().split(/\r?\n/).map((line) => {
    const words = line.split(' ');
    return { event: words[0] ?? '', label: words.slice(1, -2).join(' '), slot: words.at(-2) ?? '', pid: words.at(-1) ?? '' };
  });
}

/** The largest number of files that ran at the same time, and every set of labels that overlapped with their slots. */
export function concurrencyOf(events: TimelineEvent[]): number {
  const running = new Map<string, TimelineEvent>();
  let widest = 0;
  for (const entry of events) {
    if (entry.event === 'start') {
      for (const other of running.values()) assert.notEqual(other.slot, entry.slot, `${entry.label} started on slot ${entry.slot} while ${other.label} held it`);
      running.set(entry.label, entry);
      widest = Math.max(widest, running.size);
    } else running.delete(entry.label);
  }
  return widest;
}

export const slotsOf = (events: TimelineEvent[]): string[] => [...new Set(events.map((entry) => entry.slot))].sort((left, right) => left.localeCompare(right));
