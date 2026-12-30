import js from '@eslint/js';
import tsPlugin from '@typescript-eslint/eslint-plugin';
import * as tsParser from '@typescript-eslint/parser';
import { defineConfig } from 'eslint/config';

/**
 * The runtime's own source and specs. A manifest, a rule catalog or a compose document is read as `any` (`Parsed`), so the rules that follow `any` through the code
 * (no-unsafe-*, restrict-*) are not on; what is on finds a mistake whatever the type. Nothing is disabled inline.
 */
export default defineConfig(
  { ignores: ['**/*.mjs', '**/*.cjs', '**/*.js', '**/*.d.mts', '**/*.d.cts', 'node_modules/**', 'templates/**', 'test/fixtures/**', 'runtime/.runtime/**'] },
  {
    files: ['**/*.mts', '**/*.cts'],
    extends: [js.configs.recommended],
    languageOptions: { parser: tsParser, parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
    linterOptions: { noInlineConfig: true, reportUnusedDisableDirectives: 'error' },
    plugins: { '@typescript-eslint': tsPlugin as never },
    rules: {
      // The compiler judges these with the types: a name that is not defined, an overload (no-redeclare), a value read before it is set.
      'no-undef': 'off',
      'no-redeclare': 'off',
      'no-useless-assignment': 'off',
      // The readers of env files, manifests and terminal output name control characters on purpose.
      'no-control-regex': 'off',
      'no-unused-vars': 'off',
      '@typescript-eslint/no-unused-vars': ['error', { ignoreRestSiblings: true, argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      '@typescript-eslint/consistent-type-imports': ['error', { disallowTypeAnnotations: false }],
      '@typescript-eslint/switch-exhaustiveness-check': ['error', { considerDefaultExhaustiveForUnions: true }],
      '@typescript-eslint/no-floating-promises': ['error', { allowForKnownSafeCalls: [{ from: 'package', package: 'node:test', name: ['test', 'describe', 'suite', 'it'] }] }],
      '@typescript-eslint/no-misused-promises': 'error',
      '@typescript-eslint/await-thenable': 'error',
      '@typescript-eslint/prefer-promise-reject-errors': ['error', { allowThrowingUnknown: true, allowThrowingAny: true }],
      '@typescript-eslint/no-duplicate-type-constituents': 'error',
      // A sort without a compare function puts 10 before 9.
      '@typescript-eslint/require-array-sort-compare': 'error',
      // Sonar's security gate (S2245) refuses Math.random; node:crypto randomInt or randomBytes take its place.
      'no-restricted-properties': ['error', { object: 'Math', property: 'random', message: 'use randomInt or randomBytes of node:crypto (Sonar S2245)' }],
    },
  },
  {
    // A spec sorts what it compares with a written list; the order only has to be the same on both sides.
    files: ['**/*.spec.mts'],
    rules: { '@typescript-eslint/require-array-sort-compare': 'off' },
  },
);
