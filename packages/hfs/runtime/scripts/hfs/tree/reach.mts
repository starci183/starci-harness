// reach.mts - what a set of files leads to by its imports, and what leads to it.
import type { Link } from './leads.mjs';
import type { SideTree } from './side-tree.mjs';

/** Every file whose imports lead to one of the targets, the targets included. */
export const leadingTo = (tree: SideTree, targets: Iterable<string>): ReadonlySet<string> => {
  const leading = new Set(targets);
  for (const file of leading) for (const link of tree.to.get(file) ?? []) leading.add(link.from);
  return leading;
};

/** Every file the imports of the roots lead to, the roots included. */
export const reachedFrom = (tree: SideTree, roots: Iterable<string>, isFollowed: (link: Link) => boolean = () => true): ReadonlySet<string> => {
  const reached = new Set(roots);
  // The set grows while it is walked.
  for (const file of reached) for (const link of tree.from.get(file) ?? []) if (isFollowed(link)) reached.add(link.to);
  return reached;
};
