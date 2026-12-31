// disk.mts - what the resolver of imports asks of the disk, each folder listed once.
import fs from 'node:fs';
import path from 'node:path';
import type { ModuleResolutionHost } from 'typescript';
import type { TypeScriptApi } from '../architecture/config.mjs';

/** The entries of a folder by the key a lookup uses, with the name the disk spells. */
interface Listing { readonly files: ReadonlyMap<string, string>; readonly folders: ReadonlyMap<string, string>; readonly links: ReadonlySet<string> }

export interface Disk {
  /** For the compiler's own resolver. */
  readonly host: ModuleResolutionHost;
  /** The absolute path of a file with its links followed and its names as the disk spells them, in the form of `path.resolve`. */
  real(file: string): string;
}

const EMPTY: Listing = { files: new Map(), folders: new Map(), links: new Set() };

const isFolderLink = (link: string): boolean => { try { return fs.statSync(link).isDirectory(); } catch { return false; } };

/** Where the disk says a path leads; its own when it is not there. */
const realOf = (entry: string): string => { try { return path.resolve(fs.realpathSync.native(entry)); } catch { return entry; } };

export function readDisk(ts: TypeScriptApi): Disk {
  const isStrict = ts.sys.useCaseSensitiveFileNames;
  const keyOf = (name: string): string => (isStrict ? name : name.toLowerCase());
  const listings = new Map<string, Listing>();
  const folders = new Map<string, string>();
  const texts = new Map<string, string | undefined>();

  const read = (folder: string): Listing => {
    // A folder is read only when the one above it holds it, so a path into nothing costs no further look.
    const parent = path.dirname(folder);
    if (parent !== folder && !list(parent).folders.has(keyOf(path.basename(folder)))) return EMPTY;
    let entries: fs.Dirent[];
    try { entries = fs.readdirSync(folder, { withFileTypes: true }); } catch { return EMPTY; }
    const listing = { files: new Map<string, string>(), folders: new Map<string, string>(), links: new Set<string>() };
    for (const entry of entries) {
      const isFolder = entry.isDirectory() || (entry.isSymbolicLink() && isFolderLink(path.join(folder, entry.name)));
      (isFolder ? listing.folders : listing.files).set(keyOf(entry.name), entry.name);
      if (entry.isSymbolicLink()) listing.links.add(keyOf(entry.name));
    }
    return listing;
  };
  const list = (folder: string): Listing => {
    const key = keyOf(folder);
    let known = listings.get(key);
    if (!known) listings.set(key, known = read(folder));
    return known;
  };

  const fileExists = (file: string): boolean => { const full = path.resolve(file); return list(path.dirname(full)).files.has(keyOf(path.basename(full))); };
  const directoryExists = (folder: string): boolean => {
    const full = path.resolve(folder);
    const parent = path.dirname(full);
    return parent === full || list(parent).folders.has(keyOf(path.basename(full)));
  };
  const realFolder = (folder: string): string => {
    let known = folders.get(folder);
    if (known === undefined) folders.set(folder, known = path.dirname(folder) === folder ? realOf(folder) : realIn(folder));
    return known;
  };
  /** An entry through its folder: only a link asks the disk where it leads. */
  const realIn = (full: string): string => {
    const folder = path.dirname(full);
    const key = keyOf(path.basename(full));
    const { files, folders: below, links } = list(folder);
    return links.has(key) ? realOf(full) : path.join(realFolder(folder), files.get(key) ?? below.get(key) ?? path.basename(full));
  };
  const real = (file: string): string => realIn(path.resolve(file));
  // The resolver reads manifests alone, the same few over and over.
  const readFile = (file: string): string | undefined => {
    if (!texts.has(file)) texts.set(file, ts.sys.readFile(file));
    return texts.get(file);
  };
  return { host: { fileExists, directoryExists, readFile, realpath: real, getCurrentDirectory: () => ts.sys.getCurrentDirectory(), useCaseSensitiveFileNames: isStrict }, real };
}
