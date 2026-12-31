// One CI job runs a bounded number of spec files: the shard count of the managed ci.yml follows the size of the back end.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ciWorkflowCommands } from './ci-commands.mjs';

test('the CI unit run takes one more shard per 150 spec files, so a 1,676-spec back end runs in 12 shards', () => {
  const specs = (count: number): string[] => Array.from({ length: count }, (_, index) => `be/src/modules/m-${String(index)}/m.service.spec.ts`);
  assert.equal(ciWorkflowCommands({ files: specs(1_676) }).testShardTotal, '12');
  assert.equal(ciWorkflowCommands({ files: specs(400) }).testShardTotal, '6');
});
