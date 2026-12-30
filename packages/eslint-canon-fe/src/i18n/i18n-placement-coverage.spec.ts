// proves: FE_I18N_PLACEMENT
// proves: FE_I18N_PLACEMENT
// proves: FE_I18N_NAVIGATION
// proves: FE_I18N_NAVIGATION
// proves: FE_I18N_FORMATTER
// proves: FE_I18N_FORMATTER
import test from 'node:test';
import tsParser from '@typescript-eslint/parser';
import { RuleTester } from 'eslint';
import { at, canonTester, fixtureHfs, WEB_FE_DECLARATION } from '../../fixtures/typed/tester.ts';
import { noNativeAnchor, noSecondI18nStack } from '../boundary/next-conventions.ts';
import { useIntlFormatter } from '../code/formatting.ts';

test(`locale-owned i18n passes while misplaced locale stacks, navigation and formatting fail`, () => {
  const tester = canonTester(new RuleTester({
    languageOptions: { parser: tsParser, ecmaVersion: 2022, sourceType: 'module' },
    settings: { starci: { hfs: fixtureHfs(WEB_FE_DECLARATION) } },
  }));
  const block = at('apps/web/src/components/blocks/Nav/index.tsx');
  tester.run('no-second-i18n-stack', noSecondI18nStack, {
    valid: [{ filename: block, code: 'import { useTranslations } from "next-intl";' }],
    invalid: [{ filename: block, code: 'import { t } from "@lingui/core";', errors: [{ messageId: 'stack' }] }],
  });
  tester.run('no-native-anchor', noNativeAnchor, {
    valid: [{ filename: block, code: 'const Nav = () => <Link href={routes.home()} />;' }],
    invalid: [{ filename: block, code: 'const Nav = () => <a href="/projects" />;', errors: [{ messageId: 'internal' }] }],
  });
  tester.run('use-intl-formatter', useIntlFormatter, {
    valid: [{ filename: block, code: 'const Nav = () => <p>{format.number(total)}</p>;' }],
    invalid: [{ filename: block, code: 'const label = total.toLocaleString("en-US");', errors: [{ messageId: 'method' }] }],
  });
});
