// The open path of `unused-symbol`'s value walks (valuesOf, staticStrings and ownerProperty's owner literals), for their memo.
// Each open frame has an index (its depth) and a lowlink: the lowest index a branch-local cycle check hit while the frame was open,
// as in Tarjan's algorithm. A frame whose lowlink stays above its own index is the same under every path: a hit on a node pushed
// after it is a cycle wholly inside its own walk, while a hit on the frame itself or on an ancestor means its leaves depend on the
// path that reached it (the node met again is a leaf there and expanded elsewhere). Only the former is memoized.
import type { Parsed } from './rule-types.mjs';

type FlowPath = { index: Map<Parsed, number>; depth: number; low: number };
const paths = new WeakMap<object, FlowPath>();

const pathOf = (state: Parsed): FlowPath => {
  let path = paths.get(state);
  if (!path) {
    path = { index: new Map(), depth: 0, low: Number.POSITIVE_INFINITY };
    paths.set(state, path);
  }
  return path;
};

/** A cycle check found `node` on the path. A node no frame of this module opened (a caller's own path) is below every frame. */
export const hitOnPath = (state: Parsed, node: Parsed) => {
  const path = pathOf(state);
  path.low = Math.min(path.low, path.index.get(node) ?? -1);
};

/** Every open frame now depends on its path: a cap cut the walk short. */
export const taintPath = (state: Parsed) => { pathOf(state).low = -1; };

/** Runs `work` as the frame of `node`; `stable` says its value is the same under every path, so a memo may keep it. */
export function onPath<T>(state: Parsed, node: Parsed, work: () => T): { value: T; stable: boolean } {
  const path = pathOf(state);
  const index = path.depth++;
  const outer = path.low;
  const previous = path.index.get(node);
  path.index.set(node, index);
  path.low = Number.POSITIVE_INFINITY;
  let low = Number.POSITIVE_INFINITY;
  try {
    const value = work();
    low = path.low;
    return { value, stable: low > index };
  } finally {
    low = Math.min(low, path.low);
    if (previous === undefined) path.index.delete(node); else path.index.set(node, previous);
    path.depth--;
    path.low = Math.min(outer, low);
  }
}
