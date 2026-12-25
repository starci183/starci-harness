// R395, what has to stand in a record (rules/gallery-units.mts, contexts/media/shape/what-is-recorded.yaml): every block, and each page, layout and overlay that draws something of its own.
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { galleryParams } from '../runtime/scripts/hfs/gallery.mjs';
import { shapeFindings } from '../runtime/scripts/hfs/rules/gallery-shapes.mjs';

const APP = 'fe/apps/web/src';
function repo(t: TestContext, files: Record<string, string>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-units-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [file, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), body);
  }
  return root;
}
/** A record naming `source` (and `with`): only what it names is under test here. */
const record = (source: string, ...parts: string[]): string => `schema: 2\nsource: ${source}\n${parts.length === 0 ? '' : `with: [${parts.join(', ')}]\n`}`;
const missing = (root: string): string[] => shapeFindings(root, galleryParams()).filter((finding) => finding.code === 'HFS_APP_GALLERY_SHAPE_MISSING')
  .flatMap((finding) => {
    const place = finding.path as string;
    return [...String(finding.message).split(': ')[1]!.split('. Write')[0]!.matchAll(/"([^"]+)"/gu)].map((name) => `${place}/${name[1]!}`);
  }).sort();

const unit = (at: string, body: string, head = ''): [string, string] => [`${APP}/${at}`, `${head}export const X = (props: { children?: ReactNode }) => ${body}\n`];
const page = (name: string): string => `import { ${name} } from "@/features/pages/${name}"\nconst Page = () => <${name} />\nexport default Page\n`;

test('a page, a layout and an overlay in no record are red, with or without gallery/shapes, in every environment', (t) => {
  const root = repo(t, Object.fromEntries([
    unit('features/pages/OrdersPage/index.tsx', '<Page />'),
    unit('features/layouts/ShellLayout/index.tsx', '<Shell navigation={<Nav />}>{props.children}</Shell>'),
    unit('features/overlays/InviteOverlay/index.tsx', '<Dialog />'),
    [`${APP}/app/[locale]/(pages)/about/page.tsx`, 'const Page = () => <Heading title="About" />\nexport default Page\n'],
  ]));
  assert.deepEqual(missing(root), [`${APP}/app/[locale]/(pages)/about/page.tsx`, `${APP}/features/layouts/ShellLayout`, `${APP}/features/overlays/InviteOverlay`, `${APP}/features/pages/OrdersPage`]);
  assert.deepEqual(shapeFindings(root, galleryParams()).map((finding) => finding.local ?? false), [false, false, false, false]);
});

test('a route file that only draws a page is one thing with it: either name records both', (t) => {
  const files = Object.fromEntries([
    unit('features/pages/OrdersPage/index.tsx', '<OrdersPageBase />', 'import { OrdersPageBase } from "./component"\n'),
    unit('features/pages/OrdersPage/component.tsx', '<Page />'),
    [`${APP}/app/[locale]/orders/page.tsx`, page('OrdersPage')],
  ]);
  assert.deepEqual(missing(repo(t, files)), [`${APP}/features/pages/OrdersPage`], 'named once, by its folder');
  for (const source of [`${APP}/features/pages/OrdersPage`, `${APP}/features/pages/OrdersPage/index.tsx`, `${APP}/app/[locale]/orders/page.tsx`]) {
    assert.deepEqual(missing(repo(t, { ...files, 'gallery/shapes/pages/Orders/shape.yaml': record(source) })), [], source);
  }
  assert.deepEqual(missing(repo(t, { ...files, 'gallery/shapes/pages/Other/shape.yaml': record('x', `${APP}/features/pages/OrdersPage`) })), [], '`with` counts');
});

test('what draws nothing is not asked for, and neither is what only a boundary file draws', (t) => {
  const root = repo(t, Object.fromEntries([
    // a redirect, a catch-all, a layout that passes its children on (through the document and a provider), a root layout with no element
    [`${APP}/app/[locale]/old/page.tsx`, 'const Page = () => redirect("/new")\nexport default Page\n'],
    [`${APP}/app/[locale]/[...rest]/page.tsx`, 'const Page = () => notFound()\nexport default Page\n'],
    [`${APP}/app/[locale]/layout.tsx`, 'import { AppLayout } from "@/features/layouts/AppLayout"\nexport default createLocaleLayout({ chrome: AppLayout })\n'],
    unit('features/layouts/AppLayout/index.tsx', '<html><head><Script /></head><body><Providers><Suspense>{props.children}</Suspense></Providers></body></html>', 'import Script from "next/script"\n'),
    [`${APP}/app/[locale]/(pages)/layout.tsx`, 'import { AppLayout } from "@/features/layouts/AppLayout"\nconst Layout = ({ children }) => <Session><AppLayout>{children}</AppLayout></Session>\nexport default Layout\n'],
    // the failure page, drawn by the boundary files alone
    unit('features/pages/ErrorPage/index.tsx', '<Alert />'),
    [`${APP}/app/[locale]/(pages)/error.tsx`, 'import { ErrorPage } from "@/features/pages/ErrorPage"\nconst Error = () => <ErrorPage />\nexport default Error\n'],
  ]));
  assert.deepEqual(missing(root), []);
});

test('a thing that only draws one other thing is one with it; two, or one and something of its own, are a thing', (t) => {
  const block = unit('components/blocks/Pitch/index.tsx', '<Card />');
  const named = { 'gallery/shapes/blocks/Pitch/shape.yaml': record(`${APP}/components/blocks/Pitch`) };
  const layout = (body: string): string[] => missing(repo(t, { ...Object.fromEntries([block, unit('features/layouts/PitchLayout/index.tsx', body, 'import { Pitch } from "@/components/blocks/Pitch"\n')]), ...named }));
  assert.deepEqual(layout('<Pitch />'), []);
  assert.deepEqual(layout('<>{props.children}<Pitch /></>'), []);
  assert.deepEqual(layout('<><Pitch /><Menu /></>'), [`${APP}/features/layouts/PitchLayout`]);
  assert.deepEqual(missing(repo(t, Object.fromEntries([block]))), [`${APP}/components/blocks/Pitch`], 'a block is always asked for');
});

test('a Grammar frame round the content draws, and a page the catch-all answers with is held apart', (t) => {
  const root = repo(t, Object.fromEntries([
    unit('features/layouts/FrameLayout/index.tsx', '<SiteShell brand="x">{props.children}</SiteShell>', 'import { SiteShell } from "@starci/grammar/core"\n'),
    unit('features/pages/GonePage/index.tsx', '<Alert />'),
    [`${APP}/app/[locale]/[...rest]/page.tsx`, 'export { goneMetadata as generateMetadata } from "@/features/pages/GonePage"\nconst Page = () => notFound()\nexport default Page\n'],
    [`${APP}/app/[locale]/not-found.tsx`, 'import { GonePage } from "@/features/pages/GonePage"\nexport default () => <GonePage />\n'],
  ]));
  assert.deepEqual(missing(root), [`${APP}/features/layouts/FrameLayout`]);
});
