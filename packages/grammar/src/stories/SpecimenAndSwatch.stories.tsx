import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

/**
 * SPECIMEN CARD, PLACEHOLDER SLOT & TOKEN COLOR SWATCH (A19-25).
 * Drawn in both families (Core and Offset Pop through the Family toolbar) and both light and dark modes,
 * with real Vietnamese and English copy:
 * - `SpecimenCard` (`kind="artwork"` with `artworkInk="dark" | "light" | "accent"`; `kind="type"` with Vietnamese diacritics);
 * - `PlaceholderSlot` (`kind="mark"` dashed logo frames; `kind="card"` dashed story-card formats tagged as examples);
 * - `ColorSwatch` (registered CSS design token mode with copy-on-press feedback, alongside the existing literal color mode).
 */
const meta: Meta = { title: 'Content & Display/Specimen, Placeholder & Swatch', parameters: { layout: 'fullscreen' } };
export default meta;
type Story = StoryObj;

const Frame = ({ children }: { readonly children: React.ReactNode }) => (
  <div style={{ maxInlineSize: 960, padding: 24, background: 'var(--background)' }}>
    <G.Stack gap="section">{children}</G.Stack>
  </div>
);

/** Artwork specimens drawn in dark, light, and accent inks, plus a Vietnamese typography specimen. */
export const SpecimenCards: Story = {
  render: () => (
    <Frame>
      <G.Grid kind="cards" columns={3} gap="card">
        <G.SpecimenCard
          kind="artwork"
          artworkInk="dark"
          label="Primary dark-ink wordmark"
          caption="Dark-ink lockup — automatic light canvas"
          artwork={<G.Text role="title.page">NIVO OS</G.Text>}
        />
        <G.SpecimenCard
          kind="artwork"
          artworkInk="light"
          label="Light-ink inverted lockup"
          caption="Light-ink lockup — automatic high-contrast surface"
          artwork={<G.Text role="title.page">NIVO</G.Text>}
        />
        <G.SpecimenCard
          kind="artwork"
          artworkInk="accent"
          label="Accent-ink compact mark"
          caption="Accent-ink mark — automatic soft accent surface"
          artwork={<G.Text role="title.page">N</G.Text>}
        />
      </G.Grid>
      <G.SpecimenCard
        kind="type"
        label="Inter Vietnamese typography specimen"
        glyph="Aa"
        sample="Tiếng Việt đầy đủ dấu thanh trong từng dòng giao diện vận hành."
        marks="a á à ả ã ạ ă ắ ằ ẳ ẵ ặ â ấ ầ ẩ ẫ ậ đ e é è ẻ ẽ ẹ ê ế ề ể ễ ệ 0 1 2 3 4 5 6 7 8 9"
      />
      <G.Grid kind="cards" columns={2} gap="card">
        <G.SpecimenCard kind="artwork" label="Loading artwork specimen" artwork={null} isLoading />
        <G.SpecimenCard kind="type" glyph="Aa" sample="Loading type specimen" isLoading />
      </G.Grid>
    </Frame>
  ),
};

/** Dashed placeholder mark frames and example story-card formats tagged so readers never mistake them for live customers. */
export const PlaceholderSlots: Story = {
  render: () => (
    <Frame>
      <G.Grid kind="cards" columns={3} gap="card">
        <G.PlaceholderSlot kind="mark" label="Partner mark 01" tag="Ví dụ" />
        <G.PlaceholderSlot kind="mark" label="Partner mark 02" tag="Ví dụ" />
        <G.PlaceholderSlot kind="mark" label="Partner mark 03" tag="Ví dụ" />
      </G.Grid>
      <G.Grid kind="cards" columns={2} gap="card">
        <G.PlaceholderSlot
          kind="card"
          tag="Ví dụ"
          eyebrow="Doanh nghiệp bán lẻ · 120 nhân sự"
          meta="Quản trị đơn hàng & tồn kho"
          headline="Giảm 42% thời gian đối soát cuối ngày"
          summary="Định dạng mẫu cho câu chuyện khách hàng đã đồng ý công bố bằng văn bản."
          footnote="Đọc 3 phút"
        />
        <G.PlaceholderSlot
          kind="card"
          tag="Example"
          eyebrow="Regional logistics · 85 staff"
          meta="Dispatch & billing operations"
          headline="Cut invoice reconciliation from 2 days to 3 hours"
          summary="Format preview reserved until written customer sign-off is on file."
          footnote="4 min read"
        />
      </G.Grid>
      <G.Grid kind="cards" columns={2} gap="card">
        <G.PlaceholderSlot kind="mark" label="Loading mark" isLoading />
        <G.PlaceholderSlot kind="card" tag="Example" eyebrow="Loading" headline="Loading" isLoading />
      </G.Grid>
    </Frame>
  ),
};

/** Token-driven copyable swatches painted from registered design tokens alongside the literal swatch. */
export const TokenColorSwatches: Story = {
  render: () => (
    <Frame>
      <G.Grid kind="cards" columns={3} gap="card">
        <G.ColorSwatch
          token="--accent"
          label="Brand accent"
          description="Primary actions, active indicators, and meter fills"
          copiedLabel="Đã chép"
        />
        <G.ColorSwatch
          token="--surface-secondary"
          label="Subtle surface"
          description="Grouped bands and secondary regions"
          copiedLabel="Đã chép"
        />
        <G.ColorSwatch
          token="--info-soft"
          label="Info soft ground"
          description="Informative banners and calm notices"
          copiedLabel="Đã chép"
        />
      </G.Grid>
      <G.Cluster gap="row" align="center">
        <G.ColorSwatch color="#1f6feb" label="User-chosen tag colour" />
        <G.ColorSwatch token="--accent" label="Static token swatch" description="Read-only preview" />
        <G.ColorSwatch token="--accent" label="Loading token swatch" isLoading />
      </G.Cluster>
    </Frame>
  ),
};
