// A spec file that waits for ever before its first test, with a child of its own: its process id goes to the file STARCI_FIXTURE_CHILD names. The runner spec
// (node-test-runner.heavy.spec.mts) runs it under a short limit.
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import test from 'node:test';

const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
writeFileSync(process.env['STARCI_FIXTURE_CHILD'] ?? '', String(child.pid));
await new Promise(() => child.pid);

test('is never registered', () => {});
