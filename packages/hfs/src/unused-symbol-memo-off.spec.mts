// The existing `unused-symbol` specs again with the value-flow memo off (every path walked, no dedupe, no caps, as before the memo): each
// keeps its expected verdicts both ways, so the memo changes no verdict they pin.
import { useFlowMemo } from '../runtime/scripts/hfs/rules/unused-symbol-flow.mjs';

useFlowMemo(false);
await import('./hfs-unused-symbol.spec.mts');
await import('./unused-symbol-flow.spec.mts');
await import('./hfs-unused-symbol-ledger.spec.mts');
