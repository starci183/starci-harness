// font-load.mts - `fe-font-load` FE_FONT_LOAD: the typeface of a web app is loaded by `next/font` from the app's own origin (contexts/app/brand.md).
// One fault that is certain from the source alone, an error in every environment (never localOnly): a Google Fonts URL
// (`//fonts.googleapis.com`, `//fonts.gstatic.com`) in a string, JSX, stylesheet, HTML or SVG file, or either host in a policy: the page
// would fetch its face from another origin. A comment is not judged. The policy is read as the source composes it (a literal, a
// template, a `+`, an array `.join`). The scope of a file is its app (`apps/<app>/`). Paths are side-relative.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadTypescript } from '../../../lib/package-at.mjs';
import { found, readText } from '../read.mjs';
import type { Finding, Parsed, Repo, Ts } from '../rule-types.mjs';

export const FE_FONT_LOAD = 'FE_FONT_LOAD';
const RULE = '(`fe-font-load`, contexts/app/brand.md)';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = /\.(?:[cm]?[jt]sx?)$/u;
const DECLARATION = /\.d\.[cm]?ts$/u;
const MARKUP = /\.(?:css|scss|html?|svg)$/u;
const COMMENT = /\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->/gu;
const GOOGLE_URL = /(?:https?:)?\/\/fonts\.(?:googleapis|gstatic)\.com/iu;
const GOOGLE_HOST = /\bfonts\.(?:googleapis|gstatic)\.com\b/iu;
const RELEVANT = /fonts\.(?:googleapis|gstatic)\.com/iu;
/** Stands in a composed text for a part the source computes. */
const HOLE = '\u0001';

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

const SCRIPT_KINDS: Readonly<Record<string, 'TS' | 'TSX' | 'JSX'>> = { '.ts': 'TS', '.mts': 'TS', '.cts': 'TS', '.tsx': 'TSX' };

/** The line of the first Google Fonts URL of a script, or null. */
function scriptLine(ts: Ts, file: string, text: string): number | null {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind[SCRIPT_KINDS[path.posix.extname(file)] ?? 'JSX']);
  const lineOf = (node: Parsed): number => source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
  let line: number | null = null;
  const visit = (node: Parsed, judged: boolean): void => {
    let inPolicy = judged;
    if ((ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node) || ts.isJsxText(node)) && GOOGLE_URL.test(node.text)) line ??= lineOf(node);
    const policy = judged ? null : composed(ts, node);
    if (policy !== null && /\b(?:default|font)-src\s/iu.test(policy)) {
      inPolicy = true;
      if (GOOGLE_HOST.test(policy)) line ??= lineOf(node);
    }
    ts.forEachChild(node, (child: Parsed) => visit(child, inPolicy));
  };
  visit(source, false);
  return line;
}

/** The Google Fonts line of a stylesheet, HTML or SVG file, its comments blanked. */
function markupLine(text: string): number | null {
  const at = text.replace(COMMENT, (comment) => comment.replace(/[^\n]/gu, ' ')).search(GOOGLE_URL);
  return at < 0 ? null : text.slice(0, at).split('\n').length;
}

/** `fe-font-load` over a front end (`repoRoot` the side folder, `files` side-relative). */
export function fontLoadFindings({ repoRoot, files = [], repo, isRoot = false, inScope = () => true }: { repoRoot: string; files?: readonly string[]; repo: Repo; isRoot?: boolean; inScope?: (file: string) => boolean }): Finding[] {
  if (isRoot || repo?.profile !== 'fe') return [];
  const findings: Finding[] = [];
  let ts: Ts | null | undefined;
  for (const file of [...new Set(files.map((name) => name.replaceAll('\\', '/')))].sort()) {
    const script = SCRIPT.test(file) && !DECLARATION.test(file);
    if ((!script && !MARKUP.test(file)) || !inScope(file)) continue;
    const text = readText(repoRoot, file);
    if (text === null || !RELEVANT.test(text)) continue;
    let line: number | null = null;
    if (!script) line = markupLine(text);
    else {
      ts ??= loadTypescript(repoRoot, HERE);
      if (ts !== null) line = scriptLine(ts, file, text);
    }
    if (line !== null) findings.push(found(FE_FONT_LOAD, file, `${file}:${line} names Google Fonts' servers: the face is served from the app's own origin; load it with \`next/font/google\` in the one brand font module, which fetches it at build, and allow only \`font-src 'self'\` ${RULE}`, { line, fault: 'google-url' }));
  }
  return findings;
}
