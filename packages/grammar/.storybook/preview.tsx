/// <reference types="vite/client" />
import type { Decorator, Preview } from '@storybook/react-vite';
import { Button, Chip } from '@heroui/react';
import React, { type CSSProperties, type ReactNode } from 'react';
import '../src/common/layers.css';
import '../node_modules/@heroui/styles/dist/heroui.min.css';
import '../src/stories/tones.css';
import commonCss from '../src/common/styles.css?inline';
import coreCss from '../src/core/styles.css?inline';
import offsetPopCss from '../src/offset-pop/styles.css?inline';
import coreThemeCss from '../src/core/theme.css?inline';
import offsetPopThemeCss from '../src/offset-pop/theme.css?inline';
import { GrammarRoot, type GrammarRootProps } from '../src/common/index.js';
import { CoreGrammarRoot } from '../src/core/index.js';
import { OffsetPopGrammarRoot } from '../src/offset-pop/index.js';

/*
 * Every story renders inside the GrammarRoot of the family picked in the toolbar, with only that
 * family's packaged stylesheet loaded (each family sheet imports Common first, exactly as an app
 * would import `@starci/grammar/<family>/styles.css`). `common` is the bare neutral root with Common
 * anatomy only. Overlays portal into this root, so they inherit the family scope too.
 */

type Family = 'common' | 'core' | 'offset-pop';
/** The page's mode: `.dark` on `html` (as HeroUI reads it), or the system's. GrammarRoot takes no theme. */
type Theme = 'light' | 'dark' | 'system';

const FAMILIES: Record<Family, { readonly css: string; readonly Root: (props: GrammarRootProps) => ReactNode }> = {
  common: { css: commonCss, Root: GrammarRoot },
  core: { css: coreCss, Root: CoreGrammarRoot },
  'offset-pop': { css: offsetPopCss, Root: OffsetPopGrammarRoot },
};

/**
 * The family's own default palette (`@starci/grammar/<family>/theme.css`), which an app imports or replaces with its own tokens. The stories draw on HeroUI's neutral
 * tokens (the neutral look every story is shot in), so the palette is opt-in: `globals=grammarPalette:family`. The DNA gate asks for it, because laws such as ink on pink and the
 * Offset Pop sticker are about the family's palette, not the vendor's blue.
 */
const PALETTES: Record<Family, string | undefined> = { common: undefined, core: coreThemeCss, 'offset-pop': offsetPopThemeCss };

const isFamily = (value: unknown): value is Family => typeof value === 'string' && value in FAMILIES;
const isTheme = (value: unknown): value is Theme => value === 'light' || value === 'dark' || value === 'system';

/** Story-level knobs read by the decorator: `parameters.grammar`. */
type GrammarParameters = {
  /** Page-level stories draw edge to edge; everything else gets a page inset. */
  readonly bleed?: boolean;
  /** Extra inline style on the root (e.g. a consumer accent override). */
  readonly rootStyle?: CSSProperties;
  /** Minimum root height for overlay stories whose surface is portalled and positioned. */
  readonly minHeight?: string;
  /** The story is a catalog of variants side by side (every size, every placement), not one view: `DNA-COMMON-ONE-ACCENT-FILL` counts the commit fill per view and does not count a catalog. */
  readonly catalog?: boolean;
};

/**
 * The vendor components the DNA gate compares a wrapper with (`value: { vendor: { component, props, metric } }` in
 * a law of packages/grammar/contract/law/): HeroUI's own Button and soft Chip at every step, rendered inside the root so they resolve the
 * same tokens, hidden and inert. `starci check dna` finds them by `data-dna-vendor` and `data-dna-props` and never measures them.
 */
const VENDOR_STEPS = ['sm', 'md', 'lg'] as const;
const VendorReferences = () => (
  <div data-dna-reference="vendor" aria-hidden="true" inert style={{ position: 'absolute', left: 0, top: 0, visibility: 'hidden', pointerEvents: 'none' }}>
    {VENDOR_STEPS.map((size) => (
      <Button key={`button-${size}`} size={size} data-dna-vendor="Button" data-dna-props={JSON.stringify({ size })}>
        Reference
      </Button>
    ))}
    {VENDOR_STEPS.map((size) => (
      <Chip key={`chip-${size}`} variant="soft" size={size} data-dna-vendor="Chip" data-dna-props={JSON.stringify({ variant: 'soft', size })}>
        Reference
      </Chip>
    ))}
  </div>
);

const withGrammarRoot: Decorator = (Story, context) => {
  const family = isFamily(context.globals.grammarFamily) ? context.globals.grammarFamily : 'core';
  const theme = isTheme(context.globals.grammarTheme) ? context.globals.grammarTheme : 'light';
  const grammar = (context.parameters.grammar ?? {}) as GrammarParameters;
  const { css, Root } = FAMILIES[family];
  const palette = context.globals.grammarPalette === 'family' ? PALETTES[family] : undefined;
  // The mode is the app's: `.dark` on `html`, as HeroUI reads it.
  document.documentElement.classList.toggle('dark', theme === 'dark');
  const isDocs = context.viewMode === 'docs';
  return (
    <>
      <style data-grammar-storybook-family={family}>{css}</style>
      {palette === undefined ? null : <style data-grammar-storybook-palette={family}>{palette}</style>}
      <Root
        data-grammar-storybook-root="true"
        {...(grammar.catalog === true ? { 'data-story-catalog': 'true' } : {})}
        style={{
          minHeight: isDocs ? grammar.minHeight : grammar.minHeight ?? '100vh',
          padding: grammar.bleed === true ? 0 : 'var(--grammar-page-inset, 1.5rem)',
          background: 'var(--background, Canvas)',
          color: 'var(--foreground, CanvasText)',
          ...grammar.rootStyle,
        }}
      >
        {isDocs ? null : <VendorReferences />}
        {/* Catalog stories sit in a main landmark like app content; page stories bring their own. */}
        {grammar.bleed === true ? <Story /> : <main aria-label="Story canvas"><Story /></main>}
      </Root>
    </>
  );
};

const preview: Preview = {
  decorators: [withGrammarRoot],
  globalTypes: {
    grammarFamily: {
      description: 'Grammar family (GrammarRoot + packaged stylesheet)',
      toolbar: {
        title: 'Family',
        icon: 'paintbrush',
        items: [
          { value: 'common', title: 'Common (neutral)' },
          { value: 'core', title: 'Core' },
          { value: 'offset-pop', title: 'Offset Pop' },
        ],
        dynamicTitle: true,
      },
    },
    grammarPalette: {
      description: "neutral: HeroUI tokens; family: the family's own theme.css",
      toolbar: {
        title: 'Palette',
        icon: 'photo',
        items: [
          { value: 'neutral', title: 'Neutral (HeroUI)' },
          { value: 'family', title: 'Family theme.css' },
        ],
        dynamicTitle: true,
      },
    },
    grammarTheme: {
      description: 'GrammarRoot theme scope',
      toolbar: {
        title: 'Theme',
        icon: 'mirror',
        items: [
          { value: 'light', title: 'Light', icon: 'sun' },
          { value: 'dark', title: 'Dark', icon: 'moon' },
          { value: 'system', title: 'System', icon: 'browser' },
        ],
        dynamicTitle: true,
      },
    },
  },
  initialGlobals: {
    // Families/themes can be switched at launch through these env overrides.
    grammarFamily: import.meta.env.VITE_GRAMMAR_FAMILY ?? 'core',
    grammarTheme: import.meta.env.VITE_GRAMMAR_THEME ?? 'light',
    grammarPalette: import.meta.env.VITE_GRAMMAR_PALETTE ?? 'neutral',
  },
  parameters: {
    layout: 'fullscreen',
    controls: {
      matchers: {
        color: /(background|color)$/i,
        date: /Date$/i,
      },
    },
    a11y: {
      // `todo` reports violations in the addon panel without failing.
      test: import.meta.env.VITE_A11Y_TEST === 'error' ? 'error' : 'todo',
    },
  },
};

export default preview;
