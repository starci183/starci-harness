// check-verdicts.mts - whether a run came to a verdict of its own: the hfs family keeps nothing of one that did not.
import { HEAP_EXHAUSTED } from '../runtime/scripts/api/node/run-node.mjs';

/**
 * True when a run came to a verdict of its own: it started, nothing killed it or ran out of time, and neither it nor a program it started ran out of memory. Any other end says
 * nothing about the tree, so it is kept nowhere, not even as a red.
 */
export const judgedByItself = ({ status, signal, error, stdout, stderr }: { readonly status: number | null; readonly signal?: string | null | undefined; readonly error?: unknown; readonly stdout: string; readonly stderr: string }): boolean =>
  error === undefined && (signal ?? null) === null && status !== null && status >= 0 && status < 128 && !HEAP_EXHAUSTED.test(`${stdout}\n${stderr}`);
