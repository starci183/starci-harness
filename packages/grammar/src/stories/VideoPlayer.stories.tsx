import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import * as G from '../common/index.js';
import { Matrix, State } from './fixtures.js';

/**
 * VideoPlayer: interactive video player with Grammar-owned play/pause, seek scrubber,
 * mute, WebVTT captions, playback speed, chapter navigation and poster controls.
 * Covers both Core and Offset Pop families in light and dark modes via the Storybook toolbar.
 */
const meta: Meta = { title: 'Media/VideoPlayer', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const SOURCES = [{ src: '/media/clip.webm', type: 'video/webm' }] as const;
const POSTER = { src: '/media/poster.svg' } as const;
const TRACKS = [
  { src: '/media/captions.vtt', kind: 'captions', srcLang: 'en', label: 'English captions', isDefault: true },
] as const;

const CHAPTERS: readonly G.VideoPlayerChapter[] = [
  { id: 'connect', label: 'Connect workspace channels', startSeconds: 0 },
  { id: 'route', label: 'Route incoming customer requests', startSeconds: 1.5 },
  { id: 'review', label: 'Review and approve team replies', startSeconds: 3 },
];

/** Standard player with poster, WebVTT captions, seek scrubber, mute and play/pause controls. */
export const Default: Story = {
  render: () => (
    <div style={{ maxWidth: 640 }}>
      <G.VideoPlayer
        title="Workspace walkthrough recording"
        sources={SOURCES}
        poster={POSTER}
        tracks={TRACKS}
        caption="Recorded on desktop at 16:9 with English WebVTT captions enabled by default."
        loading="eager"
      />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const root = canvasElement.querySelector<HTMLElement>('[data-component="VideoPlayer"]');
    expect(root).not.toBeNull();
    expect(root?.getAttribute('data-tier')).toBe('branch');

    const muteButton = canvas.getByRole('button', { name: 'Mute audio' });
    await userEvent.click(muteButton);
    expect(root?.getAttribute('data-grammar-video-player-muted')).toBe('true');

    const captionsButton = canvas.getByRole('button', { name: 'Hide captions' });
    await userEvent.click(captionsButton);
    expect(root?.getAttribute('data-grammar-video-player-captions')).toBe('false');
  },
};

/** Full product demo player with chapter navigation, playback speed selector and caption. */
export const ChaptersAndSpeed: Story = {
  render: () => (
    <div style={{ maxWidth: 680 }}>
      <G.VideoPlayer
        title="Automated order intake demo"
        sources={SOURCES}
        poster={POSTER}
        tracks={TRACKS}
        chapters={CHAPTERS}
        rates={[1, 1.5, 2]}
        caption="Select any chapter to jump directly to that moment, or adjust playback speed."
        loading="eager"
      />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const rate2x = canvas.getByRole('radio', { name: '2×' });
    await userEvent.click(rate2x);
    expect(rate2x.getAttribute('aria-checked')).toBe('true');

    const chapter2 = canvas.getByRole('button', { name: /Route incoming customer requests/ });
    await userEvent.click(chapter2);
    expect(chapter2.getAttribute('aria-current')).toBe('step');
  },
};

/** Aspect ratios (16:9, 9:16, 1:1) and states: loading shimmer, error, unsupported with custom labels, and autoPlay loop. */
export const StatesAndRatios: Story = {
  render: () => (
    <Matrix maxWidth={640}>
      <State label="isLoading: skeleton parity in the ready box" direction="column">
        <G.VideoPlayer
          title="Loading walkthrough"
          sources={SOURCES}
          poster={POSTER}
          chapters={CHAPTERS}
          rates={[1, 2]}
          isLoading
        />
      </State>
      <State label="error: missing media file" direction="column">
        <G.VideoPlayer
          title="Missing recording"
          sources={[{ src: '/media/does-not-exist.webm', type: 'video/webm' }]}
          loading="eager"
        />
      </State>
      <State label="unsupported: no playable source, custom labels" direction="column">
        <G.VideoPlayer
          title="Unsupported recording"
          sources={[]}
          loading="eager"
          labels={{
            unsupported: 'Trình duyệt này không thể phát đoạn ghi hình.',
            play: 'Phát video',
            pause: 'Tạm dừng',
          }}
        />
      </State>
      <State label="1:1 ratio with autoPlay and loop" direction="column">
        <div style={{ maxWidth: 360 }}>
          <G.VideoPlayer
            title="Square product loop"
            sources={SOURCES}
            poster={POSTER}
            ratio="1:1"
            autoPlay
            loop
            loading="eager"
          />
        </div>
      </State>
      <State label="9:16 portrait ratio" direction="column">
        <div style={{ maxWidth: 260 }}>
          <G.VideoPlayer
            title="Portrait walkthrough"
            sources={SOURCES}
            poster={POSTER}
            ratio="9:16"
            loading="eager"
          />
        </div>
      </State>
    </Matrix>
  ),
};

/** VideoPlayer composed beside neighbours inside a SurfaceCard and in a narrow container. */
export const InsideSurfaceAndNarrow: Story = {
  render: () => (
    <Matrix maxWidth={680}>
      <State label="Inside a SurfaceCard beside Heading and Text" direction="column">
        <G.SurfaceCard>
          <G.Stack gap="row">
            <G.Heading level={2}>Onboarding walkthrough</G.Heading>
            <G.Text tone="muted">
              Watch how incoming messages are triaged, drafted and approved in under two minutes.
            </G.Text>
            <G.VideoPlayer
              title="Onboarding walkthrough"
              sources={SOURCES}
              poster={POSTER}
              tracks={TRACKS}
              chapters={CHAPTERS}
              rates={[1, 1.5, 2]}
              loading="eager"
            />
          </G.Stack>
        </G.SurfaceCard>
      </State>
      <State label="Narrow container (320px rail)" direction="column">
        <div style={{ maxWidth: 320 }}>
          <G.VideoPlayer
            title="Compact rail recording"
            sources={SOURCES}
            poster={POSTER}
            tracks={TRACKS}
            rates={[1, 2]}
            loading="eager"
          />
        </div>
      </State>
    </Matrix>
  ),
};
