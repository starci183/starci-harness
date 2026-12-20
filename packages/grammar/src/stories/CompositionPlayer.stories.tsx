import type { Meta, StoryObj } from '@storybook/react-vite';
import { useRef, useState } from 'react';
import { AbsoluteFill, interpolate, useCurrentFrame } from 'remotion';
import { expect } from 'storybook/test';
import * as G from '../common/index.js';
import { CompositionPlayer, type CompositionPlayerRef } from '../core/ext/remotion/index.js';
import '../core/ext/remotion/styles.css';

/**
 * `CompositionPlayer` (A21, `@starci/grammar/core/ext/remotion`): a Remotion composition played in the page. It fills its container's width at the
 * composition's aspect ratio, draws no controls of its own (the app's controls drive its `ref`), and never starts by itself under reduced motion.
 * Look at: the 16:9 reel at full width, the same reel in a 360px pane (the box keeps 16:9), the 9:16 phone reel, the reel inside a ProductFrame, and the
 * app's own controls (play, pause, a chapter jump) driving the handle.
 */
const meta: Meta = { title: 'Media/CompositionPlayer', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

type ReelProps = { readonly title: string; readonly line: string };

/** A small composition drawn with Grammar's parts: the title rises in, then its line fades in. */
const Reel = ({ title, line }: ReelProps) => {
  const frame = useCurrentFrame();
  const rise = interpolate(frame, [0, 30], [24, 0], { extrapolateRight: 'clamp' });
  const fade = interpolate(frame, [20, 50], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  return (
    <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', background: 'var(--surface-secondary)' }}>
      <div style={{ translate: `0 ${String(rise)}px`, textAlign: 'center' }}>
        <G.Heading level={2}>{title}</G.Heading>
        <div style={{ opacity: fade }}>
          <G.Text tone="muted">{line}</G.Text>
        </div>
      </div>
    </AbsoluteFill>
  );
};

const REEL: ReelProps = { title: 'Một yêu cầu đi qua NIVO OS', line: 'Khách nhắn Zalo, AI soạn trả lời, quản lý duyệt, tin được gửi trong hai phút.' };

const Wide = () => (
  <CompositionPlayer label="Reel: một yêu cầu đi qua NIVO OS" component={Reel} inputProps={REEL} durationInFrames={150} fps={30} compositionWidth={1280} compositionHeight={720} initialFrame={60} loop />
);

/** The 16:9 reel at the full width of the story. */
export const FullWidth: Story = {
  render: () => <Wide />,
  play: async ({ canvasElement }) => {
    const frame = canvasElement.querySelector<HTMLElement>('.starci-composition-player-frame');
    expect(frame).not.toBeNull();
    if (frame !== null) expect(Math.abs(frame.getBoundingClientRect().width / frame.getBoundingClientRect().height - 16 / 9)).toBeLessThan(0.02);
  },
};

/** The same reel in a narrow pane (360px) and a 9:16 phone reel beside it: each box keeps its composition's ratio and fills its column. */
export const NarrowAndPortrait: Story = {
  render: () => (
    <G.Cluster gap="section" align="start">
      <div style={{ inlineSize: 360 }}>
        <Wide />
      </div>
      <div style={{ inlineSize: 240 }}>
        <CompositionPlayer label="Reel trên điện thoại" component={Reel} inputProps={{ title: 'Trên điện thoại', line: 'Tin nhắn tới, AI trả lời.' }} durationInFrames={120} fps={30} compositionWidth={1080} compositionHeight={1920} initialFrame={60} />
      </div>
    </G.Cluster>
  ),
};

/** Inside a ProductFrame at the composition's design size, the console reel of a landing hero. */
export const InProductFrame: Story = {
  render: () => (
    <G.ProductFrame width={1280} height={720} title="app.nivo.vn · Lead" label="Bản xem trước bảng điều khiển">
      <Wide />
    </G.ProductFrame>
  ),
};

const Controlled = () => {
  const ref = useRef<CompositionPlayerRef>(null);
  const [frame, setFrame] = useState(0);
  return (
    <G.Stack gap="row">
      <CompositionPlayer ref={ref} label="Reel có điều khiển riêng" component={Reel} inputProps={REEL} durationInFrames={150} fps={30} compositionWidth={1280} compositionHeight={720} />
      <G.Cluster gap="inline">
        <G.Button onPress={() => ref.current?.play()}>Phát</G.Button>
        <G.Button onPress={() => ref.current?.pause()}>Dừng</G.Button>
        <G.Button
          onPress={() => {
            ref.current?.seekTo(90);
            setFrame(ref.current?.getCurrentFrame() ?? 0);
          }}
        >
          Tới chương 2
        </G.Button>
        <G.Text role="caption" tone="muted" tabular>{`Khung ${String(frame)}`}</G.Text>
      </G.Cluster>
    </G.Stack>
  );
};

/** The app's own controls drive the handle (`ref`): play, pause and a chapter jump; the player draws none. */
export const AppControls: Story = { render: () => <Controlled /> };
