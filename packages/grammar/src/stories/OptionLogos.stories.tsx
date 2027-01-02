import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor } from 'storybook/test';
import * as G from '../common/index.js';
import { CHANNEL_LOGOS } from '../core/logos/channelLogos.js';
import { CORE_LOGOS } from '../core/logos/coreLogos.js';
import { AGENT_LOGOS } from '../core/logos/agentLogos.js';
import { TECH_LOGOS } from '../core/logos/techLogos.js';

/** The logo of what an option names, plain beside the name: a `RadioGroup` of tiles or cards, a `Select`'s list and trigger. */
const meta: Meta = { title: 'Forms/Option logos', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const TOOLS: readonly G.RadioOption[] = [
  { value: 'claude', label: 'Claude Code', logo: G.claudeCodeLogo },
  { value: 'codex', label: 'Codex', logo: G.codexLogo },
];
const HOSTS: readonly G.RadioOption[] = [...TOOLS, { value: 'github', label: 'GitHub Actions', logo: 'github' }];
const CHANNELS: readonly G.RadioOption[] = [
  { value: 'zalo', label: 'Zalo', logo: 'zalo' },
  { value: 'messenger', label: 'Messenger', logo: 'messenger' },
  { value: 'tiktok', label: 'TikTok', logo: G.tiktokLogo },
  { value: 'x', label: 'X', logo: G.xLogo, isDisabled: true },
];
const DESCRIBED: readonly G.RadioOption[] = [
  { value: 'claude', label: 'Claude Code', logo: G.claudeCodeLogo, description: 'Chạy trong terminal của bạn.' },
  { value: 'codex', label: 'Codex', logo: G.codexLogo, description: 'Chạy bằng tài khoản ChatGPT.' },
  { value: 'github', label: 'GitHub Actions', logo: 'github', disabledReason: 'Cần nối kho mã trước.' },
];
const SELECT: readonly G.SelectOption[] = [
  { id: 'claude', label: 'Claude Code', logo: G.claudeCodeLogo, description: 'Anthropic' },
  { id: 'codex', label: 'Codex', logo: G.codexLogo, description: 'OpenAI' },
  { id: 'next', label: 'Next.js', logo: G.nextdotjsLogo },
];

const LOGOS: readonly G.Logo[] = Object.values({ ...CORE_LOGOS, ...AGENT_LOGOS, ...CHANNEL_LOGOS, ...TECH_LOGOS });

// The set is closed: a name `LogoSource` takes though it must not turns `true` into a type error (`tsc -p tsconfig.stories.json`).
type Refused<Name extends string> = Name extends G.LogoSource ? never : true;
const isWrongNameRefused: Refused<'claud'> = true;
// `redis` is not on every page: it is handed in as `redisLogo`
const isNotCoreRefused: Refused<'redis'> = true;
void [isWrongNameRefused, isNotCoreRefused];

const group = (root: HTMLElement, name: string) => root.querySelector(`[data-group="${name}"]`) as HTMLElement;

export const RadioTiles: Story = {
  render: () => (
    <G.Stack gap="section">
      <div data-group="two"><G.RadioGroup label="Công cụ bạn dùng" defaultValue="claude" options={TOOLS} /></div>
      <div data-group="three"><G.RadioGroup label="Nơi chạy" defaultValue="codex" options={HOSTS} /></div>
      <div data-group="four"><G.RadioGroup label="Kênh" defaultValue="tiktok" options={CHANNELS} /></div>
      <div data-group="loading"><G.RadioGroup label="Công cụ bạn dùng" isLoading options={TOOLS} /></div>
    </G.Stack>
  ),
  play: async ({ canvasElement }) => {
    const rows = (name: string) => [...group(canvasElement, name).querySelectorAll<HTMLElement>('.starci-core-choice-row')].map((row) => row.getBoundingClientRect());
    for (const name of ['two', 'three']) {
      const tiles = rows(name);
      await expect(Math.max(...tiles.map((tile) => tile.width)) - Math.min(...tiles.map((tile) => tile.width)), `${name} equal`).toBeLessThan(1);
      const lefts = tiles.map((tile) => Math.round(tile.left));
      await expect(new Set(lefts).size, `${name} side by side`).toBe(tiles.length);
      await expect(Math.min(...tiles.map((tile) => tile.height))).toBeGreaterThanOrEqual(44);
    }
    for (const label of canvasElement.querySelectorAll<HTMLElement>('.starci-core-choice-row [data-grammar-field-label]')) {
      await expect(label.scrollWidth, label.textContent ?? '').toBeLessThanOrEqual(label.clientWidth + 1);
    }
    // The logo is decorative: the radio is named by its label alone.
    const logos = canvasElement.querySelectorAll('.starci-core-choice-logo');
    await expect(logos.length).toBe(9);
    for (const logo of logos) await expect(logo).toHaveAttribute('aria-hidden', 'true');
    const radios = group(canvasElement, 'two').querySelectorAll<HTMLInputElement>("input[type='radio']");
    await expect(radios[1]).toHaveAccessibleName('Codex');
    // A press on the logo chooses its option.
    await userEvent.click(group(canvasElement, 'two').querySelector('[data-grammar-brand-mark="openai"]') as Element);
    await waitFor(() => expect(radios[1]).toBeChecked());
    await userEvent.click(group(canvasElement, 'two').querySelector('[data-grammar-brand-mark="claudecode"]') as Element);
    // The loading tiles stand where the ready ones will.
    const bones = [...group(canvasElement, 'loading').querySelectorAll('.starci-core-field-skeleton-choice')].map((bone) => bone.getBoundingClientRect().width);
    await expect(Math.abs((bones[0] ?? 0) - (rows('two')[0]?.width ?? 0))).toBeLessThan(2);
  },
};

export const RadioCards: Story = {
  render: () => <G.RadioGroup label="Công cụ bạn dùng" defaultValue="claude" options={DESCRIBED} />,
  play: async ({ canvasElement }) => {
    for (const row of canvasElement.querySelectorAll('.starci-core-choice-row')) {
      const logo = row.querySelector('.starci-core-choice-logo')?.getBoundingClientRect() as DOMRect;
      const label = row.querySelector('[data-grammar-field-label]')?.getBoundingClientRect() as DOMRect;
      await expect(logo.width).toBe(20);
      await expect(logo.right).toBeLessThanOrEqual(label.left);
      await expect(Math.abs((logo.top + logo.bottom) / 2 - (label.top + label.bottom) / 2)).toBeLessThan(3);
    }
  },
};

export const SelectWithLogos: Story = {
  render: () => (
    <G.Stack gap="section">
      <div data-group="field"><G.Select label="Công cụ bạn dùng" defaultValue="codex" options={SELECT} /></div>
      <div data-group="pill"><G.Select label="Công cụ" isLabelHidden appearance="pill" defaultValue="claude" options={SELECT} /></div>
      <div data-group="none"><G.Select label="Chưa chọn" placeholder="Chọn công cụ" options={SELECT} /></div>
    </G.Stack>
  ),
  play: async ({ canvasElement }) => {
    const trigger = (name: string) => group(canvasElement, name).querySelector('.starci-core-select-trigger') as HTMLElement;
    await expect(trigger('field').querySelector('[data-grammar-brand-mark="openai"]')).not.toBeNull();
    await expect(trigger('pill').querySelector('[data-grammar-brand-mark="claudecode"]')).not.toBeNull();
    await expect(trigger('none').querySelector('[data-grammar-brand-mark]')).toBeNull();
    await expect(Math.abs(trigger('field').getBoundingClientRect().height - trigger('none').getBoundingClientRect().height)).toBeLessThan(1);
    const mark = trigger('field').querySelector('.starci-core-brand-mark')?.getBoundingClientRect() as DOMRect;
    const box = trigger('field').getBoundingClientRect();
    await expect(mark.width).toBe(20);
    await expect(Math.abs((mark.top + mark.bottom) / 2 - (box.top + box.bottom) / 2)).toBeLessThan(2);
    // The words stand after the logo on the one line, whole.
    for (const name of ['field', 'pill']) {
      const words = trigger(name).querySelector('.select__value .label') as HTMLElement;
      await expect(words.getBoundingClientRect().left).toBeGreaterThanOrEqual(trigger(name).querySelector('.starci-core-brand-mark')?.getBoundingClientRect().right ?? 0);
      await expect(words.scrollWidth).toBeLessThanOrEqual(words.clientWidth + 1);
    }
    await userEvent.click(trigger('field'));
    await waitFor(() => expect(document.querySelectorAll('.starci-core-list-option .starci-core-option-logo')).toHaveLength(3));
    const option = document.querySelector('[role="option"]') as HTMLElement;
    await expect(option).toHaveAccessibleName('Claude Code');
  },
};

/** Every logo of the registry on the surface it is read on: a black mark takes the ink, so none is lost in the dark. */
export const Registry: Story = {
  render: () => (
    <G.SurfaceCard>
      <G.Cluster gap="row">
        {LOGOS.map((logo) => <G.Cluster key={logo.name} gap="inline"><G.BrandMark name={logo} /><G.Text>{logo.label}</G.Text></G.Cluster>)}
      </G.Cluster>
    </G.SurfaceCard>
  ),
  play: async ({ canvasElement }) => {
    const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
    const luminance = (color: string) => {
      canvas.clearRect(0, 0, 1, 1);
      canvas.fillStyle = color;
      canvas.fillRect(0, 0, 1, 1);
      const [r = 0, g = 0, b = 0] = [...canvas.getImageData(0, 0, 1, 1).data].map((value) => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const ground = luminance(getComputedStyle(canvasElement.querySelector('.starci-core-surface') as Element).backgroundColor);
    const isDark = ground < 0.2;
    await expect(canvasElement.querySelectorAll('[data-grammar-brand-mark]').length).toBe(LOGOS.length);
    if (!isDark) return;
    for (const mark of canvasElement.querySelectorAll('[data-grammar-brand-mark]')) {
      const ink = luminance(getComputedStyle(mark.querySelector('path') as Element).fill);
      await expect((Math.max(ink, ground) + 0.05) / (Math.min(ink, ground) + 0.05), mark.getAttribute('data-grammar-brand-mark') ?? '').toBeGreaterThan(2);
    }
  },
};

export const People: Story = {
  render: () => <G.RadioGroup label="Vào vai khách" defaultValue="an" options={['An', 'Bình', 'Chi', 'Dũng', 'Em'].map((name) => ({ value: name.toLowerCase(), label: name, avatar: { name: `Nguyễn ${name}` } }))} />,
};
