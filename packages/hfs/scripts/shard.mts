// shard.mts - which spec files one part of the package's spec run takes. CI deals each group to machines of its own: the heavy ones (`*.heavy.spec.mts`, contexts/update/rule/proof.yaml)
// by the seconds they took there (test/heavy-seconds.json), so that every machine is done at about the same time, the light ones evenly in the order of their names. Every file lies in
// exactly one part, whatever the table knows of it.

/** The two groups of the spec files. */
export type Group = 'light' | 'heavy';
/** One part of `of`, counted from 1. */
export interface Shard { readonly index: number; readonly of: number }

const HEAVY = /\.heavy\.spec\.mts$/u;

/** Whether a spec file is a heavy one. */
export const isHeavy = (file: string): boolean => HEAVY.test(file);

/** The files of one group. */
export const groupOf = (files: readonly string[], group: Group): string[] => files.filter((file) => isHeavy(file) === (group === 'heavy'));

/** `2/4` as a shard. Anything else is refused: a part nobody asked for would leave specs unrun. */
export const parseShard = (text: string): Shard => {
  const found = /^([1-9]\d*)\/([1-9]\d*)$/u.exec(text);
  const [index, of] = [Number(found?.[1]), Number(found?.[2])];
  if (!found || index > of) throw new Error(`--shard takes <part>/<parts>, as 2/4; got ${text}`);
  return { index, of };
};

/** The files of one shard: the longest first, each to the part with the least to do. A file the table does not know counts as the middle one of those it knows. */
export const shardOf = (files: readonly string[], seconds: Readonly<Record<string, number>>, { index, of }: Shard): string[] => {
  const known = files.flatMap((file) => seconds[file] ?? []).sort((left, right) => left - right);
  const middle = known[Math.floor(known.length / 2)] ?? 1;
  const cost = (file: string): number => seconds[file] ?? middle;
  const parts = Array.from({ length: of }, () => ({ sum: 0, files: [] as string[] }));
  for (const file of [...files].sort((left, right) => cost(right) - cost(left) || (left < right ? -1 : 1))) {
    const least = parts.reduce((best, part) => (part.sum < best.sum ? part : best));
    least.sum += cost(file);
    least.files.push(file);
  }
  return (parts[index - 1]?.files ?? []).sort((left, right) => (left < right ? -1 : 1));
};
