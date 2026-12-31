// side-tree.mts - the tree of an app, built in memory at each run: every source file read once, its skeleton kept, the skeletons joined by their imports.
import fs from 'node:fs';
import path from 'node:path';
import { isInside, slash } from '../architecture/config.mjs';
import type { ArchitectureConfig, TypeScriptApi } from '../architecture/config.mjs';
import type { OwnerRoot } from '../architecture/hfs-graph.mjs';
import { canonCloneNodes } from '../architecture/canon-clones.mjs';
import { tokenize } from '../architecture/clones.mjs';
import type { TokenizedFile } from '../architecture/clones.mjs';
import { newFilesOf, treeOf } from '../architecture/required-files.mjs';
import { isProductionFile } from '../architecture/typescript.mjs';
import type { ArchitectureError } from '../architecture/typescript.mjs';
import { byCodeUnit } from '../../lib/list.mjs';
import { isLinted } from '../../lib/lint-files.mjs';
import { readDisk } from './disk.mjs';
import { readSide } from './leads.mjs';
import type { Link, SideReading } from './leads.mjs';
import { joinNames } from './names.mjs';
import type { Names } from './names.mjs';
import { packageFilesOf, sideOf } from './package-files.mjs';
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
  /** Set for a file of a workspace package at the root of the app. */
  readonly package?: { readonly nivoos: boolean };
}

export interface SideTree {
  /** The compiler of the app, for a rule that reads a file again. */
  readonly ts: TypeScriptApi;
  readonly config: ArchitectureConfig;
  readonly profile: string;
  /** The source the machine judges. */
  readonly files: ReadonlyMap<string, TreeFile>;
  /** What the molds judge: every tracked or new script file of the side, specs and test world included, and the source of the root packages (`../packages/…`). Sorted. */
  readonly sources: ReadonlyMap<string, TreeFile>;
  /** Specs and declaration files the projects reach. */
  readonly beside: ReadonlyMap<string, Skeleton>;
  /** Every import between two of `files`, those of one file in the order of the text. */
  readonly links: readonly Link[];
  readonly from: ReadonlyMap<string, readonly Link[]>;
  readonly to: ReadonlyMap<string, readonly Link[]>;
  readonly names: Names;
  /** The tokens of a file of `files`, names and values left out: what the search for repeated code compares. */
  tokens(rel: string): TokenizedFile | null;
  lead: SideReading['lead'];
  /** The path below the side, without an extension, that an alias of its tsconfig files names, whether or not anything lies there; null for any other specifier. */
  aliased(specifier: string): string | null;
  packageEntries: SideReading['packageEntries'];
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

/** The `paths` of the projects of a side: an alias that two of them spell differently goes by the first. */
const aliasesOf = (config: ArchitectureConfig, { projects }: SideReading): SideTree['aliased'] => {
  const paths = projects.flatMap(({ folder, options }) => Object.entries(options.paths ?? {}).flatMap(([alias, [target]]) => (target === undefined ? []
    : [{ alias, target: path.resolve(options.baseUrl ?? folder, target) }])));
  return (specifier) => {
    for (const { alias, target } of paths) {
      const [head = '', tail] = alias.split('*');
      const isHere = tail === undefined ? specifier === alias : specifier.length >= head.length + tail.length && specifier.startsWith(head) && specifier.endsWith(tail);
      if (!isHere) continue;
      const found = target.replace('*', specifier.slice(head.length, specifier.length - (tail?.length ?? 0))).replace(/\.[cm]?[jt]sx?$/u, '');
      return isInside(config.root, found) ? slash(path.relative(config.root, found)) : null;
    }
    return null;
  };
};

type Place = (rel: string, skeleton: Skeleton) => TreeFile;

/** What the molds judge. A file no project reaches is read here. */
const readSources = (config: ArchitectureConfig, reading: SideReading, files: ReadonlyMap<string, TreeFile>, place: Place, skeletonOf: (absolute: string) => Skeleton): Map<string, TreeFile> => {
  const side = sideOf(config);
  const listed = [...new Set([...treeOf(config.root).files, ...newFilesOf(config.root)])].filter(rel => isLinted(side, rel)).sort(byCodeUnit);
  const sources = new Map(listed.map(rel => [rel, files.get(rel) ?? place(rel, reading.beside.get(rel) ?? skeletonOf(path.join(config.root, rel)))]));
  for (const { rel, nivoos } of packageFilesOf(config)) {
    sources.set(rel, { rel, slot: 'app.packages', status: 'ok', tier: 'package', owner: null, skeleton: skeletonOf(path.resolve(config.root, rel)), package: { nivoos } });
  }
  return sources;
};

const joinSide = (ts: TypeScriptApi, config: ArchitectureConfig, reading: SideReading, skeletonOf: (absolute: string) => Skeleton, tokens: ReadonlyMap<string, TokenizedFile>): SideTree => {
  const resolver = config.hfs;
  const files = new Map<string, TreeFile>();
  const ownerRoots = new Map<string, OwnerRoot>();
  const units = new Map<string, string | null>();
  const place: Place = (rel, skeleton) => {
    const { slot, status } = resolver.classifyPath(rel);
    return { rel, slot: slot ?? null, status, tier: slot ? resolver.tierOf(rel) : null, owner: slot ? resolver.ownerOf(rel) : null, skeleton };
  };
  for (const [rel, skeleton] of reading.files) {
    const file = place(rel, skeleton);
    const { slot, owner } = file;
    files.set(rel, file);
    const unit = owner ? `${owner.slot}:${owner.root}` : slot ? `${slot}:${String(resolver.classifyPath(rel).root)}` : null;
    units.set(rel, unit);
    if (owner && unit !== null && !ownerRoots.has(unit)) ownerRoots.set(unit, { slot: owner.slot, root: owner.root, tier: resolver.slot(owner.slot)?.tier ?? '' });
  }
  const links = [...reading.links.values()].flat();
  const to = new Map<string, Link[]>();
  for (const link of links) {
    const known = to.get(link.to);
    if (known) known.push(link); else to.set(link.to, [link]);
  }
  const sources = readSources(config, reading, files, place, skeletonOf);
  return {
    ts, config, profile: resolver.repo.profile, files, sources, beside: reading.beside, links, from: reading.links, to, ownerRoots, errors: reading.errors, lead: reading.lead, aliased: aliasesOf(config, reading), packageEntries: reading.packageEntries,
    names: joinNames(file => reading.files.get(file) ?? reading.beside.get(file) ?? sources.get(file)?.skeleton, reading.lead),
    unit: rel => units.get(rel) ?? null,
    tokens: rel => tokens.get(path.join(config.root, rel)) ?? null,
  };
};

/** Reads the sides of one app; a file two projects or both sides reach is read once. */
export function treeReader(ts: TypeScriptApi): TreeReader {
  const disk = readDisk(ts);
  const readSkeleton = skeletonReader(ts);
  const skeletons = new Map<string, Skeleton>();
  const read = { files: 0, characters: 0 };
  const reader = (config: ArchitectureConfig, tokens: Map<string, TokenizedFile>) => (absolute: string): Skeleton => {
    let known = skeletons.get(absolute);
    if (!known) {
      const text = fs.readFileSync(absolute, 'utf8');
      read.files += 1;
      read.characters += text.length;
      skeletons.set(absolute, known = readSkeleton(absolute, text, (source) => {
        if (isProductionFile(config.root, absolute)) tokens.set(path.normalize(absolute), tokenize(ts, source, { excluded: canonCloneNodes(ts, source, config.hfs.repo.profile) }));
      }));
    }
    return known;
  };
  return {
    read,
    side(config) {
      const tokens = new Map<string, TokenizedFile>();
      const skeletonOf = reader(config, tokens);
      return joinSide(ts, config, readSide({ ts, config, disk, skeletonOf }), skeletonOf, tokens);
    },
  };
}
