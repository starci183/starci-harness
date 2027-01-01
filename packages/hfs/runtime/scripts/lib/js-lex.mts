// js-lex.mts - reads a JavaScript, TypeScript or stylesheet source as three layers: its code, its comments and its string contents.
// A scanner that looks for a spelling in text (a bypass marker, a command in a string) needs to know which layer the spelling is in: a marker
// quoted inside a string or a template literal is data, a marker at the start of a comment is a directive, a marker in code is a call.
// One pass, no dependency, no AST: strings (single, double, template with nested `${}`), line and block comments and regular expression
// literals are told apart by the previous significant character; a `)` that closes an `if`, `while`, `for` or `with` head is followed by a
// statement, so a `/` after it opens a regular expression. A line ends at \n, \r, U+2028 and U+2029, as in JavaScript. A quote with no closing
// quote on its line is not a string (an apostrophe in JSX text or prose), so it cannot swallow a comment behind it.
const REGEX_AFTER = new Set(['', '(', ',', '=', ':', '[', '!', '&', '|', '?', '{', '}', ';', '+', '-', '*', '%', '<', '>', '~', '^']);
const REGEX_KEYWORDS = new Set(['return', 'typeof', 'case', 'delete', 'void', 'throw', 'in', 'of', 'else', 'yield', 'await']);
const HEAD_KEYWORDS = new Set(['if', 'while', 'for', 'with']);
const LINE_SEPARATOR = String.fromCodePoint(0x2028);
const PARAGRAPH_SEPARATOR = String.fromCodePoint(0x2029);
const LINE_BREAKS = new Set(['\n', '\r', LINE_SEPARATOR, PARAGRAPH_SEPARATOR]);
const LINE_SPLIT = new RegExp(String.raw`\r\n|[\n\r${LINE_SEPARATOR}${PARAGRAPH_SEPARATOR}]`);
const isBreak = (char: string | undefined): boolean => char !== undefined && LINE_BREAKS.has(char);

/** One physical line of a comment: its text without the opener, and whether it is the first/last line of a block comment. */
export interface LexComment { line: number; text: string; first: boolean; last: boolean; block: boolean }
/** One string (or template piece): its line, its offset after the opening quote and its content. */
export interface LexString { line: number; at: number; text: string }
/** The three layers of a source. */
export interface LexedSource { code: string; comments: LexComment[]; strings: LexString[] }
/** The kind of source: stylesheet, stylesheet with line comments, or script. */
export type LexLanguage = 'css' | 'scss' | 'script';

/** What `kind` of source this is: `css` has block comments only, `scss` and `less` add line comments, anything else is script. */
export const langOf = (file: string): LexLanguage => {
  if (file.endsWith('.css')) return 'css';
  if (/\.(?:scss|less)$/.test(file)) return 'scss';
  return 'script';
};

const NOT_A_BREAK = new RegExp(String.raw`[^\n\r${LINE_SEPARATOR}${PARAGRAPH_SEPARATOR}]`, 'g');
const HAS_BREAK = new RegExp(String.raw`[\n\r${LINE_SEPARATOR}${PARAGRAPH_SEPARATOR}]`);
const blank = (text: string): string => (HAS_BREAK.test(text) ? text.replace(NOT_A_BREAK, ' ') : ' '.repeat(text.length));

/** What a character means to the reader, by its code: nothing (a plain character of the code), a blank, a break of the line, or one that may open another layer. */
const PLAIN = 0, BLANK = 1, BREAK = 2, OPENER = 3, BRACKET = 4;
const ASCII = Uint8Array.from({ length: 128 }, (_, code) => {
  const char = String.fromCodePoint(code);
  if (isBreak(char)) return BREAK;
  if (/\s/.test(char)) return BLANK;
  if ('/"\'`'.includes(char)) return OPENER;
  return char === '(' || char === ')' ? BRACKET : PLAIN;
});
const meaningOf = (code: number): number => {
  if (code < 128) return ASCII[code] as number;
  if (code === 0x2028 || code === 0x2029) return BREAK;
  return /\s/.test(String.fromCharCode(code)) ? BLANK : PLAIN;
};
const isWordCode = (code: number): boolean => (code >= 97 && code <= 122) || (code >= 65 && code <= 90) || (code >= 48 && code <= 57) || code === 95 || code === 36;

const SLASH = 47, STAR = 42, BACKSLASH = 92, DOLLAR = 36, OPEN_BRACE = 123, CLOSE_BRACE = 125, BACKTICK = 96, CARRIAGE = 13, FEED = 10;

/** Reads one source. The code is never built a character at a time: a run of it is one slice, and what is no code is one blank piece. */
class Reader {
  private readonly text: string;
  private at = 0;
  private line = 1;
  private readonly pieces: string[] = [];
  private readonly comments: LexComment[] = [];
  private readonly strings: LexString[] = [];
  /** Where the run of code being read began. */
  private codeFrom = 0;
  private lastSignificant = '';
  /** The last character of the code that is no blank, and where its run of code began: a word ends there. */
  private lastAt = -1;
  private lastRun = 0;
  private readonly heads: boolean[] = [];
  private headClosed = false;
  private readonly isScript: boolean;
  private readonly hasLineComments: boolean;

  constructor(text: string, lang: string) {
    this.text = text;
    this.isScript = lang === 'script';
    this.hasLineComments = lang !== 'css';
  }

  /** Consumes the source up to `end` as no code: blanked in the code, its lines counted. */
  private skipTo(end: number): void {
    const { text, at } = this;
    if (this.codeFrom < at) this.pieces.push(text.slice(this.codeFrom, at));
    const piece = text.slice(at, end);
    this.pieces.push(blank(piece));
    if (HAS_BREAK.test(piece)) {
      for (let index = 0; index < piece.length; index += 1) {
        if (piece[index] === '\r' && piece[index + 1] === '\n') continue;
        if (isBreak(piece[index])) this.line += 1;
      }
    }
    this.at = end;
    this.codeFrom = end;
  }

  /** The word the code ends with, blanks and everything blanked out behind it left aside. */
  private lastWord(): string {
    let start = this.lastAt + 1;
    while (start > this.lastRun && isWordCode(this.text.charCodeAt(start - 1))) start -= 1;
    return this.text.slice(start, this.lastAt + 1);
  }

  /** One character of the code that is no blank. */
  private significant(char: string): void {
    this.headClosed = false;
    // Which parenthesis closes the head of an if, while, for or with: a statement, and so possibly a regular expression, follows it.
    if (char === '(') this.heads.push(HEAD_KEYWORDS.has(this.lastWord()));
    else if (char === ')') this.headClosed = this.heads.pop() === true;
    this.lastSignificant = char;
    this.lastAt = this.at;
    this.lastRun = this.codeFrom;
    this.at += 1;
  }

  private regexAllowed(): boolean {
    if (this.lastSignificant === ')') return this.headClosed;
    return REGEX_AFTER.has(this.lastSignificant) || REGEX_KEYWORDS.has(this.lastWord());
  }

  private lineComment(): void {
    const { text, at } = this;
    let stop = at;
    while (stop < text.length && meaningOf(text.charCodeAt(stop)) !== BREAK) stop += 1;
    this.comments.push({ line: this.line, text: text.slice(at + 2, stop), first: true, last: true, block: false });
    this.skipTo(stop);
  }

  private blockComment(): void {
    const { text, at } = this;
    const close = text.indexOf('*/', at + 2);
    const stop = close < 0 ? text.length : close + 2;
    const body = text.slice(at + 2, close < 0 ? stop : close);
    const lines = body.split(LINE_SPLIT);
    lines.forEach((piece, index) => this.comments.push({ line: this.line + index, text: piece, first: index === 0, last: index === lines.length - 1, block: true }));
    this.skipTo(stop);
  }

  private quoted(quote: string): void {
    const { text, at } = this, mark = quote.charCodeAt(0);
    let end = at + 1;
    while (end < text.length) {
      const code = text.charCodeAt(end);
      if (code === mark || meaningOf(code) === BREAK) break;
      end += code === BACKSLASH ? 2 : 1;
    }
    if (text.charCodeAt(end) !== mark) { this.significant(quote); return; }
    this.strings.push({ line: this.line, at: at + 1, text: text.slice(at + 1, end) });
    this.skipTo(end + 1);
    this.lastSignificant = quote;
  }

  private regex(): void {
    const { text } = this;
    let end = this.at + 1;
    let inClass = false;
    while (end < text.length && !isBreak(text[end])) {
      const char = text[end];
      if (char === '\\') end += 1;
      else if (char === '[') inClass = true;
      else if (char === ']') inClass = false;
      else if (char === '/' && !inClass) break;
      end += 1;
    }
    if (text[end] !== '/') { this.significant('/'); return; }
    end += 1;
    while (/[a-z]/i.test(text[end] ?? '')) end += 1;
    this.skipTo(end);
    this.lastSignificant = '/';
  }

  /** A template literal: the text pieces are strings, each `${ ... }` is code again. */
  private template(): void {
    const { text } = this;
    this.skipTo(this.at + 1);
    let from = this.at, end = from;
    // A piece counts each break of its text by itself, a carriage return before a line feed too.
    const flush = (): void => {
      const piece = text.slice(from, end);
      if (this.at < end) {
        this.pieces.push(blank(piece));
        for (let index = from; index < end; index += 1) if (meaningOf(text.charCodeAt(index)) === BREAK) this.line += 1;
        this.at = end;
        this.codeFrom = end;
      }
      this.strings.push({ line: this.line, at: from, text: piece });
    };
    while (end < text.length) {
      const code = text.charCodeAt(end);
      if (code === BACKTICK) break;
      if (code === BACKSLASH) { end += 2; continue; }
      if (code === DOLLAR && text.charCodeAt(end + 1) === OPEN_BRACE) {
        flush();
        this.skipTo(end + 2);
        this.expression();
        from = this.at;
        end = from;
        continue;
      }
      end += 1;
    }
    flush();
    if (text.charCodeAt(this.at) === BACKTICK) this.skipTo(this.at + 1);
    this.lastSignificant = '`';
  }

  /** Code up to the `}` that closes the current `${`. */
  private expression(): void {
    let depth = 0;
    while (this.at < this.text.length) {
      const code = this.text.charCodeAt(this.at);
      if (code === CLOSE_BRACE && depth === 0) { this.skipTo(this.at + 1); return; }
      if (code === OPEN_BRACE) depth += 1;
      else if (code === CLOSE_BRACE) depth -= 1;
      this.step();
    }
  }

  private step(): void {
    const code = this.text.charCodeAt(this.at);
    const meaning = meaningOf(code);
    if (meaning === BLANK) this.at += 1;
    else if (meaning === BREAK) {
      if (!(code === CARRIAGE && this.text.charCodeAt(this.at + 1) === FEED)) this.line += 1;
      this.at += 1;
    } else if (meaning === OPENER) this.opener(code);
    else if (meaning === BRACKET) this.significant(code === 40 ? '(' : ')');
    else {
      this.headClosed = false;
      this.lastSignificant = this.text.charAt(this.at);
      this.lastAt = this.at;
      this.lastRun = this.codeFrom;
      this.at += 1;
    }
  }

  private opener(code: number): void {
    const char = this.text.charAt(this.at);
    if (code === SLASH) {
      const next = this.text.charCodeAt(this.at + 1);
      if (next === STAR) this.blockComment();
      else if (next === SLASH && this.hasLineComments) this.lineComment();
      else if (this.isScript && this.regexAllowed()) this.regex();
      else this.significant(char);
    } else if (code !== BACKTICK) this.quoted(char);
    else if (this.isScript) this.template();
    else this.significant(char);
  }

  run(): LexedSource {
    while (this.at < this.text.length) this.step();
    if (this.codeFrom < this.text.length) this.pieces.push(this.text.slice(this.codeFrom));
    return { code: this.pieces.join(''), comments: this.comments, strings: this.strings };
  }
}

/**
 * `text` as { code, comments, strings }. `code` is the source with every comment, string and regular expression blanked (same length, same
 * lines); `comments` are { line, text, first, last } per physical line of each comment (the text without its opener; `first` and `last`
 * mark the ends of a block comment); `strings` are { line, at, text } per string or template piece, the content without its quotes and its offset.
 */
export const lexSource = (text?: unknown, lang: string = 'script'): LexedSource => new Reader(String(text ?? ''), lang).run();

/** `text` as its physical lines (a line ends at \n, \r\n, \r, U+2028 and U+2029). */
export const splitLines = (text?: unknown): string[] => String(text ?? '').split(LINE_SPLIT);
