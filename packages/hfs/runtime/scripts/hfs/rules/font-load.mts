// font-load.mts - `fe-font-load` FE_FONT_LOAD: the typeface of a web app is loaded by `next/font` from the app's own origin (contexts/media/brand/typeface-module.yaml).
// Three faults that are certain from the source alone, each an error in every environment (never localOnly):
//   - a Google Fonts URL (`//fonts.googleapis.com`, `//fonts.gstatic.com`) in a string, JSX, stylesheet, HTML or SVG file, or either host in a policy: the page
//     would fetch its face from another origin. A comment is not judged.
//   - a `next/font/google` call whose literal `subsets` leaves out `vietnamese` in an app that speaks Vietnamese (a `messages/vi.json` catalog, or `<html lang="vi">`).
//   - a Content-Security-Policy of a page that refuses the app's own font files: `font-src`, else `default-src`, allows neither 'self' nor every origin, while the app uses
//     `next/font`. The policy is read as the source composes it (a literal, a template, a `+`, an array `.join`). It is a page's when its `script-src` runs the app's own
//     files ('self', a nonce, a hash or 'strict-dynamic'): the policy of an API answer or of a mail drawn in a frame has none and is lawful. A computed source is not judged.
// The scope of a file is its app (`apps/<app>/`); a file outside every app is shared by all of them. Paths are side-relative.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadTypescript } from '../../lib/package-at.mjs';
import { found, readText } from './read.mjs';
import type { Finding, Parsed, Repo, Ts } from './rule-types.mjs';

export const FE_FONT_LOAD = 'FE_FONT_LOAD';
const RULE = '(`fe-font-load`, contexts/media/brand/typeface-module.yaml)';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = /\.(?:[cm]?[jt]sx?)$/u;
const DECLARATION = /\.d\.[cm]?ts$/u;
const MARKUP = /\.(?:css|scss|html?|svg)$/u;
const COMMENT = /\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->/gu;
const GOOGLE_URL = /(?:https?:)?\/\/fonts\.(?:googleapis|gstatic)\.com/iu;
const GOOGLE_HOST = /\bfonts\.(?:googleapis|gstatic)\.com\b/iu;
const RELEVANT = /next\/font|fonts\.(?:googleapis|gstatic)\.com|default-src|font-src/iu;
const VI_CATALOG = /(?:^|\/)messages\/vi(?:\.json$|\/)/u;
const VI_DOCUMENT = /<html\b[^>]*\blang=(?:\{\s*)?["']vi["']/u;
/** Stands in a composed text for a part the source computes. */
const HOLE = '\u0001';

/** The app of a side-relative path, or '' for a file every app shares. */
const appOf = (file: string): string => /^apps\/(?<app>[^/]+)\//u.exec(file)?.groups?.['app'] ?? '';
/** Whether what `apps` holds (app names, '' for shared) reaches `file`. */
const reaches = (apps: ReadonlySet<string>, file: string): boolean => apps.size > 0 && (appOf(file) === '' || apps.has('') || apps.has(appOf(file)));

/** The text a string expression composes, with HOLE for each computed part; null when the node composes no text. */
function composed(ts: Ts, node: Parsed): string | null {
  if (ts.isStringLiteralLike(node)) return node.text;
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node)) return composed(ts, node.expression);
  if (ts.isTemplateExpression(node)) return node.head.text + node.templateSpans.map((span: Parsed) => (composed(ts, span.expression) ?? HOLE) + span.literal.text).join('');
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const [left, right] = [composed(ts, node.left), composed(ts, node.right)];
    return left === null && right === null ? null : (left ?? HOLE) + (right ?? HOLE);
  }
  if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'join' && ts.isArrayLiteralExpression(node.expression.expression)) {
    const separator = node.arguments[0] === undefined ? ',' : composed(ts, node.arguments[0]);
    return separator === null ? null : node.expression.expression.elements.map((element: Parsed) => composed(ts, element) ?? HOLE).join(separator);
  }
  return null;
}

/** Why a composed policy refuses the font files of the page's own origin, or null when it allows them, is no page's policy or cannot be read. */
export function refusedFonts(policy: string): string | null {
  const directives = new Map<string, string[]>();
  for (const part of policy.split(';')) {
    const [name = '', ...sources] = part.trim().split(/\s+/u);
    if (name.includes(HOLE)) return null;
    if (name !== '' && !directives.has(name.toLowerCase())) directives.set(name.toLowerCase(), sources.map((source) => source.toLowerCase()));
  }
  if (!(directives.get('script-src') ?? []).some((source) => /^'(?:self'|strict-dynamic'|nonce-|sha(?:256|384|512)-)/u.test(source))) return null;
  const name = directives.has('font-src') ? 'font-src' : 'default-src';
  const sources = directives.get(name);
  if (sources === undefined || sources.some((source) => source.includes(HOLE) || ["'self'", '*', 'https:', 'http:'].includes(source))) return null;
  return name === 'font-src' ? `its font-src is \`${sources.join(' ')}\`` : `it has no font-src and its default-src is \`${sources.join(' ')}\``;
}

interface FileFacts {
  file: string;
  /** Line of the first Google Fonts URL, or null. */
  google: number | null;
  usesNextFont: boolean;
  /** Each `next/font/google` call that lists its subsets without `vietnamese`. */
  noVietnamese: { face: string; line: number }[];
  refused: { why: string; line: number }[];
}

const SCRIPT_KINDS: Readonly<Record<string, 'TS' | 'TSX' | 'JSX'>> = { '.ts': 'TS', '.mts': 'TS', '.cts': 'TS', '.tsx': 'TSX' };

/** The literal `subsets` of a font call, or null when the call names none or computes them. */
function subsetsOf(ts: Ts, call: Parsed): string[] | null {
  const options = call.arguments[0];
  if (options === undefined || !ts.isObjectLiteralExpression(options)) return null;
  const property = options.properties.find((entry: Parsed) => ts.isPropertyAssignment(entry) && (ts.isIdentifier(entry.name) || ts.isStringLiteral(entry.name)) && entry.name.text === 'subsets') as Parsed;
  let value = property?.initializer;
  while (value !== undefined && (ts.isAsExpression(value) || ts.isSatisfiesExpression(value))) value = value.expression;
  if (value === undefined || !ts.isArrayLiteralExpression(value) || !value.elements.every((element: Parsed) => ts.isStringLiteralLike(element))) return null;
  return value.elements.map((element: Parsed) => element.text);
}

function scriptFacts(ts: Ts, file: string, text: string): FileFacts {
  const facts: FileFacts = { file, google: null, usesNextFont: false, noVietnamese: [], refused: [] };
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind[SCRIPT_KINDS[path.posix.extname(file)] ?? 'JSX']);
  const lineOf = (node: Parsed): number => source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
  const faces = new Map<string, string>();
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier) || !/^next\/font\/(?:google|local)$/u.test(statement.moduleSpecifier.text)) continue;
    facts.usesNextFont = true;
    const named = statement.importClause?.namedBindings;
    if (statement.moduleSpecifier.text === 'next/font/google' && named !== undefined && ts.isNamedImports(named)) for (const element of named.elements) faces.set(element.name.text, (element.propertyName ?? element.name).text);
  }
  const visit = (node: Parsed, judged: boolean): void => {
    let inPolicy = judged;
    if ((ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node) || ts.isJsxText(node)) && GOOGLE_URL.test(node.text)) facts.google ??= lineOf(node);
    const policy = judged ? null : composed(ts, node);
    if (policy !== null && /\b(?:default|font)-src\s/iu.test(policy)) {
      inPolicy = true;
      if (GOOGLE_HOST.test(policy)) facts.google ??= lineOf(node);
      const why = refusedFonts(policy);
      if (why !== null) facts.refused.push({ why, line: lineOf(node) });
    }
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && faces.has(node.expression.text)) {
      const subsets = subsetsOf(ts, node);
      if (subsets !== null && !subsets.includes('vietnamese')) facts.noVietnamese.push({ face: faces.get(node.expression.text) as string, line: lineOf(node) });
    }
    ts.forEachChild(node, (child: Parsed) => visit(child, inPolicy));
  };
  visit(source, false);
  return facts;
}

/** The Google Fonts line of a stylesheet, HTML or SVG file, its comments blanked. */
function markupFacts(file: string, text: string): FileFacts {
  const at = text.replace(COMMENT, (comment) => comment.replace(/[^\n]/gu, ' ')).search(GOOGLE_URL);
  return { file, google: at < 0 ? null : text.slice(0, at).split('\n').length, usesNextFont: false, noVietnamese: [], refused: [] };
}

/** `fe-font-load` over a front end (`repoRoot` the side folder, `files` side-relative). */
export function fontLoadFindings({ repoRoot, files = [], repo, isRoot = false, inScope = () => true }: { repoRoot: string; files?: readonly string[]; repo: Repo; isRoot?: boolean; inScope?: (file: string) => boolean }): Finding[] {
  if (isRoot || repo?.profile !== 'fe') return [];
  const tracked = [...new Set(files.map((file) => file.replaceAll('\\', '/')))].sort();
  const vietnamese = new Set(tracked.filter((file) => VI_CATALOG.test(file)).map(appOf));
  const facts: FileFacts[] = [];
  let ts: Ts | null | undefined;
  for (const file of tracked) {
    const script = SCRIPT.test(file) && !DECLARATION.test(file);
    if (!script && !MARKUP.test(file)) continue;
    const text = readText(repoRoot, file);
    if (text === null) continue;
    if (script && VI_DOCUMENT.test(text)) vietnamese.add(appOf(file));
    if (!RELEVANT.test(text)) continue;
    if (!script) { facts.push(markupFacts(file, text)); continue; }
    ts ??= loadTypescript(repoRoot, HERE);
    if (ts !== null) facts.push(scriptFacts(ts, file, text));
  }
  const loading = new Set(facts.filter((entry) => entry.usesNextFont).map((entry) => appOf(entry.file)));
  const findings: Finding[] = [];
  for (const { file, google, noVietnamese, refused } of facts) {
    if (!inScope(file)) continue;
    if (google !== null) findings.push(found(FE_FONT_LOAD, file, `${file}:${google} names Google Fonts' servers: the face is served from the app's own origin; load it with \`next/font/google\` in the one brand font module, which fetches it at build, and allow only \`font-src 'self'\` ${RULE}`, { line: google, fault: 'google-url' }));
    if (reaches(vietnamese, file)) {
      for (const { face, line } of noVietnamese) findings.push(found(FE_FONT_LOAD, file, `${file}:${line} loads ${face} without the \`vietnamese\` subset in an app that speaks Vietnamese: its marked letters are not preloaded and are drawn in the fallback face first; write \`subsets: ["latin", "vietnamese"]\` ${RULE}`, { line, fault: 'no-vietnamese' }));
    }
    if (reaches(loading, file)) {
      for (const { why, line } of refused) findings.push(found(FE_FONT_LOAD, file, `${file}:${line} is a page policy that refuses the app's own font files (${why}) while the app loads its face with \`next/font\`: the browser drops every font file and draws the page in the system face; add \`font-src 'self'\` ${RULE}`, { line, fault: 'policy' }));
    }
  }
  return findings;
}
