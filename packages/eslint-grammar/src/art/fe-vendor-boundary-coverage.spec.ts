// proves: FE_VENDOR_BOUNDARY
// proves: FE_VENDOR_BOUNDARY
import test from 'node:test';
import tsParser from '@typescript-eslint/parser';
import { RuleTester } from 'eslint';
import { at, fixtureHfs } from '../../../eslint-canon-fe/fixtures/typed/tester.ts';
import { noIconSizeClass } from './icon.ts';
import { destructiveMenuEntryNeedsDangerTone } from '../row/menu-entries.ts';

test(`valid vendor owners pass and invalid vendor boundaries are rejected`, () => {
  const tester = new RuleTester({
    languageOptions: { parser: tsParser, ecmaVersion: 2022, sourceType: 'module', parserOptions: { ecmaFeatures: { jsx: true } } },
    settings: { starci: { hfs: fixtureHfs(undefined) } },
  });
  tester.run('no-icon-size-class', noIconSizeClass, {
    valid: [{ filename: at('apps/web/src/components/blocks/Feed/component.tsx'), code: 'const E = () => <FireIcon />;' }],
    invalid: [{ filename: at('apps/web/src/components/blocks/Feed/component.tsx'), code: 'const E = () => <FireIcon className="size-5" />;', errors: [{ messageId: 'size' }] }],
  });
  tester.run('destructive-menu-entry-needs-danger-tone', destructiveMenuEntryNeedsDangerTone, {
    valid: [{ filename: at('apps/web/src/components/blocks/Feed/component.tsx'), code: "const M = () => <DropdownMenu entries={[{ id: 'sign-out', label: 'Sign out', tone: 'danger' }]} />;" }],
    invalid: [{ filename: at('apps/web/src/components/blocks/Feed/component.tsx'), code: "const M = () => <DropdownMenu entries={[{ id: 'sign-out', label: 'Sign out' }]} />;", errors: [{ messageId: 'tone' }] }],
  });
});
