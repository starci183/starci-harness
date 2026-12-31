// A child that answers by a file: what each way of ending is reported as.
import test from 'node:test';
import assert from 'node:assert/strict';
import { answeredNode, type HeavyNodeResult } from './run-node.mjs';

const ran = (status: number | null, stderr = '', signal: NodeJS.Signals | null = null): HeavyNodeResult => ({ status, signal, stdout: '', stderr });
const message = (result: HeavyNodeResult): string => {
  try { answeredNode(result, 'app check format', 'eslint'); } catch (error) {
    assert.equal((error as { code?: string }).code, 'HFS_NODE_INCOMPLETE');
    return (error as Error).message;
  }
  return '';
};

test('exit 0 is the answer', () => {
  const result = ran(0);
  assert.equal(answeredNode(result, 'x', 'eslint'), result);
});

test('a full heap, of the process or of a thread, is named by the cap and its setting, without the native stack', () => {
  const native = 'FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory\n 1: 00007FF node::Abort\nstarci: heap cap 2048 MB reached; free RAM was 900 MB at admission';
  assert.equal(message(ran(134, native)), 'app check format did not complete: it ran out of its JavaScript heap of 2048 MB, so nothing was judged. The cap is caps.eslint.capMb of .config/heavy.yaml in the harness: raise it there');
  assert.match(message(ran(1, 'Error [ERR_WORKER_OUT_OF_MEMORY]: Worker terminated due to reaching memory limit: JS heap out of memory')), /ran out of its JavaScript heap, so nothing was judged/u);
});

test('any other end is named by its last lines or its signal', () => {
  assert.equal(message(ran(1, 'a\nb')), 'app check format did not complete: exit 1: a | b');
  assert.match(message(ran(null, '', 'SIGKILL')), /killed by SIGKILL/u);
});
