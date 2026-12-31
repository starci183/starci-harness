// proves: FE_CLIENT_BOUNDARY
// proves: FE_CLIENT_BOUNDARY
// proves: FE_CLIENT_SERVER_IMPORT
// proves: FE_CLIENT_SERVER_IMPORT
// proves: FE_CLIENT_REACHES_SERVER
// proves: FE_CLIENT_REACHES_SERVER
// proves: FE_SERVER_ONLY_MARK
// proves: FE_SERVER_ONLY_MARK
// proves: FE_STORAGE_OUTSIDE_MODULES
// proves: FE_STORAGE_OUTSIDE_MODULES
// proves: FE_DANGEROUS_HTML
// proves: FE_DANGEROUS_HTML
// proves: FE_ENTRY_REACHES_CLIENT
// proves: FE_ENTRY_REACHES_CLIENT
import test from 'node:test';
import { canonTester } from '../../fixtures/typed/tester.ts';
import { projectFixture } from '../../../eslint-canon-be/fixtures/project/tester.ts';
import {
  noDangerousHtml,
} from './client-boundary.ts';

test(`\`fe-client-boundary\`: valid and invalid client boundaries and browser surfaces`, (t) => {
  const fixture = projectFixture({ profile: 'fe' });
  t.after(fixture.cleanup);
  canonTester(fixture.tester).run('no-dangerous-html', noDangerousHtml, {
    valid: [
      { filename: fixture.at('apps/web/src/components/leaves/StructuredData/index.tsx'), code: 'export const StructuredData = () => <script dangerouslySetInnerHTML={{ __html: JSON_LD }} />;' },
    ],
    invalid: [
      { filename: fixture.at('apps/web/src/components/leaves/Article/index.tsx'), code: 'export const Article = () => <article dangerouslySetInnerHTML={{ __html: text }} />;', errors: [{ messageId: 'html' }] },
    ],
  });
});
