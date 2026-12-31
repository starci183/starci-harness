// mutation-fence.mts — ephemeral admission carried through awaited work, never a state store.
import { AsyncLocalStorage } from 'node:async_hooks';
/** The boundary a write owner rechecks at: its kind and the details of the effect (the db, the name, the argv). */
export interface FenceBoundary { kind: string; [detail: string]: unknown }
interface FenceScope<A> { check: (boundary: FenceBoundary) => void; authority: A; checking: boolean }
const scope = new AsyncLocalStorage<FenceScope<unknown>>();
/** Recheck after the actual transaction lock or immediately before a native effect. */
export function assertMutationFence(boundary: FenceBoundary): void {
  const current = scope.getStore();
  if (!current || current.checking) return;
  current.checking = true;
  try { current.check(boundary); } finally { current.checking = false; }
}
