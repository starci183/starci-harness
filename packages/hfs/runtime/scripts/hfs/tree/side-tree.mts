// side-tree.mts - the tree of an app, built in memory at each run: every source file read once, its skeleton kept, the skeletons joined by their imports.
import fs from 'node:fs';
import type { ArchitectureConfig, TypeScriptApi } from '../architecture/config.mjs';
import type { OwnerRoot } from '../architecture/hfs-graph.mjs';
import type { ArchitectureError } from '../architecture/typescript.mjs';
import { readDisk } from './disk.mjs';
import { readSide } from './leads.mjs';
import type { Link, SideReading } from './leads.mjs';
import { joinNames } from './names.mjs';
import type { Names } from './names.mjs';
import { skeletonReader } from './read-skeleton.mjs';
import type { Skeleton } from './skeleton.mjs';

/** A file of a side with the place the slot manifest gives it, by its path from the root of the side. */
export interface TreeFile {
  readonly rel: string;
  readonly slot: string | null;
  readonly status: string;
  readonly tier: string | null;
  readonly owner: ReturnType<ArchitectureConfig['hfs']['ownerOf']> | null;
  readonly skeleton: Skeleton;
}

export interface SideTree {
  readonly config: ArchitectureConfig;
  readonly profile: string;
  /** The source the machine judges. */
  readonly files: ReadonlyMap<string, TreeFile>;
  /** Specs and declaration files the projects reach. */
  readonly beside: ReadonlyMap<string, Skeleton>;
  /** Every import between two of `files`, those of one file in the order of the text. */
  readonly links: readonly Link[];
  readonly from: ReadonlyMap<string, readonly Link[]>;
  readonly to: ReadonlyMap<string, readonly Link[]>;
  readonly names: Names;
  lead: SideReading['lead'];
  /** `<slot>:<root>` of the owner of a file, else of its slot instance. */
  unit(rel: string): string | null;
  /** Every owner that holds a file, by its unit. */
  readonly ownerRoots: ReadonlyMap<string, OwnerRoot>;
  readonly errors: readonly ArchitectureError[];
}

export interface TreeReader {
  side(config: ArchitectureConfig): SideTree;
  /** How many files were read, and the characters of their text. */
  readonly read: { readonly files: number; readonly characters: number };
}

const joinSide = (config: ArchitectureConfig, reading: SideReading): SideTree => {
  const resolver = config.hfs;
  const files = new Map<string, TreeFile>();
  const ownerRoots = new Map<string, OwnerRoot>();
  const units = new Map<string, string | null>();
  for (const [rel, skeleton] of reading.files) {
    const { slot, status, root } = resolver.classifyPath(rel);
    const owner = slot ? resolver.ownerOf(rel) : null;
    files.set(rel, { rel, slot: slot ?? null, status, tier: slot ? resolver.tierOf(rel) : null, owner, skeleton });
    const unit = owner ? `${owner.slot}:${owner.root}` : slot ? `${slot}:${String(root)}` : null;
    units.set(rel, unit);
    if (owner && unit !== null && !ownerRoots.has(unit)) ownerRoots.set(unit, { slot: owner.slot, root: owner.root, tier: resolver.slot(owner.slot)?.tier ?? '' });
  }
  const links = [...reading.links.values()].flat();
  const to = new Map<string, Link[]>();
  for (const link of links) {
    const known = to.get(link.to);
    if (known) known.push(link); else to.set(link.to, [link]);
  }
  return {
    config, profile: resolver.repo.profile, files, beside: reading.beside, links, from: reading.links, to, ownerRoots, errors: reading.errors, lead: reading.lead,
    names: joinNames(file => reading.files.get(file) ?? reading.beside.get(file), reading.lead),
    unit: rel => units.get(rel) ?? null,
  };
};

/** Reads the sides of one app; a file two projects or both sides reach is read once. */
export function treeReader(ts: TypeScriptApi): TreeReader {
  const disk = readDisk(ts);
  const readSkeleton = skeletonReader(ts);
  const skeletons = new Map<string, Skeleton>();
  const read = { files: 0, characters: 0 };
  const skeletonOf = (absolute: string): Skeleton => {
    let known = skeletons.get(absolute);
    if (!known) {
      const text = fs.readFileSync(absolute, 'utf8');
      read.files += 1;
      read.characters += text.length;
      skeletons.set(absolute, known = readSkeleton(absolute, text));
    }
    return known;
  };
  return { read, side: config => joinSide(config, readSide({ ts, config, disk, skeletonOf })) };
}
