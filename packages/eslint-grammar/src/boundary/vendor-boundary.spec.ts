import assert from "node:assert/strict"
import test from "node:test"
import { at, slotTester } from "../../../eslint-canon-fe/fixtures/typed/tester.ts"
import { rules, recommended, vendorPrimitiveHasNamedOwner } from "./vendor-boundary.ts"

test("vendor boundary publishes only ordinary ownership rules", () => {
  assert.deepEqual(Object.keys(rules).sort(), [
    "vendor-primitive-has-named-owner",
  ].sort())
  assert.deepEqual(Object.keys(recommended).sort(), Object.keys(rules).map((name) => `starci-grammar/${name}`).sort())
})

test("no file of an app takes a toast of HeroUI", () => {
  slotTester().run("vendor-primitive-has-named-owner", vendorPrimitiveHasNamedOwner, {
    valid: [
      { filename: at("apps/web/src/modules/toast/api.ts"), code: "import { toastQueue } from '@starci/grammar/common'" },
      { filename: at("apps/web/src/components/providers/AppProviders/index.tsx"), code: "import { Toaster } from '@starci/grammar/common'" },
      { filename: at("apps/web/src/app/[locale]/providers.tsx"), code: "import { I18nProvider } from '@heroui/react'" },
    ],
    invalid: [
      { filename: at("apps/web/src/modules/toast/toast.ts"), code: "import { toast as heroToast } from '@heroui/react'", errors: [{ messageId: "toast" }] },
      { filename: at("apps/web/src/components/providers/AppProviders/index.tsx"), code: "import { ToastProvider } from '@heroui/react'", errors: [{ messageId: "toast" }] },
      { filename: at("apps/web/src/components/leaves/Notice/index.tsx"), code: "import { Toast } from '@heroui/react'", errors: [{ messageId: "toast" }] },
      { filename: at("apps/web/src/modules/toast/index.ts"), code: "export { toast } from '@heroui/react'", errors: [{ messageId: "toast" }] },
      // one import, one finding: the toast names the Grammar's part, which is what to do about it
      { filename: at("apps/web/src/components/blocks/ProjectCard/index.tsx"), code: "import { Card, toast } from '@heroui/react'", errors: [{ messageId: "toast" }] },
    ],
  })
})

test("leaves, branches and colocated classNames modules own the HeroUI primitives", () => {
  const tester = slotTester()
  const HEROUI = "import { Card } from '@heroui/react'"
  tester.run("vendor-primitive-has-named-owner", vendorPrimitiveHasNamedOwner, {
    valid: [
      { filename: at("apps/web/src/components/blocks/ProjectCard/classNames.ts"), code: "import { cn } from '@heroui/react'" },
      { filename: at("apps/web/src/components/leaves/Badge/index.tsx"), code: HEROUI },
      { filename: at("apps/web/src/components/branches/Modal/component.tsx"), code: HEROUI },
      // a shared package leaf and its classNames are owners too
      { filename: at("packages/app-ui/src/leaves/Badge/index.tsx"), code: HEROUI },
      { filename: at("packages/app-ui/src/composites/Card/classNames.ts"), code: HEROUI },
      // not a component owner: the folder name alone does not make one, and no slot owns overlays
      { filename: at("apps/web/src/modules/components/x.ts"), code: HEROUI },
      { filename: at("apps/web/src/components/overlays/Modal/index.tsx"), code: HEROUI },
      { filename: at("apps/web/src/components/blocks/ProjectCard/index.tsx"), code: "import { x } from 'other'" },
    ],
    invalid: [
      { filename: at("apps/web/src/components/blocks/ProjectCard/index.tsx"), code: HEROUI, errors: [{ messageId: "owner" }] },
      { filename: at("apps/web/src/components/composites/Row/component.tsx"), code: HEROUI, errors: [{ messageId: "owner" }] },
      { filename: at("packages/app-ui/src/composites/Row/index.tsx"), code: HEROUI, errors: [{ messageId: "owner" }] },
    ],
  })
})
