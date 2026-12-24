import { useState, type ReactNode, type SVGProps } from 'react';
import { userEvent } from 'storybook/test';
import { GrammarRoot } from '../common/index.js';
import {
  HeroArrowUpTray,
  HeroBars3,
  HeroBell,
  HeroChevronDown,
  HeroEllipsisHorizontal,
  HeroMagnifyingGlass,
  HeroPaperClip,
  HeroPlus,
  HeroStar,
  HeroTrash,
  type HeroGlyph,
} from '../core/leaf/Icon/heroicons.js';
import {
  HeroArrowRightStartOnRectangle,
  HeroBookOpen,
  HeroChartBar,
  HeroCog6Tooth,
  HeroFunnel,
  HeroHome,
  HeroLanguage,
  HeroMoon,
  HeroSun,
  HeroUser,
  HeroUserGroup,
} from './heroicons.js';

/*
 * Story-only fixtures: neutral glyphs, placeholder media and the state-matrix layout used by every
 * catalog story. Nothing here ships as a component; it only arranges the real renderers.
 */

/** A glyph of the icon set at the size of the words beside it, as a story passes an app's own. */
const glyph = (source: HeroGlyph) => (props: SVGProps<SVGSVGElement>) => source({ width: '1em', height: '1em', ...props });

export const SearchGlyph = glyph(HeroMagnifyingGlass);
export const HomeGlyph = glyph(HeroHome);
export const BellGlyph = glyph(HeroBell);
export const UserGlyph = glyph(HeroUser);
export const GroupGlyph = glyph(HeroUserGroup);
export const SettingsGlyph = glyph(HeroCog6Tooth);
export const MenuGlyph = glyph(HeroBars3);
export const EllipsisGlyph = glyph(HeroEllipsisHorizontal);
export const LanguageGlyph = glyph(HeroLanguage);
export const SunGlyph = glyph(HeroSun);
export const MoonGlyph = glyph(HeroMoon);
export const PlusGlyph = glyph(HeroPlus);
export const FilterGlyph = glyph(HeroFunnel);
export const StarGlyph = glyph(HeroStar);
export const BookGlyph = glyph(HeroBookOpen);
/** A caret pointing down (a switcher's or a menu entry's), for a story that draws an app's own caret. */
export const CaretDownGlyph = glyph(HeroChevronDown);
export const ChartGlyph = glyph(HeroChartBar);
export const PaperclipGlyph = glyph(HeroPaperClip);
export const UploadGlyph = glyph(HeroArrowUpTray);
export const SignOutGlyph = glyph(HeroArrowRightStartOnRectangle);
export const TrashGlyph = glyph(HeroTrash);

/** Neutral placeholder artwork as a data URI, so stories never depend on the network. */
export const placeholderImage = (label: string, hue = 330) =>
  `data:image/svg+xml;utf8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400" viewBox="0 0 640 400">` +
      `<rect width="640" height="400" fill="hsl(${hue} 70% 88%)"/>` +
      `<circle cx="470" cy="150" r="80" fill="hsl(${hue} 80% 70%)"/>` +
      `<rect x="80" y="240" width="300" height="40" rx="20" fill="hsl(${hue} 50% 40%)"/>` +
      `<text x="80" y="200" font-family="sans-serif" font-size="44" fill="hsl(${hue} 50% 25%)">${label}</text>` +
      `</svg>`,
  )}`;

/** A vertical stack of labelled state rows. */
export const Matrix = ({ children, maxWidth }: { readonly children: ReactNode; readonly maxWidth?: number }) => (
  <div
    data-story-matrix="true"
    style={{
      display: 'flex',
      flexDirection: 'column',
      gap: 'var(--grammar-region-gap, 1.5rem)',
      ...(maxWidth === undefined ? {} : { maxWidth }),
    }}
  >
    {children}
  </div>
);

/** One labelled state (default, disabled, invalid, pending, selected, ...) of a renderer. */
export const State = ({
  label,
  children,
  direction = 'row',
}: {
  readonly label: string;
  readonly children: ReactNode;
  readonly direction?: 'row' | 'column';
}) => (
  <div data-story-state={label} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--grammar-inline-gap, 0.5rem)' }}>
    {/* Story chrome, not a renderer: plain text in the root foreground so it never masks findings. */}
    <span style={{ fontSize: '0.75rem', fontWeight: 600, letterSpacing: '0.02em' }}>{label}</span>
    <div
      style={{
        display: 'flex',
        flexDirection: direction,
        flexWrap: direction === 'row' ? 'wrap' : 'nowrap',
        alignItems: direction === 'row' ? 'center' : 'stretch',
        gap: 'var(--grammar-row-gap, 0.75rem)',
      }}
    >
      {children}
    </div>
  </div>
);

/** The Storybook toolbar families; `common` is the bare neutral root. */
export const GRAMMAR_FAMILIES = ['common', 'core', 'offset-pop'] as const;
export type GrammarFamilyGlobal = (typeof GRAMMAR_FAMILIES)[number];

/** Scope props for a nested root that must stay in the toolbar-selected family. */
export const familyScope = (globals: Readonly<Record<string, unknown>>): { 'data-grammar-family'?: string } => {
  const family = globals['grammarFamily'];
  return typeof family === 'string' && family !== 'common' ? { 'data-grammar-family': family } : {};
};

/**
 * A tiny memory router for navigation stories: a nested root of the toolbar family and theme, given `navigate`, so
 * links inside it navigate in-app. The current path is shown in a status line (`data-story-router-path`) that a play
 * function reads; nothing leaves the page.
 */
export const MemoryRouterRoot = ({ globals, children }: { readonly globals: Readonly<Record<string, unknown>>; readonly children: ReactNode }) => {
  const [path, setPath] = useState('/');
  return (
    <GrammarRoot
      {...familyScope(globals)}
      navigate={setPath}
      useHref={(href: string) => href}
    >
      <p role="status" data-story-router-path={path} style={{ margin: '0 0 0.75rem', fontSize: '0.8125rem' }}>
        Router path: <code>{path}</code>
      </p>
      {children}
    </GrammarRoot>
  );
};

/**
 * Drive the vendor interaction attributes the families style (`data-hovered`, `data-focus-visible`)
 * so one static frame shows a hovered row next to a keyboard-focused row. The pointer hovers `hovered`;
 * a key press then switches React Aria to keyboard modality before `focused` receives focus.
 */
export const showRowStates = async (hovered: Element | undefined, focused: HTMLElement | undefined) => {
  if (hovered !== undefined) await userEvent.hover(hovered);
  await userEvent.keyboard('{Shift}');
  focused?.focus();
};

/** A no-op for story callbacks that must exist but have nothing to do. */
export const noop = () => undefined;

export const pageLabel = (page: number) => `Page ${page}`;

/** A drawn colour as its relative luminance, read back from a canvas so that oklch and color-mix read too. */
const luminance = (color: string): number => {
  const pen = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d');
  if (pen === null) throw new Error('no canvas');
  pen.fillStyle = color;
  pen.fillRect(0, 0, 1, 1);
  const [r = 0, g = 0, b = 0] = [...pen.getImageData(0, 0, 1, 1).data].map((part) => (part / 255 <= 0.04045 ? part / 255 / 12.92 : ((part / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** The contrast of two drawn, opaque colours, for a play that measures words on their ground. */
export const contrast = (ink: string, ground: string): number => {
  const [low = 0, high = 0] = [luminance(ink), luminance(ground)].sort((a, b) => a - b);
  return (high + 0.05) / (low + 0.05);
};
