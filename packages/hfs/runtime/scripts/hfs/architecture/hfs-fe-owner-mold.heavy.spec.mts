// proves: FE_STACK_FORBIDDEN, FE_I18N_PLACEMENT, FE_I18N_NAVIGATION, FE_FONT_LOAD, FE_PAGE_METADATA_MISSING
import test from 'node:test';
import { assertMoldCases } from '../../../../test/helpers/fe-mold-fixture.mjs';

const CHECKS: Record<string, string> = {
  'fe-stack-import': 'feStackImport', 'no-second-i18n-stack': 'feSecondI18nStack', 'i18n-stack-in-one-module': 'feI18nModule',
  'navigation-from-intl': 'feNavigation', 'next-font-owner': 'feFontOwner', 'page-exports-metadata': 'fePageMetadata',
};

test('the owner molds answer every case of the stack, i18n, font and page rules', (t) => assertMoldCases(t, 'fe-owner-mold', (rule) => CHECKS[rule] as string, { renames: true }));
