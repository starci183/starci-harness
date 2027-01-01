// env-plain.mts - `env-required-unset`, the plain half (env-parity.mts holds the sealed one): a plain key a chart hands to a container of the app is
// read by the code of that container, else ENV_PLAIN_UNREAD. A key nobody reads looks configured and configures nothing
// (MESSAGE_NATS_URL beside code that reads NATS_URL), and a KEYS.md that names it is documentation, not a reader.
//   Judged: the charts and value files of `environments.<env>.deploy.k3s` (`chart`, `values`):
//     - the `env:` map of `services.<name>` and of any other block, in the chart's values.yaml and in the environment's value files;
//     - an entry a template writes itself (`- {name: KEY, value: ...}`).
//   Whose code reads it: `deploy.images.<image>.app` names the app behind an image. A back-end app is what its sources import, followed file by
//   file, plus the other files of its folder (its Dockerfile); a front end is every source of `fe/`; a template's own entry has every source.
//   Read means named: a string, a constant, a property or a template literal the key fits (`${prefix}_WEBHOOK_SECRET`), never a comment.
//   A setting a package of ours reads is read where its function is called (package-env.mts).
//   Not judged, since a missing reader cannot be known: a container whose image is no app of the repository, an app one of whose
//   imports does not resolve, and the keys a runtime or a library reads by itself (RUNTIME_KEYS).
import path from 'node:path';
import { parseYaml } from '../../../../engine/yaml.mjs';
import type { StacksDocument } from '../../secret/secret-standard.mjs';
import { PACKAGE_ENV_READERS } from '../app/package-env.mjs';
import { found, readText } from '../read.mjs';
import type { Finding, Parsed, Ts } from '../rule-types.mjs';

export const ENV_PLAIN_UNREAD = 'ENV_PLAIN_UNREAD';

/** The keys the harness CLI itself reads, in a job of the app that runs it: no app declares one. */
export const HARNESS_KEYS = /^(?:STARCI_\w+|CI)$/u;

/** The keys something other than the app's code reads, by who does. A name joins only with its reader. */
const RUNTIME_KEYS: readonly RegExp[] = [
  /^(?:NODE_\w+|UV_THREADPOOL_SIZE|SSL_CERT_(?:FILE|DIR)|(?:HTTPS?|NO|ALL)_PROXY|(?:NO|FORCE)_COLOR)$/iu, // Node.js
  /^(?:HOME|PATH|TMPDIR|TMP|TEMP|USER|SHELL|HOSTNAME|TZ|LANG|LANGUAGE|LC_\w+)$/u, // the operating system and its libraries
  /^NPM_CONFIG_\w+$/iu, // npm and npx
  HARNESS_KEYS,
  /^PG[A-Z]+$/u, // libpq and the pg driver
  /^(?:AWS|OTEL|GRPC)_\w+$/u, // the AWS SDK, OpenTelemetry and gRPC
];
/** What the server of a Next.js build reads besides. */
const NEXT_KEYS = /^(?:PORT|KEEP_ALIVE_TIMEOUT|NEXT_(?!PUBLIC_)\w+)$/u;

const CODE_FILE = /\.(?:[cm]?[jt]s|[jt]sx)$/u;
const TEST_FILE = /(?:\.(?:spec|test|integration-spec|e2e-spec)\.[cm]?[jt]sx?$|(?:^|\/)tests?\/)/u;
const DATA_FILE = /^(?:be|packages)\/.+\.(?:json|ya?ml|sh|psql|sql)$/u;
const KEY_NAME = /^[A-Za-z_]\w*$/u;
const wholeWord = (key: string): RegExp => new RegExp(String.raw`(?<!\w)${key}(?:_FILE)?(?!\w)`, 'u');

/** One plain key: the file and the block that pass it, and the apps whose code may read it (null: every source of the repository). */
interface PlainKey { key: string; file: string; block: string; apps: ReadonlySet<string> | null }

/** What the sources of one container name: the texts of their strings, their constants, and the key patterns of their template literals. */
interface Names { words: Set<string>; texts: string[]; patterns: RegExp[]; imports: Set<string> }

const asMap = (value: Parsed): Record<string, Parsed> => (value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {});

function yamlOf(repoRoot: string, file: string): Record<string, Parsed> {
  const text = readText(repoRoot, file);
  try { return text === null ? {} : asMap(parseYaml(text)); } catch { return {}; /* a malformed file is the shape rule's finding, not this one's */ }
}

/** Image name -> the app it is built from, over every environment (staging runs the images prod declares); an image two apps claim has none. */
function appsByImage(stacks: StacksDocument): Map<string, string> {
  const apps = new Map<string, string | null>();
  for (const environment of Object.values(asMap(stacks.environments))) {
    for (const [name, entry] of Object.entries(asMap(asMap(asMap(environment)['deploy'])['images']))) {
      const app = asMap(entry)['app'];
      if (typeof app !== 'string') continue;
      const image = typeof asMap(entry)['image'] === 'string' ? asMap(entry)['image'] as string : name;
      apps.set(image, (apps.get(image) ?? app) === app ? app : null);
    }
  }
  return new Map([...apps].filter((entry): entry is [string, string] => entry[1] !== null));
}

/** The constants of a file by name, a name declared twice out: what `${prefix}_URL` holds when `prefix` is `${name}_DB`. */
function constantsOf(ts: Ts, source: Parsed): Map<string, Parsed> {
  const held = new Map<string, Parsed>();
  const walk = (node: Parsed): void => {
    const name = (ts.isVariableDeclaration(node) || ts.isParameter(node)) && ts.isIdentifier(node.name) ? node.name.text : null;
    if (name !== null) held.set(name, held.has(name) || !ts.isVariableDeclaration(node) || !(node.parent.flags & ts.NodeFlags.Const) ? null : node.initializer ?? null);
    ts.forEachChild(node, walk);
  };
  walk(source);
  return held;
}

/** The fixed parts of a template literal, with the constants it takes put in their place: one unknown name stands between two parts. */
function partsOf(ts: Ts, template: Parsed, constants: ReadonlyMap<string, Parsed>, depth = 0): string[] {
  const parts: string[] = [template.head.text];
  const add = (...texts: string[]): void => { parts.push(`${parts.pop() as string}${texts[0] as string}`, ...texts.slice(1)); };
  for (const span of template.templateSpans) {
    const value = ts.isIdentifier(span.expression) ? constants.get(span.expression.text) : undefined;
    if (value && ts.isStringLiteralLike(value)) add(value.text);
    else if (value && ts.isTemplateExpression(value) && depth < 4) add(...partsOf(ts, value, constants, depth + 1));
    else parts.push('');
    add(span.literal.text);
  }
  return parts;
}

/** The sources of the repository as the walk reads them, each parsed at most once. */
class Sources {
  readonly #repoRoot: string;
  readonly #ts: Ts;
  readonly #files: ReadonlySet<string>;
  readonly #paths: [string, string[]][];
  readonly #workspaces = new Map<string, string>();
  readonly #texts = new Map<string, string>();
  readonly #names = new Map<string, Names>();
  readonly #computing = new Map<string, boolean>();

  constructor(repoRoot: string, ts: Ts, all: readonly string[]) {
    this.#repoRoot = repoRoot;
    this.#ts = ts;
    this.#files = new Set(all);
    const config = ts.parseConfigFileTextToJson('tsconfig.json', this.text('be/tsconfig.json')).config as Parsed;
    this.#paths = Object.entries(asMap(asMap(asMap(config)['compilerOptions'])['paths'])) as [string, string[]][];
    for (const file of all.filter((rel) => /^(?:be\/|fe\/)?packages\/[^/]+\/package\.json$/u.test(rel))) {
      const name = /"name"\s*:\s*"([^"]+)"/u.exec(this.text(file))?.[1];
      if (name !== undefined) this.#workspaces.set(name, path.posix.dirname(file));
    }
  }

  text(file: string): string {
    const held = this.#texts.get(file) ?? readText(this.#repoRoot, file) ?? '';
    this.#texts.set(file, held);
    return held;
  }

  /** The tracked code under `folder`, its tests out. */
  under(folder: string): string[] {
    return [...this.#files].filter((file) => file.startsWith(folder) && CODE_FILE.test(file) && !TEST_FILE.test(file));
  }

  /** Every file the back-end app `app` consists of, or null when one of its imports does not resolve. */
  closure(app: string): string[] | null {
    const reached = new Set<string>();
    const queue = this.under(`be/apps/${app}/`);
    for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
      if (reached.has(file)) continue;
      reached.add(file);
      for (const specifier of this.#ts.preProcessFile(this.text(file), true, true).importedFiles) {
        const targets = this.#resolve(file, specifier.fileName);
        // The quick scan also takes an import written inside a string (a source file the app generates).
        if (targets === null && this.#namesOf(file).imports.has(specifier.fileName)) return null;
        queue.push(...(targets ?? []));
      }
      // A process it starts from another app of the repository (`dist/apps/runner/...`) gets its environment.
      if (/\bapps(?:\/|["'`],)/u.test(this.text(file))) {
        for (const [, other = ''] of this.#namesOf(file).texts.join('\n').matchAll(/\bapps\/([\w-]+)\//gu)) queue.push(...this.under(`be/apps/${other}/`));
      }
    }
    return [...reached, ...[...this.#files].filter((file) => file.startsWith(`be/apps/${app}/`) && !CODE_FILE.test(file) && !file.endsWith('.md'))];
  }

  /** The files an import means: none for a dependency or an asset, null when it is the repository's own and not found. */
  #resolve(from: string, specifier: string): string[] | null {
    if (specifier.startsWith('.')) return this.#file(path.posix.join(path.posix.dirname(from), specifier));
    for (const [pattern, targets] of this.#paths) {
      const prefix = pattern.replace(/\*$/u, '');
      if (pattern === prefix ? specifier !== pattern : !specifier.startsWith(prefix)) continue;
      const candidates = targets.map((target) => this.#file(path.posix.join('be', target.replace('*', specifier.slice(prefix.length)))));
      return candidates.find((files) => files !== null) ?? null;
    }
    const workspace = [...this.#workspaces].find(([name]) => specifier === name || specifier.startsWith(`${name}/`));
    return workspace === undefined ? [] : this.under(`${workspace[1]}/`);
  }

  #file(base: string): string[] | null {
    const bare = base.replace(/\.[cm]?js$/u, '');
    const candidates = [base, ...['.ts', '.tsx', '.mts', '.cts', '.js', '.mjs', '/index.ts', '/index.mts'].flatMap((end) => [`${base}${end}`, `${bare}${end}`])];
    const file = candidates.find((candidate) => this.#files.has(candidate));
    if (file !== undefined) return CODE_FILE.test(file) ? [file] : [];
    return /\.(?:json|css|svg|png|sql|ya?ml)$/u.test(base) ? [] : null;
  }

  /** True when one of `files` names `key`, or calls the function of a package that reads it. */
  names(files: readonly string[], key: string): boolean {
    const word = wholeWord(key);
    const readers = Object.entries(PACKAGE_ENV_READERS).filter(([, keys]) => keys.includes(key)).map(([reader]) => reader);
    return files.some((file) => {
      const text = this.text(file);
      if (CODE_FILE.test(file) && readers.some((reader) => text.includes(reader) && this.#namesOf(file).words.has(reader))) return true;
      const named = text.includes(key) && word.test(text);
      if (!CODE_FILE.test(file)) return named && text.split('\n').some((line) => !/^\s*#/u.test(line) && word.test(line));
      if (!named && !this.#computes(file)) return false;
      const { words, texts, patterns } = this.#namesOf(file);
      return words.has(key) || texts.some((value) => word.test(value)) || patterns.some((pattern) => pattern.test(key));
    });
  }

  /** True when a file puts a key together: `${prefix}_URL`, "MAIL_" + name. */
  #computes(file: string): boolean {
    const held = this.#computing.get(file) ?? /[A-Z]_?\$\{|\}_?[A-Z]|_["'`]\s*\+|\+\s*["'`]_/u.test(this.text(file));
    this.#computing.set(file, held);
    return held;
  }

  #namesOf(file: string): Names {
    const held = this.#names.get(file);
    if (held !== undefined) return held;
    const ts = this.#ts;
    const names: Names = { words: new Set(), texts: [], patterns: [], imports: new Set() };
    const source = ts.createSourceFile(file, this.text(file), ts.ScriptTarget.Latest, true, /x$/u.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const constants = constantsOf(ts, source);
    const pattern = (parts: readonly string[]): void => {
      // `${a}_${b}` fits every key and says nothing; a part of two capitals or more does.
      if (parts.some((part) => /[A-Z]{2}/u.test(part)) && parts.every((part) => /^\w*$/u.test(part))) names.patterns.push(new RegExp(`^${parts.join(String.raw`\w+`)}$`, 'u'));
    };
    const walk = (node: Parsed): void => {
      const specifier = ts.isCallExpression(node) ? node.arguments[0] : node.moduleSpecifier;
      if (specifier !== undefined && ts.isStringLiteralLike(specifier)) names.imports.add(specifier.text);
      if (ts.isStringLiteralLike(node)) names.texts.push(node.text);
      else if (ts.isIdentifier(node)) names.words.add(node.text);
      else if (ts.isTemplateExpression(node)) {
        names.texts.push(node.head.text, ...node.templateSpans.map((span: Parsed) => span.literal.text));
        pattern(partsOf(ts, node, constants));
      } else if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
        if (ts.isStringLiteralLike(node.left)) pattern([node.left.text, '']);
        if (ts.isStringLiteralLike(node.right)) pattern(['', node.right.text]);
      }
      if (ts.isCallExpression(node)) {
        // `join("apps", "runner", "src")` is a path too.
        const parts = node.arguments.map((argument: Parsed) => (ts.isStringLiteralLike(argument) ? argument.text : ''));
        if (parts.length > 1) names.texts.push(parts.join('/'));
      }
      ts.forEachChild(node, walk);
    };
    walk(source);
    this.#names.set(file, names);
    return names;
  }
}

/** The blocks of a values document with an `env:` map: their path and the block itself. */
function envBlocks(node: Parsed, at: readonly string[] = []): { at: readonly string[]; block: Record<string, Parsed> }[] {
  const map = asMap(node);
  const here = Object.keys(asMap(map['env'])).length > 0 && at.length > 0 ? [{ at, block: map }] : [];
  return [...here, ...Object.entries(map).filter(([name]) => name !== 'env').flatMap(([name, value]) => envBlocks(value, [...at, name]))];
}

const valueAt = (doc: Record<string, Parsed>, at: readonly string[]): Record<string, Parsed> => asMap(at.reduce((node: Parsed, name) => asMap(node)[name], doc));

/** The plain keys of one environment's values, with the app of each block; a block whose image is no app's is left out. */
function valuesKeys(repoRoot: string, chart: string, files: readonly string[], templates: string, apps: ReadonlyMap<string, string>): PlainKey[] {
  const docs = [`${chart}/values.yaml`, ...files].map((file) => ({ file, doc: yamlOf(repoRoot, file) }));
  return docs.flatMap(({ file, doc }) => envBlocks(doc).flatMap(({ at, block }) => {
    const name = at.at(-1) as string;
    const layers = docs.map((layer) => valueAt(layer.doc, at));
    if (layers.some((layer) => layer['upstream'] !== undefined)) return [];
    const image = layers.map((layer) => layer['image']).filter((value) => value !== undefined).at(-1) ?? name;
    const app = typeof image === 'string' ? apps.get(image) : undefined;
    if (app === undefined) return [];
    // A template that names this one service (`.Values.services.license.env` in a job) hands its keys to another container too.
    const shared = new RegExp(String.raw`\bservices(?:\.|\s+")${name}(?![\w-])`, 'u').test(templates);
    return Object.entries(block['env'] as Record<string, Parsed>)
      .filter(([key, value]) => KEY_NAME.test(key) && value !== null)
      .map(([key]) => ({ key, file, block: at.join('.'), apps: shared ? null : new Set([app]) }));
  }));
}

/** The keys the templates of a chart write themselves into a container of an image the chart builds from the app's own prefix. */
function templateKeys(file: string, text: string, apps: ReadonlyMap<string, string>): PlainKey[] {
  const keys: PlainKey[] = [];
  let own = false;
  const lines = text.split(/\r?\n/u);
  for (const [index, line] of lines.entries()) {
    const image = /^\s*(?:- )?image:\s*(\S.*)$/u.exec(line)?.[1];
    if (image !== undefined) {
      const named = [...image.matchAll(/"([\w-]+)"/gu)].map((match) => match[1] as string);
      own = /\binclude\s/u.test(image) && (named.length === 0 || named.some((name) => apps.has(name)));
    }
    const entry = /^\s*- \{?name:\s*["']?([A-Z][A-Z0-9_]*)["']?\s*(,\s*value:)?/u.exec(line);
    if (!own || entry === null) continue;
    if (entry[2] !== undefined || /^\s*value:/u.test(lines[index + 1] ?? '')) keys.push({ key: entry[1] as string, file, block: 'template', apps: null });
  }
  return keys;
}

/** The part of a chart that may read a key itself: its files and the scripts of its templates, without the lines that declare one. */
const chartReaders = (texts: readonly string[]): string => texts.join('\n').split('\n').filter((line) => !/^\s*(?:#|- \{?name:|[A-Z][A-Z0-9_]*:)/u.test(line)).join('\n');

/** The plain keys the charts of the declared k3s deployments pass and nothing of their containers reads. */
export function plainEnvFindings(repoRoot: string, all: readonly string[], stacks: StacksDocument, ts: Ts): Finding[] {
  const apps = appsByImage(stacks);
  const keys: PlainKey[] = [];
  const readers = new Map<string, string>();
  for (const [environment, declared] of Object.entries(asMap(stacks.environments))) {
    const k3s = asMap(asMap(asMap(declared)['deploy'])['k3s']);
    const chart = k3s['chart'];
    if (typeof chart !== 'string') continue;
    const chartFiles = all.filter((file) => file.startsWith(`${chart}/`) && !/\/(?:tests|ci)\//u.test(file) && file !== `${chart}/values.yaml`);
    const texts = chartFiles.map((file) => ({ file, text: readText(repoRoot, file) ?? '' }));
    const templates = texts.filter(({ file }) => file.startsWith(`${chart}/templates/`));
    const values = (Array.isArray(k3s['values']) ? k3s['values'] : []).filter((file: Parsed) => typeof file === 'string').map((file: string) => `.starcistacks/${environment}/${file}`);
    keys.push(...valuesKeys(repoRoot, chart, values, templates.map(({ text }) => text).join('\n'), apps));
    if (readers.has(chart)) continue;
    readers.set(chart, chartReaders(texts.map(({ text }) => text)));
    keys.push(...templates.flatMap(({ file, text }) => templateKeys(file, text, apps)));
  }
  if (keys.length === 0) return [];

  const sources = new Sources(repoRoot, ts, all);
  const everything = sources.under('').filter((file) => !/^(?:charts|\.starci\w*)\//u.test(file));
  const data = all.filter((file) => DATA_FILE.test(file) && !/(?:^|\/)package(?:-lock)?\.json$/u.test(file));
  const filesOf = new Map<string, readonly string[] | null>();
  const appFiles = (app: string): readonly string[] | null => {
    const held = filesOf.get(app);
    if (held !== undefined) return held;
    const files = all.some((file) => file.startsWith(`fe/apps/${app}/`)) ? [...sources.under('fe/'), ...sources.under('packages/')] : sources.closure(app);
    filesOf.set(app, files);
    return files;
  };
  const isRead = ({ key, file, apps: owners }: PlainKey): boolean => {
    const name = key.replace(/_FILE$/u, '');
    if (RUNTIME_KEYS.some((known) => known.test(key))) return true;
    const chart = [...readers].find(([folder, text]) => file.startsWith(`${folder}/`) && wholeWord(name).test(text));
    if (chart !== undefined || sources.names(data, name)) return true;
    if (owners === null) return sources.names(everything, name);
    return [...owners].some((app) => {
      if (all.some((other) => other.startsWith(`fe/apps/${app}/`)) && NEXT_KEYS.test(key)) return true;
      const files = appFiles(app);
      return files === null || files.length === 0 || sources.names(files, name);
    });
  };

  // One chart serves several environments, and a service may run another app in one of them: a key of the chart is judged by all of them.
  const merged = new Map<string, PlainKey>();
  for (const plain of keys) {
    const id = `${plain.file}\0${plain.block}\0${plain.key}`;
    const before = merged.get(id);
    const apps = plain.apps === null || before?.apps === null ? null : new Set([...plain.apps, ...(before?.apps ?? [])]);
    merged.set(id, { ...plain, apps });
  }
  return [...merged.values()].filter((plain) => !isRead(plain)).map((plain) => {
    const reader = plain.apps === null ? 'no source of the repository reads' : `no source of ${[...plain.apps].join(', ')} reads`;
    const where = plain.block === 'template' ? 'a template passes' : `${plain.block}.env passes`;
    return found(ENV_PLAIN_UNREAD, plain.file, `${plain.file}: ${where} ${plain.key}, which ${reader}; give it the name the code reads, or remove it`, { key: plain.key });
  });
}
