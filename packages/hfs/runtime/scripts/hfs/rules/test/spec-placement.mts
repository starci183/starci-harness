// spec-placement.mts - BE_SPEC_PLACEMENT (`be-spec-placement`): a back-end spec or test file lives in one of the four test layers and nowhere else.
//   - a unit spec is `<name>.service.spec.ts` beside its service, in a slot whose `tests` is `unit-beside` (the slot and the lint rule
//     `unit-test-colocated` judge the name);
//   - integration, e2e and contract specs are `src/tests/{integration,e2e,contract}/...`, the slots whose `tests` is `e2e`;
//   - a nivoos package keeps a spec beside every cell and flow, as its slot demands (HFS_NIVOOS_SPEC_MISSING);
// Every other tracked `*.spec.*`, `*.test.*` or `*-spec.*` file is a finding, `scripts/` and `tools/` included: an operational script
// carries no spec, and a spec that guards one moves into a layer or goes. A file no slot owns (`tools/x.spec.ts`) is judged too, so the
// finding names the rule rather than only the missing slot. Which folder is a layer is read from the slot manifest, never spelled here.
import { found } from '../read.mjs';
import type { Resolver } from '../rule-types.mjs';

const SPEC_PLACEMENT = 'BE_SPEC_PLACEMENT';
/** The rule of a slot that itself asks for a spec beside its sources. */
const SPEC_BESIDE = 'HFS_NIVOOS_SPEC_MISSING';
const SPEC_FILE = /(?:\.(?:spec|test)|-spec)\.[cm]?[jt]sx?$/;
const TEST_SLOT_TESTS = new Set(['unit-beside', 'e2e']);

/** A test file under a name that is no kind of test. */
const WRONG_NAME = /(?:\.test|\.int-spec|\.harness-spec)\.[cm]?[jt]sx?$/;

/** True for a file name that is a spec or a test. */
export const isSpecFile = (file: string) => SPEC_FILE.test(file);

/** The findings of `be-spec-placement` over the tracked paths `files` of a back-end repository; `resolver` names the slots. */
export function specPlacementFindings({ files, resolver }: { files: string[]; resolver: Resolver }) {
  const findings = [];
  for (const file of files) {
    if (file.includes('node_modules/')) continue;
    if (WRONG_NAME.test(file)) {
      findings.push(found(SPEC_PLACEMENT, file, `${file} is a banned kind of test file: a unit spec is <name>.spec.ts beside its subject, any other is *.integration-spec.ts, *.e2e-spec.ts or *.contract-spec.ts under its own src/tests folder`));
      continue;
    }
    if (file.split('/').slice(0, -1).includes('testing')) {
      findings.push(found(SPEC_PLACEMENT, file, `${file} sits in a testing/ folder; doubles and builders live in src/tests/fixtures/ and specs sit beside their subject`));
      continue;
    }
    if (!isSpecFile(file)) continue;
    const classified = resolver.classifyPath(file);
    const slot = classified.status === 'owned' ? resolver.slot(classified.slot) : null;
    if (slot && (TEST_SLOT_TESTS.has(slot.tests) || slot.rules?.includes(SPEC_BESIDE))) continue;
    const where = slot ? `slot ${slot.id}` : 'no slot';
    findings.push(found(SPEC_PLACEMENT, file, `${file} is a spec outside the test layers (${where}); a unit spec is <name>.service.spec.ts beside its service and an integration, e2e or contract spec sits under src/tests/{integration,e2e,contract}; an operational script or a tool carries no spec`));
  }
  return findings;
}
