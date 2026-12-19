import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';
import { Matrix, State, familyScope } from './fixtures.js';

type AssertTrue<T extends true> = T;
type AssertNoKey<T, K extends string> = K extends keyof T ? false : true;
type AssertNoXsSize = 'xs' extends NonNullable<G.AvatarProps['size']> ? false : true;

/**
 * Compile-time proof (checked by `tsc -p tsconfig.stories.json`):
 * - `Avatar` has zero look props (`ring`, `stacked`) and keeps the `scale.md` ramp (`sm` | `md` | `lg`, no `xs`).
 * - `AvatarGroup` varies `Avatar` strictly through `AvatarGroupContext`.
 */
export type AvatarGroupContextContractProof = readonly [
  AssertTrue<AssertNoKey<G.AvatarProps, 'ring'>>,
  AssertTrue<AssertNoKey<G.AvatarProps, 'stacked'>>,
  AssertTrue<AssertNoXsSize>,
];

const meta: Meta = {
  title: 'Identity/Avatar group context',
};
export default meta;
type Story = StoryObj;

const members: ReadonlyArray<G.AvatarGroupItem> = [
  { id: 'linh', name: 'Linh Tran', seed: 'linh-tran' },
  { id: 'minh', name: 'Minh Nguyen', seed: 'minh-nguyen', tone: 'danger' },
  { id: 'huy', name: 'Huy Pham', seed: 'huy-pham', kind: 'agent' },
  { id: 'an', name: 'An Le', seed: 'an-le' },
  { id: 'vy', name: 'Vy Vo', seed: 'vy-vo' },
];

const overflowLabel = (count: number) => `${count} more members`;

export const GroupContextLightAndDark: Story = {
  render: (_args, { globals }) => (
    <Matrix maxWidth={720}>
      {(['light', 'dark'] as const).map((theme) => (
        <div key={theme} className={theme} data-theme={theme}>
          <G.GrammarRoot {...familyScope(globals)}>
            <div style={{ padding: '1.5rem', background: 'var(--background, Canvas)' }}>
              <G.Stack gap="row">
                <State label={`${theme}: grid clusters (1, 2, 3, 5 members, including danger ring)`} direction="row">
                  <G.AvatarGroup label="Solo room" layout="grid" size="md" items={members.slice(0, 1)} overflowLabel={overflowLabel} />
                  <G.AvatarGroup label="Pair room" layout="grid" size="md" items={members.slice(0, 2)} overflowLabel={overflowLabel} />
                  <G.AvatarGroup label="Trio room" layout="grid" size="md" items={members.slice(0, 3)} overflowLabel={overflowLabel} />
                  <G.AvatarGroup label="Team room" layout="grid" size="md" items={members} overflowLabel={overflowLabel} />
                  <G.AvatarGroup label="Compact team room" layout="grid" size="sm" items={members} overflowLabel={overflowLabel} />
                </State>
                <State label={`${theme}: overlapping rows (md 40 and sm 24, with danger ring)`} direction="row">
                  <G.AvatarGroup label="Assigned reviewers" layout="row" size="md" items={members} overflowLabel={overflowLabel} />
                  <G.AvatarGroup label="Compact reviewers" layout="row" size="sm" items={members} overflowLabel={overflowLabel} />
                </State>
                <State label={`${theme}: interactive Avatar with status dot (Q06=B)`} direction="row">
                  <G.Avatar
                    name="Support assistant"
                    kind="agent"
                    size="lg"
                    status={{ tone: 'success', label: 'Online' }}
                    onPress={() => undefined}
                  />
                </State>
              </G.Stack>
            </div>
          </G.GrammarRoot>
        </div>
      ))}
    </Matrix>
  ),
};
