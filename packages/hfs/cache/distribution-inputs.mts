// distribution-inputs.mts - everything a distribution tool reads for one chart, one terraform root or the install scripts, so its verdict can be kept
// (distribution-checks.mts). Each answer is the content hash of every file the tool can read, or the reason the content cannot be told: something is fetched that no
// lock or digest pins, or a path leads where nothing here follows. A part with a reason runs every time.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseYaml } from '../runtime/engine/yaml.mjs';
import { hashFile, hashText } from './hash.mjs';

/** The hash of each file a tool reads (app-relative posix, `absent` for none there), or why it cannot be told. */
export type DistInputs = { readonly files: Readonly<Record<string, string>> } | { readonly reason: string };

const posix = (file: string): string => file.split(path.sep).join('/');
const inside = (root: string, file: string): boolean => file === root || file.startsWith(`${root}/`);
const readText = (root: string, file: string): string => { try { return fs.readFileSync(path.resolve(root, file), 'utf8'); } catch { return ''; } };
const hashOf = (root: string, file: string): string => hashFile(path.join(root, file)) ?? 'absent';

/** Every file on disk under `folder`, tracked or not (a tool reads the folder, not the index), app-relative posix; null when a link stands in it. */
function filesOnDisk(root: string, folder: string, skip: (name: string) => boolean = () => false): string[] | null {
  const out: string[] = [];
  let linked = false;
  const walk = (at: string): void => {
    let entries: fs.Dirent[];
    try { entries = fs.readdirSync(path.join(root, at), { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      if (skip(entry.name)) continue;
      const file = `${at}/${entry.name}`;
      if (entry.isSymbolicLink()) linked = true;
      else if (entry.isDirectory()) walk(file);
      else out.push(file);
    }
  };
  walk(folder);
  return linked ? null : out.sort();
}

const hashed = (root: string, files: readonly string[]): Record<string, string> => Object.fromEntries(files.map((file) => [file, hashOf(root, file)]));

/** Why the dependencies of a chart are not pinned by its lock, or null when they are. */
function unpinnedDependencies(root: string, chart: string, tracked: readonly string[], declared: readonly Record<string, unknown>[]): string | null {
  if (!tracked.includes(`${chart}/Chart.lock`)) return 'no Chart.lock is tracked, so a dependency is resolved anew by every build';
  let locked: unknown;
  try { locked = parseYaml(readText(root, `${chart}/Chart.lock`)); } catch { return 'Chart.lock does not parse'; }
  const list = (locked as { dependencies?: unknown } | null)?.dependencies;
  const names = new Set((Array.isArray(list) ? list as Record<string, unknown>[] : []).map((entry) => String(entry['name'])));
  for (const dependency of declared) {
    const repository = String(dependency['repository'] ?? '');
    if (repository.startsWith('@') || repository.startsWith('alias:')) return `the repository ${repository} is an alias of this machine's helm configuration`;
    if (!names.has(String(dependency['name']))) return `Chart.lock does not pin ${String(dependency['name'])}`;
  }
  return null;
}

/**
 * What `helm lint` and `helm template` read of one chart with `values`: every file of the chart's folder, or, when it declares dependencies, every tracked file of
 * charts/ (the copy they are built in) with the dependencies pinned by Chart.lock; and each values file.
 */
export function chartInputs(root: string, chart: string, tracked: readonly string[], values: readonly string[]): DistInputs {
  let manifest: unknown;
  try { manifest = parseYaml(readText(root, `${chart}/Chart.yaml`)); } catch { return { reason: 'Chart.yaml does not parse' }; }
  const dependencies = (manifest as { dependencies?: unknown } | null)?.dependencies;
  let files: string[];
  if (Array.isArray(dependencies) && dependencies.length > 0) {
    const reason = unpinnedDependencies(root, chart, tracked, dependencies as Record<string, unknown>[]);
    if (reason !== null) return { reason };
    files = tracked.filter((file) => file.startsWith('charts/'));
  } else {
    const found = filesOnDisk(root, chart);
    if (found === null) return { reason: 'a symbolic link stands in the chart' };
    files = found;
  }
  return { files: hashed(root, [...new Set([...files, ...values])]) };
}

/** The bodies of the `module "x" { ... }` blocks of a terraform text. */
function moduleBlocks(text: string): string[] {
  const out: string[] = [];
  for (const head of text.matchAll(/^[ \t]*module[ \t]+"[^"]*"[ \t]*\{/gmu)) {
    let depth = 1;
    let at = head.index + head[0].length;
    for (; at < text.length && depth > 0; at += 1) depth += text[at] === '{' ? 1 : text[at] === '}' ? -1 : 0;
    out.push(text.slice(head.index + head[0].length, at));
  }
  return out;
}

/** The functions of terraform that read a file from disk. */
const READS_DISK = /\b(?:file|filebase64|filebase64sha256|filebase64sha512|filemd5|filesha1|filesha256|filesha512|templatefile|fileset|fileexists)\s*\(/gu;

/** Why the terraform text of `file` reaches something no key here holds, or null. */
function unfollowedTerraform(file: string, text: string): string | null {
  const dir = path.posix.dirname(file);
  const escapes = (relative: string): boolean => !inside('terraform', path.posix.normalize(path.posix.join(dir, relative)));
  for (const block of moduleBlocks(text)) {
    const source = /^[ \t]*source[ \t]*=[ \t]*"([^"]*)"/mu.exec(block)?.[1];
    if (source === undefined) return `${file} names a module without a literal source`;
    if (source.startsWith('./') || source.startsWith('../')) { if (escapes(source)) return `${file} takes the module ${source}, outside terraform/`; }
    else if (!/[?&]ref=[0-9a-f]{40}(?:$|&)/u.test(source)) return `${file} takes the module ${source}, which no digest pins (a lock pins providers only)`;
  }
  for (const call of text.matchAll(READS_DISK)) {
    const argument = text.slice(call.index + call[0].length).trimStart();
    const own = /^"\$\{path\.module\}(\/[^"$]*)?"/u.exec(argument);
    if (own === null || escapes(`.${own[1] ?? ''}`)) return `${file} reads a file by a path other than one below \${path.module} inside terraform/`;
  }
  return null;
}

/** The configuration of the terraform CLI on this machine (mirrors, development overrides) as one digest. */
export function terraformConfigDigest(env: NodeJS.ProcessEnv): string {
  const home = env['HOME'] ?? env['USERPROFILE'] ?? os.homedir();
  const files = [env['TF_CLI_CONFIG_FILE'], env['TERRAFORM_CONFIG'], path.join(home, '.terraformrc'), env['APPDATA'] === undefined ? undefined : path.join(env['APPDATA'], 'terraform.rc')];
  const set = Object.keys(env).filter((name) => /^TF_(?!VAR_|LOG)/u.test(name)).sort().map((name) => `${name}=${env[name] ?? ''}`);
  return hashText([...set, ...files.map((file) => (file === undefined ? '' : hashFile(file) ?? 'absent'))].join('\0'));
}

/** What `terraform fmt`, `init` and `validate` read of one root module: every file under terraform/ (a module takes others by path), the lock of the providers among them. */
export function terraformInputs(root: string): DistInputs {
  const files = filesOnDisk(root, 'terraform', (name) => name === '.terraform' || name.includes('.tfstate'));
  if (files === null) return { reason: 'a symbolic link stands under terraform/' };
  for (const file of files) {
    if (file.endsWith('.tf.json')) return { reason: `${file} is terraform in JSON, whose modules are not read here` };
    if (!file.endsWith('.tf')) continue;
    const reason = unfollowedTerraform(file, readText(root, file));
    if (reason !== null) return { reason };
  }
  return { files: hashed(root, files) };
}

/** The configuration files shellcheck looks for: in the folder of each script and above it, and in the home folder. */
function shellcheckConfigs(root: string, scripts: readonly string[], env: NodeJS.ProcessEnv): Record<string, string> {
  const folders = new Set<string>([env['HOME'] ?? env['USERPROFILE'] ?? os.homedir(), env['XDG_CONFIG_HOME'] ?? path.join(env['HOME'] ?? env['USERPROFILE'] ?? os.homedir(), '.config')]);
  for (const script of scripts) for (let at = path.dirname(path.resolve(root, script)); ; at = path.dirname(at)) { folders.add(at); if (path.dirname(at) === at) break; }
  const out: Record<string, string> = {};
  for (const folder of folders) for (const name of ['.shellcheckrc', 'shellcheckrc']) {
    const hash = hashFile(path.join(folder, name));
    if (hash === undefined) continue;
    const relative = posix(path.relative(root, path.join(folder, name)));
    // a file above the app or in the home folder is named by what it holds alone: its place is this machine's
    out[relative.startsWith('..') || path.isAbsolute(relative) ? `rc:${hash}` : relative] = hash;
  }
  return out;
}

const SOURCE_LINE = /(?:^|[;&|{(]|\bthen\b|\bdo\b|\belse\b)[ \t]*(?:source|\.)[ \t]+("[^"\n]*"|'[^'\n]*'|[^\s;&|)]+)/u;
const DIRECTIVE = /^[ \t]*#[ \t]*shellcheck[ \t].*\bsource=(\S+)/u;

/**
 * What `shellcheck -x` reads: the scripts, every file they source (a literal path, or the one a `# shellcheck source=` line names) and its configuration files. A
 * source whose path only the shell knows leaves nothing to follow, and then every tracked file is in the key.
 */
export function shellInputs(root: string, scripts: readonly string[], tracked: readonly string[], env: NodeJS.ProcessEnv): DistInputs {
  const files: Record<string, string> = shellcheckConfigs(root, scripts, env);
  const queue = [...scripts];
  let everything = false;
  for (let script = queue.pop(); script !== undefined; script = queue.pop()) {
    if (files[script] !== undefined) continue;
    files[script] = hashOf(root, script);
    let named: string | undefined;
    for (const line of readText(root, script).split(/\r?\n/u)) {
      const directive = DIRECTIVE.exec(line)?.[1];
      if (directive !== undefined) { named = directive; continue; }
      if (line.trimStart().startsWith('#')) continue;
      const found = SOURCE_LINE.exec(line)?.[1];
      const word = named ?? found?.replace(/^["']|["']$/gu, '');
      if (line.trim() !== '') named = undefined;
      if (found === undefined || word === undefined || word === '/dev/null') continue;
      if (/[$`*?~]/u.test(word)) { everything = true; continue; }
      for (const candidate of [path.posix.normalize(word), path.posix.normalize(path.posix.join(path.posix.dirname(script), word))]) {
        if (candidate.startsWith('..') || path.isAbsolute(candidate) || path.posix.isAbsolute(candidate)) {
          // a file of the machine (/etc/os-release): what it holds here, or that it is not here; one that sources on is not followed
          const outside = path.resolve(root, candidate);
          if (new RegExp(SOURCE_LINE.source, 'mu').test(readText('', outside))) return { reason: `${script} sources ${word}, outside the app, which sources further files` };
          files[`outside:${candidate}`] = hashFile(outside) ?? 'absent';
        } else if (fs.existsSync(path.join(root, candidate))) queue.push(candidate);
        else files[candidate] = 'absent';
      }
    }
  }
  if (everything) for (const file of tracked) files[file] ??= hashOf(root, file);
  return { files };
}
