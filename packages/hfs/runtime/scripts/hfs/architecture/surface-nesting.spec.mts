// proves: FE_SURFACE_NESTING
import test from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
import { checkSurfaceNesting } from './surface-nesting.mjs';
import { checkRenderPropAcrossServer } from './render-prop-across-server.mjs';
import type { HfsGraph } from './hfs-graph.mjs';

/** A program of source texts by path; a relative import resolves to `X.tsx` or `X/index.tsx` under the importing file's folder. */
function program(sources: Record<string, string>): { graph: HfsGraph; context: { ts: typeof ts } } {
  const files = new Map<string, { rel: string; slot: string | null; sourceFile: ts.SourceFile }>();
  for (const [rel, text] of Object.entries(sources)) files.set(rel, { rel, slot: null, sourceFile: ts.createSourceFile(rel, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX) });
  const edges: { from: string; to: string; specifier: string }[] = [];
  for (const [from, { sourceFile }] of files) {
    const dir = from.split('/').slice(0, -1).join('/');
    const visit = (node: ts.Node): void => {
      if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteralLike(node.moduleSpecifier) && node.moduleSpecifier.text.startsWith('.')) {
        const specifier = node.moduleSpecifier.text;
        const base = `${dir}/${specifier.slice(2)}`;
        const to = [`${base}.tsx`, `${base}/index.tsx`, `${base}.ts`].find((candidate) => files.has(candidate));
        if (to) edges.push({ from, to, specifier });
      }
      ts.forEachChild(node, visit);
    };
    visit(sourceFile);
  }
  // reason: the check reads graph.files (rel, sourceFile) and graph.edges (from, to, specifier) only; the full graph is built by the machine from a repository.
  return { graph: { files, edges } as unknown as HfsGraph, context: { ts } };
}

const kinds = (sources: Record<string, string>): string[] => checkSurfaceNesting(program(sources)).violations.map((v) => `${String(v['kind'])}@${String(v.path)}`).sort();
const G = "import { SurfaceCard, DataTable, Dialog, Pane, PaneGrid, Page, Section } from '@starci/grammar/core';\n";

test('a card drawn in a card across files is found at the inner card, with the file of each', () => {
  const result = checkSurfaceNesting(program({
    'a/Shell.tsx': `${G}export const Shell = ({ children }) => <SurfaceCard label="Outer">{children}</SurfaceCard>;`,
    'a/Inner.tsx': `${G}export const Inner = () => <SurfaceCard label="Inner" />;`,
    'a/Screen.tsx': `${G}import { Shell } from './Shell';\nimport { Inner } from './Inner';\nexport const Screen = () => <Shell><Inner /></Shell>;`,
  }));
  assert.deepEqual(result.violations.map((v) => [v['kind'], v.path, v['crossFile']]), [['card-in-card', 'a/Inner.tsx', true]]);
});

test("a card written directly in a card in one file is the one-file lint's (`fe-raised-surface-in-surface`), never a second finding here", () => {
  assert.deepEqual(kinds({ 'a/One.tsx': `${G}export const One = () => <SurfaceCard label="o"><SurfaceCard label="i" /></SurfaceCard>;` }), []);
});

test('a placement, local value or helper can put a card where lexical nesting cannot see it', () => {
  assert.deepEqual(kinds({
    'a/Frame.tsx': `${G}export const Frame = ({ children }) => <SurfaceCard label="x">{children}</SurfaceCard>;`,
    'a/Card.tsx': `${G}export const Card = () => <SurfaceCard label="c" />;`,
    'a/Placed.tsx': `${G}import { Frame } from './Frame';
export const Placed = () => <Frame><SurfaceCard label="y" /></Frame>;`,
    'a/Value.tsx': `${G}export const Value = () => { const card = <SurfaceCard label="y" />; return <SurfaceCard label="x">{card}</SurfaceCard> };`,
    'a/Table.tsx': `${G}export const Table = () => <SurfaceCard label="x"><DataTable /></SurfaceCard>;`,
    'a/One.tsx': `${G}export const One = () => <Section title="T"><SurfaceCard label="T" /></Section>;`,
  }), ['card-in-card@a/Placed.tsx', 'card-in-card@a/Value.tsx']);
});

test('a component that never places children does not draw them, and a card beside a card is fine', () => {
  assert.deepEqual(kinds({
    'a/Shell.tsx': `${G}export const Shell = ({ children }) => <SurfaceCard label="Outer" />;`,
    'a/Inner.tsx': `${G}export const Inner = () => <SurfaceCard label="Inner" />;`,
    'a/Screen.tsx': `${G}import { Shell } from './Shell';\nimport { Inner } from './Inner';\nexport const Screen = () => <><Shell><Inner /></Shell><Inner /></>;`,
  }), []);
});

test('imports resolve through a barrel with a star re-export, and children through the props object', () => {
  assert.deepEqual(kinds({
    'a/Shell/index.tsx': `${G}export const Shell = (props) => <SurfaceCard label="Outer">{props.children}</SurfaceCard>;`,
    'a/Inner/Inner.tsx': `${G}export const Inner = () => <SurfaceCard label="Inner" />;`,
    'a/Inner/index.tsx': `export * from './Inner';`,
    'a/Screen.tsx': `${G}import { Shell } from './Shell';\nimport { Inner } from './Inner';\nexport const Screen = () => <Shell><Inner /></Shell>;`,
  }), ['card-in-card@a/Inner/Inner.tsx']);
});

test('a slot prop is drawn where the component places it', () => {
  assert.deepEqual(kinds({
    'a/Frame.tsx': `${G}export const Frame = ({ aside }) => <SurfaceCard label="Outer">{aside}</SurfaceCard>;`,
    'a/Screen.tsx': `${G}import { Frame } from './Frame';\nexport const Screen = () => <Frame aside={<SurfaceCard label="Inner" />} />;`,
  }), ['card-in-card@a/Screen.tsx']);
});

test('a card in Pane surface, in an overlay or in a plain Pane is allowed (0.37.5: a white ground hosts cards)', () => {
  assert.deepEqual(kinds({
    'a/Row.tsx': `${G}export const Row = () => <SurfaceCard label="x" />;`,
    'a/Surfaced.tsx': `${G}import { Row } from './Row';\nexport const Surfaced = () => <Pane area="a" surface><Row /></Pane>;`,
    'a/Plain.tsx': `${G}import { Row } from './Row';\nexport const Plain = () => <Pane area="a"><Row /></Pane>;`,
    'a/Modal.tsx': `${G}import { Row } from './Row';\nexport const Modal = () => <Dialog trigger={null}><Row /></Dialog>;`,
  }), []);
});

test('a PaneGrid is found in a Page of another chrome, and not in Page chrome panes, a Pane or a spread Page', () => {
  const grid = { 'a/Grid.tsx': `${G}export const Panes = () => <PaneGrid areas={{}} />;` };
  const page = (name: string, jsx: string): Record<string, string> => ({ ...grid, [`a/${name}.tsx`]: `${G}import { Panes } from './Grid';
export const ${name} = (props) => ${jsx};` });
  assert.deepEqual(kinds(page('Bad', '<Page chrome="bleed"><Panes /></Page>')), ['grid-outside-panes@a/Grid.tsx']);
  assert.deepEqual(kinds(page('Good', '<Page chrome="panes"><Panes /></Page>')), []);
  assert.deepEqual(kinds(page('Open', '<Page {...props}><Panes /></Page>')), []);
  assert.deepEqual(kinds(page('Nested', '<Pane area="a"><Panes /></Pane>')), []);
});

test('a PaneGrid in a card, or in a Page with no chrome, is found', () => {
  assert.deepEqual(kinds({
    'a/Grid.tsx': `${G}export const Panes = () => <PaneGrid areas={{}} />;`,
    'a/InCard.tsx': `${G}import { Panes } from './Grid';\nexport const InCard = () => <SurfaceCard label="x"><Panes /></SurfaceCard>;`,
  }), ['grid-outside-panes@a/Grid.tsx']);
  assert.deepEqual(kinds({
    'a/Grid.tsx': `${G}export const Panes = () => <PaneGrid areas={{}} />;`,
    'a/Standard.tsx': `${G}import { Panes } from './Grid';\nexport const Standard = () => <Page header={null}><Panes /></Page>;`,
  }), ['grid-outside-panes@a/Grid.tsx']);
});

test('a render cycle ends and an unresolved component is left alone', () => {
  const found = kinds({
    'a/Loop.tsx': `${G}export const A = ({ children }) => <SurfaceCard label="a"><B>{children}</B></SurfaceCard>;\nexport const B = ({ children }) => <A>{children}</A>;`,
    'a/Other.tsx': `${G}import { Unknown } from 'elsewhere';\nexport const Other = () => <SurfaceCard label="x"><Unknown /></SurfaceCard>;`,
  });
  assert.ok(!found.some((entry) => entry.endsWith('a/Other.tsx')));
});

test('`fe-render-prop-across-server`: a function prop from a server file into a client component is found; data, a client file and a server action are not', () => {
  const client = "'use client';\nexport const Picker = (props) => <button onClick={props.onPick} />;";
  const found = (page: string) => checkRenderPropAcrossServer(program({ 'a/Picker.tsx': client, 'a/Page.tsx': page })).violations.map((v) => String(v.path));
  const head = "import { Picker } from './Picker';\n";
  assert.deepEqual(found(head + 'export const Page = () => <Picker onPick={() => 1} />;'), ['a/Page.tsx']);
  assert.deepEqual(found(head + 'export const Page = () => <Picker render={function () { return 1; }} />;'), ['a/Page.tsx']);
  assert.deepEqual(found(head + 'export const Page = () => <Picker label="x" items={[1]} />;'), []);
  assert.deepEqual(found("'use client';\n" + head + 'export const Page = () => <Picker onPick={() => 1} />;'), []);
  assert.deepEqual(found(head + "export const Page = () => <Picker onPick={async () => { 'use server'; return 1; }} />;"), []);
});
