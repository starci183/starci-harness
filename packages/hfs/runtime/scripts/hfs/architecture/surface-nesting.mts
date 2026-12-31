import { RenderGraph } from './render-graph.mjs';
import type { Ancestor, RenderElement, RenderVisitor } from './render-graph.mjs';
import type { Violation } from './ast-walks.mjs';
import type { CheckInput } from './hfs-graph.mjs';

/**
 * The `surface-nesting` machine of `fe-raised-surface-in-surface` (FE_SURFACE_NESTING), the whole-program half of the one-file card law.
 * ESLint judges one file; an app draws a screen across several, so the check walks the render graph (render-graph.mts) from every
 * app component and reports, at the inner element, what stands wrongly inside what once every component is replaced by what it
 * draws and every `children` by what its caller handed it:
 *
 *   card-in-card         a card inside a card (a card never stands in a card; a white Pane surface, Drawer, Dialog or Popover HOSTS cards, drawn bordered with no shadow, 0.37.5);
 *   grid-outside-panes   a `PaneGrid` inside a card or a Page whose chrome is not `panes`.
 *
 * A finding carries `crossFile: true` when the two elements are drawn in different files, which is what one-file lint cannot see.
 * One-file lint owns lexical card nesting. A component can be reached through many callers, so the source nodes decide this
 * boundary independently of the depth of the walk.
 */
export const SURFACE_NESTING_RULE_IDS = ['FE_SURFACE_NESTING'];

const RULE = 'FE_SURFACE_NESTING';

/** The grammar vocabulary this check reads, in one place so a rename in the grammar is one edit here. */
export const SURFACE_VOCABULARY = Object.freeze({
  cards: new Set(['SurfaceCard']),
  overlays: new Set(['Dialog', 'Drawer', 'AlertDialog', 'Popover']),
  paneGrids: new Set(['PaneGrid']),
  pane: 'Pane',
  page: 'Page',
});

const grammarName = (element: RenderElement): string | null => (element.tag.kind === 'grammar' ? element.tag.name : null);
const isGrammarIn = (element: RenderElement, names: ReadonlySet<string>): boolean => {
  const name = grammarName(element);
  return name !== null && names.has(name);
};

const describe = (element: RenderElement): string => (element.tag.kind === 'component' ? `${element.tag.name} (${element.tag.file})` : element.tag.name);
const chainOf = (ancestors: readonly Ancestor[], stack: readonly string[]): string => `${ancestors.map(entry => entry.element.tag.name).join(' > ')}${stack.length > 1 ? ` via ${stack.map(entry => entry.split('#')[1]).join(' > ')}` : ''}`;

export interface SurfaceNestingResult {
  violations: Violation[];
  coverage: { status: 'checked'; components: number };
}

export function checkSurfaceNesting(input: Pick<CheckInput, 'graph'> & { context: { ts: ConstructorParameters<typeof RenderGraph>[0] } }): SurfaceNestingResult {
  const graph = new RenderGraph(input.context.ts, input.graph);
  const found = new Map<string, Violation>();
  const report = (element: RenderElement, outer: RenderElement | null, kind: string, message: string, ancestors: readonly Ancestor[], stack: readonly string[]): void => {
    if (outer && outer.file === element.file && kind === 'card-in-card') {
      const host = outer.node.parent;
      if (graph.ts.isJsxElement(host) && outer.node.end <= element.node.pos && element.node.end <= host.end) return;
    }
    const where = graph.locate(element);
    const key = `${where.path}:${where.line}:${where.column}:${kind}`;
    if (found.has(key)) return;
    found.set(key, {
      ruleId: RULE, ...where, kind, crossFile: outer !== null && outer.file !== element.file,
      message: `${message} (${chainOf(ancestors, stack)}). A card stands on the page or on a canvas pane; a grid stands in Page chrome="panes".`,
    });
  };

  const visitor: RenderVisitor = {
    enter(element, ancestors, stack) {
      const name = grammarName(element);
      const nearestCard = [...ancestors].reverse().find(entry => isGrammarIn(entry.element, SURFACE_VOCABULARY.cards));
      if (name !== null && SURFACE_VOCABULARY.cards.has(name)) {
        if (nearestCard) report(element, nearestCard.element, 'card-in-card', `${name} is drawn inside ${describe(nearestCard.element)}: surface in surface is banned`, ancestors, stack);
      }
      if (name !== null && SURFACE_VOCABULARY.paneGrids.has(name)) {
        const frame = [...ancestors].reverse().find(entry => {
          const frameName = grammarName(entry.element);
          return frameName === SURFACE_VOCABULARY.pane || frameName === SURFACE_VOCABULARY.page || SURFACE_VOCABULARY.cards.has(frameName ?? '');
        });
        const frameName = frame ? grammarName(frame.element) : null;
        if (frame && frameName !== SURFACE_VOCABULARY.pane) {
          const chrome = frame.element.attributes.get('chrome');
          const open = frameName === SURFACE_VOCABULARY.page && (chrome === undefined ? hasSpread(frame.element) : chrome.text === null);
          const panes = frameName === SURFACE_VOCABULARY.page && chrome?.text === 'panes';
          if (!open && !panes) report(element, frame.element, 'grid-outside-panes', `${name} is drawn inside ${describe(frame.element)}`, ancestors, stack);
        }
      }
    },
  };

  const components = graph.allComponents();
  for (const component of components) graph.walkFrom(component, visitor);
  return { violations: [...found.values()], coverage: { status: 'checked', components: components.length } };
}

const hasSpread = (element: RenderElement): boolean => element.attributes.has('...');
