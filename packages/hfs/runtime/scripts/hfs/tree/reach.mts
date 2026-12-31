// reach.mts - what a set of files leads to by its imports.
import type { Link } from './leads.mjs';
import type { SideTree } from './side-tree.mjs';

/** Every file the imports of the roots lead to, the roots included. */
export const reachedFrom = (tree: SideTree, roots: Iterable<string>, isFollowed: (link: Link) => boolean = () => true): ReadonlySet<string> => {
  const reached = new Set(roots);
  // The set grows while it is walked.
  for (const file of reached) for (const link of tree.from.get(file) ?? []) if (isFollowed(link)) reached.add(link.to);
  return reached;
};
