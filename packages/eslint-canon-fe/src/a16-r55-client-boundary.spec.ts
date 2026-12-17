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
import { canonTester } from '../fixtures/typed/tester.ts';
import { projectFixture } from '../../eslint-canon-be/fixtures/project/tester.ts';
import {
  clientNoServerImport,
  noDangerousHtml,
  serverModuleMarksServerOnly,
  useClientOnlyAtBoundary,
  webStorageOnlyInModules,
} from './client-boundary.ts';
import { rules as graphRules } from './project-graph.ts';
import { PACKAGE_ENTRY_DECLARATION, PACKAGE_ENTRY_FILES } from '../fixtures/typed/package-entries.ts';
import type { Rule, Rules } from "./lib/rule.ts";

/** The published rule called `name`; a missing one fails the spec. */
const named = (published: Rules, rule: string): Rule => {
  const found = published[rule]
  if (!found) throw new Error(`no rule ${rule}`)
  return found
};

test(`R55: valid and invalid client boundaries and browser surfaces`, (t) => {
  const fixture = projectFixture({ profile: 'fe' });
  t.after(fixture.cleanup);
  canonTester(fixture.tester).run('use-client-only-at-boundary', useClientOnlyAtBoundary, {
    valid: [
      { filename: fixture.at('apps/web/src/components/blocks/Feed/index.tsx'), code: '"use client"; export const Feed = () => null;' },
      { filename: fixture.at('apps/web/src/features/pages/Home/index.tsx'), code: 'export const Home = () => null;' },
      // A page owner stays a server component and renders the client block that carries the directive.
      { filename: fixture.at('apps/web/src/features/pages/Home/index.tsx'), code: 'import { Feed } from "@/components/blocks/Feed"; export const Home = () => <Feed />;' },
    ],
    invalid: [
      { filename: fixture.at('apps/web/src/features/pages/Home/index.tsx'), code: '"use client"; export const Home = () => null;', errors: [{ messageId: 'slot', data: { slot: 'page owner' } }] },
      { filename: fixture.at('apps/web/src/features/layouts/Shell/index.tsx'), code: '"use client"; export const Shell = () => null;', errors: [{ messageId: 'slot', data: { slot: 'layout owner' } }] },
      { filename: fixture.at('apps/web/src/app/page.tsx'), code: '"use client"; export default function Page() { return null; }', errors: [{ messageId: 'slot' }] },
      { filename: fixture.at('apps/web/src/components/blocks/Feed/component.tsx'), code: '"use client"; export const FeedView = () => null;', errors: [{ messageId: 'elsewhere' }] },
    ],
  });
  canonTester(fixture.tester).run('client-no-server-import', clientNoServerImport, {
    valid: [
      { filename: fixture.at('apps/web/src/components/blocks/Feed/index.tsx'), code: '"use client"; import type { NextRequest } from "next/server";' },
      { filename: fixture.at('apps/web/src/features/pages/Home/index.tsx'), code: 'import { headers } from "next/headers";' },
    ],
    invalid: [
      { filename: fixture.at('apps/web/src/components/blocks/Feed/index.tsx'), code: '"use client"; import { headers } from "next/headers";', errors: [{ messageId: 'server' }] },
      { filename: fixture.at('apps/web/src/components/blocks/Feed/index.tsx'), code: '"use client"; import fs from "node:fs";', errors: [{ messageId: 'server' }] },
    ],
  });
  canonTester(fixture.tester).run('server-module-marks-server-only', serverModuleMarksServerOnly, {
    valid: [
      { filename: fixture.at('apps/web/src/modules/session/read-session.ts'), code: 'import "server-only"; import { headers } from "next/headers"; export const readSession = () => headers();' },
      { filename: fixture.at('apps/web/src/modules/session/read-session.ts'), code: 'import type { NextRequest } from "next/server"; export type SessionRequest = NextRequest;' },
    ],
    invalid: [
      { filename: fixture.at('apps/web/src/modules/session/read-session.ts'), code: 'import { headers } from "next/headers"; export const readSession = () => headers();', errors: [{ messageId: 'mark' }] },
      { filename: fixture.at('apps/web/src/modules/session/read-session.ts'), code: 'import { headers } from "next/headers"; import "server-only"; export const readSession = () => headers();', errors: [{ messageId: 'mark' }] },
    ],
  });
  canonTester(fixture.tester).run('web-storage-only-in-modules', webStorageOnlyInModules, {
    valid: [
      { filename: fixture.at('apps/web/src/modules/storage/index.ts'), code: 'export const readTheme = () => window.localStorage.getItem("theme");' },
    ],
    invalid: [
      { filename: fixture.at('apps/web/src/components/blocks/Feed/index.tsx'), code: 'const theme = window.localStorage.getItem("theme");', errors: [{ messageId: 'storage' }] },
      { filename: fixture.at('apps/web/src/hooks/session/useSession.ts'), code: 'sessionStorage.setItem("session", "value");', errors: [{ messageId: 'storage' }] },
    ],
  });
  canonTester(fixture.tester).run('no-dangerous-html', noDangerousHtml, {
    valid: [
      { filename: fixture.at('apps/web/src/components/leaves/StructuredData/index.tsx'), code: 'export const StructuredData = () => <script dangerouslySetInnerHTML={{ __html: JSON_LD }} />;' },
    ],
    invalid: [
      { filename: fixture.at('apps/web/src/components/leaves/Article/index.tsx'), code: 'export const Article = () => <article dangerouslySetInnerHTML={{ __html: text }} />;', errors: [{ messageId: 'html' }] },
    ],
  });
});

test(`R55: valid runtime and type-only client graphs reject a transitive server import`, (t) => {
  const files = {
    'apps/web/src/components/blocks/Good/index.tsx': '"use client"; import { format } from "../../../modules/format"; export const Good = () => format(1);',
    'apps/web/src/modules/format/index.ts': 'export const format = (value: number) => String(value);',
    'apps/web/src/components/blocks/Bad/index.tsx': '"use client"; import { useSession } from "../../../hooks/session/useSession"; export const Bad = () => useSession();',
    'apps/web/src/hooks/session/useSession.ts': 'import { readSession } from "../../modules/session"; export const useSession = () => readSession();',
    'apps/web/src/modules/session/index.ts': 'import "server-only"; export type Session = { id: string }; export const readSession = () => "session";',
    'apps/web/src/components/blocks/Typed/index.tsx': '"use client"; import type { Session } from "../../../modules/session"; export const Typed = (props: { session: Session }) => props.session.id;',
    'apps/web/src/features/pages/Server/index.tsx': 'import { readSession } from "../../../modules/session"; export const Server = () => readSession();',
  };
  const fixture = projectFixture({ profile: 'fe', files });
  t.after(fixture.cleanup);
  canonTester(fixture.tester).run('client-reaches-server', named(graphRules, 'client-reaches-server'), {
    valid: [
      { filename: fixture.at('apps/web/src/components/blocks/Good/index.tsx'), code: files['apps/web/src/components/blocks/Good/index.tsx'] },
      { filename: fixture.at('apps/web/src/components/blocks/Typed/index.tsx'), code: files['apps/web/src/components/blocks/Typed/index.tsx'] },
      { filename: fixture.at('apps/web/src/features/pages/Server/index.tsx'), code: files['apps/web/src/features/pages/Server/index.tsx'] },
    ],
    invalid: [
      { filename: fixture.at('apps/web/src/components/blocks/Bad/index.tsx'), code: files['apps/web/src/components/blocks/Bad/index.tsx'], errors: [{ message: /FE_CLIENT_REACHES_SERVER/ }] },
    ],
  });
});

test(`R55: a server-safe package entry reaches no hook-using module, no createContext and no value passed through a use client boundary`, (t) => {
  const fixture = projectFixture({ profile: 'fe', files: PACKAGE_ENTRY_FILES, declaration: PACKAGE_ENTRY_DECLARATION });
  t.after(fixture.cleanup);
  const file = (rel: string) => ({ filename: fixture.at(rel), code: PACKAGE_ENTRY_FILES[rel] ?? '' });
  const refused = (rel: string, ...what: RegExp[]) => ({ ...file(rel), errors: what.map((part) => ({ message: new RegExp(`FE_ENTRY_REACHES_CLIENT.*${part.source}`, 'u') })) });
  canonTester(fixture.tester).run('server-safe-entry', named(graphRules, 'server-safe-entry'), {
    valid: [
      // plain components, functions and a type-only re-export of a hook-using file
      file('packages/app-ui/src/entries/isomorphic.ts'),
      file('packages/app-ui/src/entries/type-only.ts'),
      // a "use client" leaf is a legal boundary: its components and types may be re-exported, and the hook it imports is not looked at
      file('packages/app-ui/src/entries/with-client.ts'),
      file('packages/app-ui/src/entries/client-leaf.ts'),
      // a nested chain: entry -> plain wrapper -> "use client" leaf -> hook-using composite
      file('packages/app-ui/src/entries/client-chain.ts'),
      // the files the entries reach are not entries; the root barrel is judged by no one
      file('packages/app-ui/src/index.ts'),
      file('apps/web/src/app/page.tsx'),
    ],
    invalid: [
      refused('packages/app-ui/src/entries/with-hook.ts', /calls useState/),
      // a plain value of a "use client" module reaches a Server Component as a client reference it cannot call
      refused('packages/app-ui/src/entries/client-value.ts', /re-exports markSource, a non-component value of the "use client" module/),
      refused('packages/app-ui/src/entries/client-star.ts', /re-exports markSource, a non-component value of the "use client" module/),
      refused('packages/app-ui/src/entries/with-context.ts', /calls createContext/),
      // multi-hop: the root barrel carries the hook-using composite (reached without a boundary) and the client leaf (a boundary: no finding)
      refused('packages/app-ui/src/entries/via-root.ts', /composites\/Hooked.*calls useState.*via-root\.ts -> .*src\/index\.ts -> .*composites\/Hooked/),
      // a hook re-exported from a vendor module
      refused('packages/app-ui/src/entries/hook-export.ts', /re-exports the hook useRouter/),
    ],
  });
});
