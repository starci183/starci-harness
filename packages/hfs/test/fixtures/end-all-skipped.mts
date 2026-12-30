// A spec whose tests are all skipped, as on a system they do not fit. The runner spec (node-test-runner.spec.mts) runs it.
import test from 'node:test';

test('is skipped', { skip: true }, () => undefined);
