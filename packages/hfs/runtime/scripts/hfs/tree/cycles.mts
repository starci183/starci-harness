// cycles.mts - rings in a graph of names.

export type Graph = ReadonlyMap<string, ReadonlySet<string>>;

/** The strongly connected parts of two nodes or more (Tarjan, without recursion). */
export const ringsOf = (graph: Graph): readonly (readonly string[])[] => {
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const open: string[] = [];
  const isOpen = new Set<string>();
  const rings: string[][] = [];
  const lower = (node: string, value: number): void => { low.set(node, Math.min(low.get(node) ?? value, value)); };
  const work: { readonly node: string; readonly targets: Iterator<string> }[] = [];
  const enter = (node: string): void => {
    low.set(node, index.size);
    index.set(node, index.size);
    open.push(node);
    isOpen.add(node);
    work.push({ node, targets: (graph.get(node) ?? new Set<string>()).values() });
  };
  const leave = (node: string): void => {
    work.pop();
    const above = work.at(-1);
    if (above) lower(above.node, low.get(node) ?? 0);
    if (low.get(node) !== index.get(node)) return;
    const ring = open.splice(open.lastIndexOf(node));
    for (const member of ring) isOpen.delete(member);
    if (ring.length > 1) rings.push(ring);
  };
  for (const start of graph.keys()) {
    if (index.has(start)) continue;
    enter(start);
    for (let frame = work.at(-1); frame; frame = work.at(-1)) {
      const next = frame.targets.next();
      if (next.done === true) leave(frame.node);
      else if (!index.has(next.value)) enter(next.value);
      else if (isOpen.has(next.value)) lower(frame.node, index.get(next.value) ?? 0);
    }
  }
  return rings;
};

/** A shortest way from `origin` back to itself inside `members`, both ends included. */
export const ringThrough = (graph: Graph, members: ReadonlySet<string>, origin: string): readonly string[] => {
  const queue: (readonly string[])[] = [[origin]];
  const seen = new Set<string>();
  // The queue grows while it is walked.
  for (const trail of queue) {
    for (const next of graph.get(trail.at(-1) ?? '') ?? []) {
      if (next === origin) return [...trail, origin];
      if (!members.has(next) || seen.has(next)) continue;
      seen.add(next);
      queue.push([...trail, next]);
    }
  }
  return [origin, origin];
};
