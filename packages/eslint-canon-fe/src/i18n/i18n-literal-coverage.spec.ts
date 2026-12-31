// proves: FE_I18N_LITERAL
// proves: FE_I18N_LITERAL
import test from 'node:test';
import tsParser from '@typescript-eslint/parser';
import { RuleTester } from 'eslint';
import { at, canonTester, fixtureHfs, WEB_FE_DECLARATION } from '../../fixtures/tester.ts';
import { noCopyResolutionBelowBlock, noHardcodedCopy } from './translation.ts';

test(`translated display copy and locale metadata pass; literal copy and lower-tier resolution fail`, () => {
  const tester = canonTester(new RuleTester({
    languageOptions: { parser: tsParser, ecmaVersion: 2022, sourceType: 'module' },
    settings: { starci: { hfs: fixtureHfs(WEB_FE_DECLARATION) } },
  }));
  const block = at('apps/web/src/components/blocks/Feed/index.tsx');
  const leaf = at('apps/web/src/components/leaves/Input/index.tsx');
  tester.run('no-hardcoded-copy', noHardcodedCopy, {
    valid: [{ filename: block, code: 'const E = () => <p>{t("empty")}</p>;' }],
    invalid: [{ filename: block, code: 'const E = () => <p>Nothing to show yet</p>;', errors: [{ messageId: 'text' }] }],
  });
  tester.run('no-copy-resolution-below-block', noCopyResolutionBelowBlock, {
    valid: [{ filename: leaf, code: 'const E = ({ props }) => <input placeholder={props.placeholder} />;' }],
    invalid: [{ filename: leaf, code: 'const t = useTranslations("input");', errors: [{ messageId: 'resolves' }] }],
  });
});
