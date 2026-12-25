// A spec with more results than a pipe holds (64 KiB on Linux), all written at once. The runner spec (node-test-runner.spec.mts) counts what arrives.
import test from 'node:test';

const long = 'x'.repeat(2000);
for (let at = 0; at < 400; at += 1) test(`${String(at)} ${long}`, () => undefined);
test('the last of them all', () => undefined);
