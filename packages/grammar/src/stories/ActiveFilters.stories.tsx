import type { Meta, StoryObj } from '@storybook/react';
import { Matrix } from './fixtures.js';
import { State } from './fixtures.js';
import { useState } from 'react';
import * as G from '../common/index.js';
import { userEvent } from 'storybook/test';
import { within } from 'storybook/test';

const meta: Meta = { title: 'Catalog/ActiveFilters' };
export default meta;

type Story = StoryObj

const boxOf = (root: ParentNode, selector: string): HTMLElement => {
  const found = root.querySelector<HTMLElement>(selector)
  if (found === null) throw new Error(`no element for ${selector}`)
  return found
}

const CRITERIA: ReadonlyArray<G.TagGroupItem> = [
  { id: "status", label: "Status: Open" },
  { id: "owner", label: "Owner: Mai Phuong" },
  { id: "period", label: "This week" },
  { id: "tag", label: "Tag: Priority" },
]

const ActiveFilters = ({ width }: { readonly width?: number }) => {
  const [items, setItems] = useState(CRITERIA)
  return (
    <div style={width === undefined ? undefined : { maxInlineSize: width }}>
      <G.TagGroup
        label="Active filters"
        items={items}
        onRemove={(ids) => setItems((current) => current.filter((item) => !ids.includes(item.id)))}
        removeLabel={(label) => `Remove ${label}`}
        onClearAll={() => setItems([])}
        clearAllLabel="Clear all"
        emptyContent="No filters"
      />
    </div>
  )
}

/** The values a toolbar applied, each removable, with "Clear all" after the last chip; the action leaves with the last chip. */
export const ActiveFilterValues: Story = {
  render: () => (
    <Matrix maxWidth={760}>
      <State label="wide" direction="column"><div data-story-filters="wide"><ActiveFilters /></div></State>
      <State label="narrow (wraps; Clear all drops under the chips)" direction="column"><div data-story-filters="narrow"><ActiveFilters width={260} /></div></State>
    </Matrix>
  ),
  play: async ({ canvasElement }) => {
    const wide = boxOf(canvasElement, '[data-story-filters="wide"]')
    await userEvent.click(boxOf(wide, "[data-grammar-tag-id=\"status\"] [data-grammar-tag-remove]"))
    await userEvent.click(within(wide).getByRole("button", { name: "Clear all" }))
  },
}

ActiveFilterValues.parameters = { ...{ layout: "padded" }, ...ActiveFilterValues.parameters };
