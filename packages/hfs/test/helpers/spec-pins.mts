import path from 'node:path';
import { canonPins, type CanonPins } from '../../runtime/scripts/hfs/check/canon-pins.mjs';

/**
 * The table of pins of a spec that is not about the numbers of the canon: its own (test/fixtures/pins), where every @starci package stands at a number no
 * release moves, so a raised package runs only the specs that judge the canon's table (canon-pins.heavy.spec.mts holds the two together). It is handed in as `pins`,
 * and to every call that writes or judges the same tree; a check in a process of its own (starci app check) reads the canon's.
 */
export const specPins = (harness?: { readonly version: string }): CanonPins =>
  canonPins({ root: path.resolve(import.meta.dirname, '..', 'fixtures', 'pins'), harness });
