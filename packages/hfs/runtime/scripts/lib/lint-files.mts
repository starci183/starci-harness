// lint-files.mts - the files the canon of each side lints, as globs relative to the side root. HFS judges the molds over this same set, so a
// rule that moves from Lint to HFS loses no file. The canon configs name the same globs; a spec holds the two together.
import { braceVariants, globExpression } from './glob.mjs';

/** What the canon of one side judges, and what it never reads. */
export interface LintScope {
  readonly files: readonly string[];
  readonly ignores: readonly string[];
}

/** The back end lints every script file of the side; the front end the product source of its apps and packages. */
export const LINT_SCOPES: Readonly<Record<'be' | 'fe', LintScope>> = Object.freeze({
  be: Object.freeze({
    files: Object.freeze(['**/*.{ts,mts,cts,js,mjs,cjs}']),
    ignores: Object.freeze(['dist/**', 'apps/*/dist/**', 'coverage/**', '**/node_modules/**']),
  }),
  fe: Object.freeze({
    files: Object.freeze(['apps/*/src/**/*.{ts,tsx}', 'packages/*/src/**/*.{ts,tsx}']),
    ignores: Object.freeze(['**/node_modules/**', '**/.next/**', '**/dist/**', '**/coverage/**', '**/__generated__/**', '.starci/**']),
  }),
});

const compiled = new Map<readonly string[], RegExp[]>();
function matches(globs: readonly string[], rel: string): boolean {
  let expressions = compiled.get(globs);
  if (!expressions) {
    expressions = globs.flatMap(braceVariants).map(globExpression);
    compiled.set(globs, expressions);
  }
  return expressions.some((expression) => expression.test(rel));
}

/** Whether the canon of the side lints a side-relative path. A path outside the side is not of this side's scope. */
export function isLinted(side: 'be' | 'fe', rel: string): boolean {
  const scope = LINT_SCOPES[side];
  return !rel.startsWith('../') && matches(scope.files, rel) && !matches(scope.ignores, rel);
}
