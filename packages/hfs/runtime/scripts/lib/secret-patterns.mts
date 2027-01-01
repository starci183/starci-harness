import { parseYaml } from '../../engine/yaml.mjs';
import { UNIT_PATH_SOURCE } from './stack-units.mjs';

// secret-patterns.mts — the one list of secret shapes the runtime refuses to carry: the push secret scan
// (scripts/supervisor/push-mains.mjs scanDiff) refuses an outgoing range that adds one, and the typed-log
// redaction (scripts/kernel/typed-logs.mjs redactText) blanks the value before a log row is stored.
// FORBIDDEN_FILES name paths that are secrets by being (an env file, a key file); SECRET_PATTERNS match values.

/** A path that is a secret by being one (an env file, a key file): its rule name and the test of a posix path. */
export interface ForbiddenFile { name: string; test: (file: string) => boolean }
/** A value shape the runtime refuses to carry: its rule name, the pattern, and the exemptions of the keyword heuristic. */
export interface SecretPattern { name: string; re: RegExp; sourceCode?: RegExp; placeholder?: RegExp; skipFile?: RegExp; skipSqlComments?: boolean }

/** The secrets folder of a unit, `.starcistacks/<env>/<stack>/secrets/`, at the repository root or below one (scripts/lib/stack-units.mts). */
const UNIT_SECRETS = new RegExp(String.raw`(?:^|/)${UNIT_PATH_SOURCE}secrets/`, 'iu');

export const FORBIDDEN_FILES: ForbiddenFile[] = [
  { name: 'env-file', test: (f) => /(^|\/)\.env(\.[^/]*)?$/i.test(f) && !/\.env\.(example|sample|template)$/i.test(f) },
  { name: 'secrets-dir', test: (f) => /(^|\/)\.secrets\//i.test(f) },
  // The age identity stays on the host; a tracked identity file is the identity committed.
  { name: 'age-identity', test: (f) => /(^|\/)keys\.txt$|\.agekey$|^\.claude\/secret\.env$/i.test(f) },
  // `secrets.env` at any depth, plus `.secret.env` / `.secrets.env`: a dotenv file named for what it holds.
  { name: 'secrets-env', test: (f) => /(^|\/)\.?secrets?\.env$/i.test(f) },
  // A plaintext secret store, `secrets/<name>.yaml` and friends. A unit's secrets folder is the rule below; a package's `<name>.sops.yaml`
  // is the one sealed package secret, judged by secret-custody-only.
  { name: 'secrets-store', test: (f) => /(^|\/)secrets\/[^/]+\.(ya?ml|env|json|conf|cfg|ini|toml|txt|properties)$/i.test(f) && !UNIT_SECRETS.test(f) && !/^packages\/[^/]+\/secrets\/[^/]+\.sops\.ya?ml$/i.test(f) },
  { name: 'private-key-file', test: (f) => /\.(pem|key|p12|pfx)$/i.test(f) || /(^|\/)id_(rsa|ed25519|ecdsa)$/i.test(f) },
  // .starcistacks/<env>/<stack>/secrets/ commits sops twins only: a plaintext
  // credential there - a test password included - is git-ignored by the product repo and never pushed.
  { name: 'starcistacks-secret-plaintext', test: (f) => UNIT_SECRETS.test(f) && !/(\.enc\.yaml|\/\.gitkeep|\/KEYS\.md)$/i.test(f) },
  { name: 'credentials-json', test: (f) => /(^|\/)(credentials|service-account|client_secret)[^/]*\.json$/i.test(f) },
];
// `word` in any case (name checks are case-aware by construction, not by flag).
const fold = (word: string): string => word.replace(/[a-z]/gi, (c) => `[${c.toLowerCase()}${c.toUpperCase()}]`);

// A name that holds secret material: the keyword is an identifier segment, so DB_PASSWORD, dbPassword,
// OPENAI_API_KEY, api_secret and accessToken are candidates while `secondary`, `tokenize`, `monkey`, `secrets.x`
// and `$secret` are not. A segment starts at the name edge, after `_`/`-`/`.`, or at a camel hump.
const SECRET_WORD = [
  'password', 'passwd', 'passphrase', 'secret', 'credentials?', 'token',
  'api[_-]?key', 'access[_-]?token', 'auth[_-]?token', 'refresh[_-]?token', 'id[_-]?token', 'session[_-]?token',
  'client[_-]?secret', 'api[_-]?secret', 'session[_-]?secret', 'jwt[_-]?secret',
  'private[_-]?key', 'secret[_-]?key', 'signing[_-]?key', 'encryption[_-]?key', 'master[_-]?key',
  'service[_-]?role[_-]?key', 'service[_-]?key', 'session[_-]?key',
].map((word) => fold(word)).join('|');

// A name whose last segment is configuration, not material: SECRET_FILE and *_PATH point at the materialized
// secret file (the materializer's own form), PASSWORD_MIN_LENGTH is a number, *_REF/_ID a reference.
const BENIGN_WORD = [
  'file', 'path', 'dir', 'url', 'uri', 'endpoint', 'host', 'refs?', 'names?', 'ids?', 'arn', 'urn',
  'length', 'min', 'max', 'size', 'count', 'budget', 'limit', 'regex', 'pattern', 'policy',
  'algorithm', 'scheme', 'expiry', 'expires', 'ttl', 'required', 'enabled', 'disabled', 'type', 'version',
].map((word) => fold(word)).join('|');

const SEGMENT_BEFORE = String.raw`(?:(?<![A-Za-z0-9_$])|(?<=[_\-.])|(?<=[a-z])(?=[A-Z]))`;
const NAME_REST = '[A-Za-z0-9_$.-]*?';
const SECRET_NAME = [
  '(?<![A-Za-z0-9_$])',
  String.raw`(?!${NAME_REST}${SEGMENT_BEFORE}(?:${BENIGN_WORD})(?=\s*[:=]))`,
  String.raw`(?=${NAME_REST}${SEGMENT_BEFORE}(?:${SECRET_WORD})(?=[_\-.]|[A-Z]|[^A-Za-z0-9_$]|$))`,
  String.raw`[A-Za-z_$][A-Za-z0-9_$.-]*\s*[:=]\s*`,
].join('');

// `password = "example-password-1"` — the quoted literal. `env(NAME)` is a reference, never a secret.
const ASSIGNED_QUOTED = new RegExp(
  SECRET_NAME + String.raw`['"\`](?!env\([A-Z_][A-Z0-9_]*\)['"\`])([^'"\`\n\s$<{]{12,})['"\`]`,
);
// `DB_PASSWORD=example-password-1` — the compose list-item and dotenv form; the dotenv value has no `:` so
// `password: secret:db/password` and `token: ref:vault/api` stay references, and the end boundary keeps
// calls and member/index references such as `secret = credentialsSource.current` out of the literals.
const ASSIGNED_UNQUOTED = new RegExp(
  SECRET_NAME + String.raw`(?!['"\`]|env\()([A-Za-z0-9_+=-]{12,})(?![A-Za-z0-9_+=.(\[-])`,
);

const SQL_ROLE_HEAD = /^\s*(?:CREATE|ALTER)\s+(?:ROLE|USER)\b/i;
const SQL_STATEMENT = /[^;\r\n]+/g;
const SQL_PASSWORD_WORD = /\bPASSWORD\s+/gi;
const PSQL_PASSWORD_REFERENCE = /:(?:'[A-Za-z_]\w*'|"[A-Za-z_]\w*")/y;
const SQL_PASSWORD_QUOTED = /'([^'\r\n]{12,})'/y;
// An end-to-end test's `e2e-page-token`, words alone, names itself a stand-in too; with a digit in it, it is a candidate.
const ASSIGNED_PLACEHOLDER = /fixture|stub|fake|dummy|placeholder|example|sample|changeme|redacted|mock|^e2e(?:-[a-z]+)+$/i;
const SQL_PASSWORD_RULE: Pick<SecretPattern, 'name' | 'sourceCode'> = { name: 'assigned-secret' };

/** Read only password tokens in role statements; sticky value readers never retry at later character positions. */
function sqlPasswordParts(file: string | null | undefined, text: string): { references: [number, number][]; literals: string[] } {
  const references: [number, number][] = [], literals: string[] = [];
  if (!/\.(?:sql|sh)(?:\.tpl)?$/i.test(file ?? '')) return { references, literals };
  for (const statement of text.matchAll(SQL_STATEMENT)) {
    if (!SQL_ROLE_HEAD.test(statement[0])) continue;
    for (const keyword of statement[0].matchAll(SQL_PASSWORD_WORD)) {
      const start = (statement.index as number) + (keyword.index as number) + keyword[0].length;
      PSQL_PASSWORD_REFERENCE.lastIndex = start;
      SQL_PASSWORD_QUOTED.lastIndex = start;
      const reference = PSQL_PASSWORD_REFERENCE.exec(text);
      const literal = SQL_PASSWORD_QUOTED.exec(text);
      if (reference) references.push([start, start + reference[0].length]);
      if (literal) literals.push(literal[1] as string);
    }
  }
  return { references, literals };
}

/** The text of a SQL file with every `--` comment line blanked in place, so positions and line numbers stay. */
const withoutSqlComments = (text: string): string => text.replace(/^[ \t]*--.*$/gm, (line) => ' '.repeat(line.length));

/** Psql variable references retain their positions while the assignment heuristic sees no literal value there. */
function maskedReferences(text: string, references: readonly (readonly [number, number])[]): string {
  const parts: string[] = [];
  let cursor = 0;
  for (const [start, end] of references) {
    parts.push(text.slice(cursor, start), ' '.repeat(end - start));
    cursor = end;
  }
  parts.push(text.slice(cursor));
  return parts.join('');
}

const NAME_WORD = (word: string, tail: string): RegExp => new RegExp(`^${NAME_REST}${SEGMENT_BEFORE}(?:${word})${tail}`);
const SECRET_NAME_TEST = NAME_WORD(SECRET_WORD, String.raw`(?:[_\-.]|[A-Z]|[^A-Za-z0-9_$]|$)`);
const BENIGN_TAIL_TEST = NAME_WORD(BENIGN_WORD, '$');

/** True when a bare variable `name` holds secret material as an identifier segment (DB_PASSWORD, dbPassword,
 *  STORAGE_SECRET_ACCESS_KEY) and does not end in a config suffix (PASSWORD_MIN_LENGTH, SECRET_FILE,
 *  tokenBudget). The same name judgement the `assigned-secret` patterns make, for callers that read keys. */
export const secretNameLike = (name: string): boolean => SECRET_NAME_TEST.test(name) && !BENIGN_TAIL_TEST.test(name);

export const SECRET_PATTERNS: SecretPattern[] = [
  { name: 'private-key-block', re: /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----/ },
  { name: 'aws-access-key', re: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: 'github-token', re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36,}\b|\bgithub_pat_\w{50,}\b/ },
  { name: 'anthropic-key', re: /\bsk-ant-[A-Za-z0-9_-]{20,}/ },
  { name: 'openai-key', re: /\bsk-(?:proj-)?[A-Za-z0-9]{32,}\b/ },
  { name: 'slack-token', re: /\bxox[baprs]-[A-Za-z0-9-]{10,}/ },
  { name: 'google-api-key', re: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { name: 'telegram-bot-token', re: /\b\d{8,10}:AA[0-9A-Za-z_-]{33}\b/ },
  { name: 'stripe-secret', re: /\b(?:sk|rk)_live_[0-9A-Za-z]{20,}\b/ },
  { name: 'jwt', re: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/ },
  { name: 'supabase-personal-access-token', re: /\bsbp_[A-Za-z0-9_-]{20,}\b/u },
  { name: 'supabase-publishable-key', re: /\bsb_publishable_[A-Za-z0-9_-]{20,}\b/u },
  { name: 'supabase-secret-token', re: /\bsb_secret_[A-Za-z0-9_-]{20,}\b/u },
  { name: 'age-secret-key', re: /\bAGE-SECRET-KEY-1[0-9A-Z]{20,}\b/ },
  { name: 'password-connection-string', re: /\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|redis):\/\/[^:\s/@]+:[^@\s/${}]{8,}@/iu },
  // A value written `env(NAME)` (a config reference form) names a variable, not a secret.
  // A keyword-assigned value that names itself a stand-in (a test stub's `accessToken: "fixture-..."`) is no
  // candidate; only this heuristic takes the exemption, never a provider-shaped token above.
  // A spec file's keyword-assigned values are test inputs (a spec's sign-in
  // form password and a mocked accessToken once refused a push): the heuristic skips spec files too.
  // A SCREAMING_SNAKE quoted value in source is a public code (an enum member whose value is an upper-case code), not a credential.
  { name: 'assigned-secret', re: ASSIGNED_QUOTED, sourceCode: /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$/, placeholder: ASSIGNED_PLACEHOLDER,
    skipFile: /\.(?:spec|test|e2e-spec|integration-spec)\.[cm]?[jt]sx?$/ },
  // An unquoted value in TypeScript or JavaScript source is an identifier or a type (`token: InjectionToken`,
  // `MODULE_OPTIONS_TOKEN: DATABASE_OPTIONS_TOKEN`), never a literal; the unquoted form is the dotenv, compose and toml shape.
  // A `-- name: prose` comment line of a SQL file is a sentence, never a dotenv or compose assignment (`-- drop-identity-password-tokens: forward-only;`).
  { name: 'assigned-secret', re: ASSIGNED_UNQUOTED, placeholder: ASSIGNED_PLACEHOLDER, skipSqlComments: true,
    skipFile: /\.(?:spec|test|e2e-spec|integration-spec)\.[cm]?[jt]sx?$|\.[cm]?[jt]sx?$/ },
];


/** A text the keyword heuristic reads, and the names it binds itself (a JSON string's embedded source): an unquoted value naming one is a reference. */
interface AssignmentText { text: string; declares?: (name: string) => boolean }

const JSON_FILE = /\.jsonl?$/i;
// A JSON string literal: JSON forbids a raw line break inside one, so every line of a JSON file starts outside a string.
const JSON_STRING = /"(?:[^"\\\r\n]|\\.)*"/g;
const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** True when `source` binds `name` itself: a const, let, var, function, class or enum declaration, or an import of it. Only then
 *  is an unquoted `secret: NAME` in that text a reference to a binding, never a literal; any other unquoted value stays a candidate. */
const declaresName = (source: string, name: string): boolean => IDENTIFIER.test(name) && new RegExp([
  String.raw`\b(?:const|let|var|function\*?|class|enum)\s+${name}\b`,
  String.raw`\bimport\s+(?:type\s+)?(?:${name}\s*(?:,|\s+from\s*["'])|\*\s*as\s+${name}\s+from\s*["']|\{[^}]*\b${name}\b[^}]*\}\s*from\s*["'])`,
].join('|')).test(source);

/** The texts the keyword heuristic reads on one line. Outside JSON, the line itself. In a JSON file, the line with every string's
 *  content blanked, then each string's DECODED content, a line at a time: a quoted literal written `\"...\"` inside the string is
 *  read as the quoted literal it is, and source code embedded in the string (a generated seed carrying a module's text) is judged as
 *  source: an unquoted value is a reference when that same string declares it. A string that does not decode is read as written. */
function assignmentTexts(file: string | null | undefined, text: string): AssignmentText[] {
  if (!JSON_FILE.test(file ?? '')) return [{ text }];
  const texts: AssignmentText[] = [];
  const structure = text.replace(JSON_STRING, (literal: string) => {
    let decoded: unknown;
    try { decoded = JSON.parse(literal); } catch { return literal; }
    if (typeof decoded !== 'string') return literal;
    const declares = (name: string): boolean => declaresName(decoded as string, name);
    for (const line of decoded.split(/\r?\n/)) texts.push({ text: line, declares });
    return `"${' '.repeat(literal.length - 2)}"`;
  });
  return [{ text: structure }, ...texts];
}

const SOURCE_FILE = /\.[cm]?[jt]sx?$/;
const ASSIGNED_NAME = /^[A-Za-z_$][A-Za-z0-9_$]*/;

/** A call of a nivoos cell's `reach`, still open: its `secret` is the name of a sealed field of the account, the engine alone reads the value. Known gap: a call broken over lines is read a line at a time and stays a candidate. */
const SECRET_FIELD_CALL = /\breach\.(?:hmacEquals|hmacSign|digestEquals)\([^)]*$/;

/**
 * True when a quoted value in source only names something: `clientSecretField: "clientSecret"` (the key says that its value is the name of a field), or a code that
 * repeats its key of two words or more, `token_exchange: "token_exchange_rejected"`, or the `secret` of a cell's signature call (`before` is the line up to the assignment). Letters alone. `{ secret: "someWord" }` stays a candidate: a weak signing key is written so.
 */
function onlyNames(assignment: string, value: string, before: string): boolean {
  const name = ASSIGNED_NAME.exec(assignment)?.[0] ?? '';
  if (/(?:Field|_FIELD|_field)$/.test(name) || (name === 'secret' && SECRET_FIELD_CALL.test(before))) return /^[a-z]+(?:[A-Z][a-z]+)*$|^[a-z]+(?:_[a-z]+)*$/.test(value);
  return /^[a-z]+(?:_[a-z]+)+$/.test(name) && value.startsWith(`${name}_`) && /^[a-z]+(?:_[a-z]+)+$/.test(value);
}

/** The first match of `re` in `text` whose captured value is no binding the text declares; null when every match is one. */
function firstLiteral(re: RegExp, { text, declares }: AssignmentText, isName?: (assignment: string, value: string, before: string) => boolean): RegExpExecArray | null {
  const first = re.exec(text);
  // No match is the answer for nearly every string of a file, and it needs no walk over the matches.
  if (first === null || (!declares && !isName)) return first;
  for (const hit of text.matchAll(new RegExp(re.source, `${re.flags.replace('g', '')}g`))) if (declares?.(hit[1] ?? '') !== true && isName?.(hit[0], hit[1] ?? '', text.slice(0, hit.index)) !== true) return hit as RegExpExecArray;
  return null;
}

/** Matched pattern metadata stays private; callers receive pattern names, never credential values. */
function matchingSecretPatterns(file: string | null | undefined, text: string, isName?: (assignment: string, value: string, before: string) => boolean): { rule: Pick<SecretPattern, 'name' | 'sourceCode'>; value: string }[] {
  const matches: { rule: Pick<SecretPattern, 'name' | 'sourceCode'>; value: string }[] = [];
  const sql = sqlPasswordParts(file, text);
  const assignments = maskedReferences(text, sql.references);
  for (const rule of SECRET_PATTERNS) {
    if (rule.skipFile?.test(file ?? '')) continue;
    if (rule.name !== 'assigned-secret') {
      const hit = rule.re.exec(text);
      if (hit) matches.push({ rule, value: hit[1] ?? '' });
      continue;
    }
    const scanned = rule.skipSqlComments === true && /\.sql(?:\.tpl)?$/i.test(file ?? '') ? withoutSqlComments(assignments) : assignments;
    for (const candidate of assignmentTexts(file, scanned)) {
      const hit = firstLiteral(rule.re, candidate, isName);
      if (hit && !rule.placeholder?.test(hit[1] ?? '')) { matches.push({ rule, value: hit[1] ?? '' }); break; }
    }
  }
  for (const value of sql.literals) if (!ASSIGNED_PLACEHOLDER.test(value)) matches.push({ rule: SQL_PASSWORD_RULE, value });
  return matches;
}

/** The strict secret-shape judgement used by Work custody, including uppercase keyword-assigned credentials. */
export const secretPatternHits = (file: string | null | undefined, text: string): string[] => matchingSecretPatterns(file, text).map(({ rule }) => rule.name);

/** A SCREAMING_SNAKE name (two segments at least): a public code in source, a key name in the stack declaration. */
const KEY_NAME_VALUE = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$/;
/** The stack declaration names secrets (GitHub secret names, sealed keys) and never holds one: its values sit in sealed members and GitHub. */
const STACK_DECLARATION_FILE = /(?:^|[/])\.starcistacks[/]application-stacks\.yaml$/;

/**
 * The source judgement also admits public SCREAMING_SNAKE codes, and the stack declaration the key names it assigns (`pushSecret: {password: REGISTRY_TOKEN}`);
 * every provider shape remains refused.
 */
export const secretHits = (file: string | null | undefined, text: string): string[] => matchingSecretPatterns(file, text, SOURCE_FILE.test(file ?? '') ? onlyNames : undefined)
  .filter(({ rule, value }) => !(rule.sourceCode?.test(value) && /\.[cm]?[jt]sx?$/.test(file ?? '')))
  .filter(({ rule, value }) => !(rule.name === 'assigned-secret' && STACK_DECLARATION_FILE.test(file ?? '') && KEY_NAME_VALUE.test(value)))
  .map(({ rule }) => rule.name);

/** The markers of the managed badge block of README.md. */
export const README_BLOCK_BEGIN = '<!-- >>> starci managed block >>> -->';
export const README_BLOCK_END = '<!-- <<< starci managed block <<< -->';

/** Provider-shaped credentials remain refused even where the keyword heuristic admits public badge tokens. */
function blankBadgeValue(value: string): string {
  return secretHits('badge.mjs', value).length ? value : ' '.repeat(value.length);
}

/** Only scalar values at the two block-mapping service paths qualify; every other YAML substring remains scanned. */
function manifestBadgeText(text: string): string {
  try { parseYaml(text); } catch { return text; }
  const parents: { indent: number; key: string | null | undefined; container?: boolean }[] = [];
  return text.split('\n').map(line => {
    if (/^\s*(?:#.*)?$/.test(line)) return line;
    const indent = (/^ */.exec(line) as RegExpExecArray)[0].length;
    while (parents.length && (parents.at(-1) as { indent: number }).indent >= indent) parents.pop();
    const match = /^( *)(?:([A-Za-z0-9_-]+)|"([A-Za-z0-9_-]+)"|'([A-Za-z0-9_-]+)'):(.*)$/.exec(line);
    if (!match) { parents.push({ indent, key: null }); return line; }
    const value = (match[5] as string).trimStart();
    const key = match[2] ?? match[3] ?? match[4];
    const keys = [...parents.map(parent => parent.key), key].join('.');
    const container = /^(?:#.*)?$/.test(value.trim());
    const nestedScalar = parents.some(parent => parent.container === false);
    parents.push({ indent, key, container });
    if (nestedScalar) return line;
    if (!['services.codecov.badgeToken', 'services.sonar.badgeToken'].includes(keys)) return line;
    const scalar = /^(?:"([A-Za-z0-9_-]{6,128})"|'([A-Za-z0-9_-]{6,128})'|([A-Za-z0-9_-]{6,128}))(?=\s*(?:#|$))/.exec(value);
    if (!scalar) return line;
    const start = line.length - value.length;
    return line.slice(0, start) + blankBadgeValue(scalar[0]) + value.slice(scalar[0].length);
  }).join('\n');
}

/** Unreadable manifests admit only the default badge hosts; readable Sonar declarations select their own hosts. */
function badgeHosts(manifestText: string | undefined): Set<string> {
  const hosts = new Set(['codecov.io']);
  let doc;
  try { doc = parseYaml(manifestText as string); } catch { hosts.add('sonarcloud.io'); return hosts; }
  const sonar = doc?.services?.sonar;
  if (sonar?.provider === 'sonarcloud') hosts.add('sonarcloud.io');
  else for (const host of [sonar?.host?.public, sonar?.host?.local]) {
    try { hosts.add(new URL(host).host); } catch { /* Invalid hosts admit nothing. */ }
  }
  return hosts;
}

/** Only token query values in managed Markdown badge images on declared hosts are blanked; links and other parameters remain scanned. */
function readmeBadgeText(text: string, manifestText: string | undefined): string {
  const begin = text.indexOf(README_BLOCK_BEGIN), end = text.indexOf(README_BLOCK_END, begin + README_BLOCK_BEGIN.length);
  if (begin < 0 || end < 0) return text;
  const hosts = badgeHosts(manifestText);
  const start = begin + README_BLOCK_BEGIN.length;
  const block = text.slice(start, end).replace(/!\[[^\]\n]*\]\((https?:\/\/[^\s)]+)\)/g, (image: string, address: string) => {
    let url: URL;
    try { url = new URL(address); } catch { return image; }
    if (!hosts.has(url.host) || url.username || url.password) return image;
    const badgePath = url.host === 'codecov.io' ? url.pathname.endsWith('/graph/badge.svg') : url.pathname === '/api/project_badges/measure';
    if (!badgePath) return image;
    const fragment = address.indexOf('#');
    const queryEnd = fragment < 0 ? address.length : fragment;
    const safe = address.slice(0, queryEnd).replace(/([?&]token=)([^&#)\s]*)/g, (_: string, prefix: string, value: string) => prefix + blankBadgeValue(value));
    return image.replace(address, () => safe + address.slice(queryEnd));
  });
  return text.slice(0, start) + block + text.slice(end);
}

/**
 * What stands in every text one of the patterns can match: the head of a provider's token, the `://` of a connection string, or a word for a secret in a name
 * that is given a value. Nearly every line has none of it, and one look at a whole file then answers for all its lines. A spec holds every pattern to it.
 */
const PROVIDER_HEAD = String.raw`-----BEGIN |AKIA|gh[pousr]_|github_pat_|sk-|xox|AIza|:AA|[sr]k_live_|eyJ|sbp_|sb_|AGE-SECRET|://`;
const WORD = 'passw|passphrase|secret|credential|token|key';
const MAY_HOLD = new RegExp(String.raw`${PROVIDER_HEAD}|password\s|(?:${WORD})[\w$.-]*\s*[:=]`, 'i');
/** In a JSON file a string is read decoded: an escape can stand between the name and its value, and can spell either, or a slash. */
const MAY_HOLD_JSON = new RegExp(String.raw`${PROVIDER_HEAD}|${WORD}|\\[u/]`, 'i');

/** Whole-file secret judgement exempts only declared public badge values and preserves original line numbers and every provider shape. */
export function secretHitsInFile(file: string, fullText: string, { manifestText }: { manifestText?: string | undefined } = {}): { line: number; pattern: string }[] {
  const normalized = file.replaceAll('\\', '/');
  let text = fullText;
  if (/(?:^|\/)\.starcistacks\/application-stacks\.yaml$/.test(normalized)) text = manifestBadgeText(text);
  if (/(?:^|\/)README\.md$/.test(normalized)) text = readmeBadgeText(text, manifestText);
  const mayHold = JSON_FILE.test(file) ? MAY_HOLD_JSON : MAY_HOLD;
  if (!mayHold.test(text)) return [];
  return text.split(/\r?\n/).flatMap((line, index) => (mayHold.test(line) ? secretHits(file, line) : []).map(pattern => ({ line: index + 1, pattern })));
}
