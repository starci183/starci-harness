/** A Button and an IconButton have one height; the large step is the landing hero's. */
import test from "node:test"
import { at, plainTester } from "../../../../eslint-canon-fe/fixtures/tester.ts"
import { oneControlSize } from "./one-control-size.ts"

const BLOCK = at("apps/web/src/components/blocks/Runs/component.tsx")
const HERO = at("apps/web/src/components/blocks/LandingHero/component.tsx")
const code = (body: string): string => `import { Avatar, Button, IconButton } from "@starci/grammar/core"\nexport const A = () => ${body}`

test("one-control-size", () => {
  plainTester().run("one-control-size", oneControlSize, {
    valid: [
      { filename: BLOCK, code: code("<Button onPress={go}>Open</Button>") },
      { filename: BLOCK, code: code('<Avatar name="An" size="lg" />') },
      { filename: BLOCK, code: code("<Button size={step} onPress={go}>Open</Button>") },
      { filename: BLOCK, code: 'const Button = (p) => p.children\nexport const A = () => <Button size="lg">Open</Button>' },
      { filename: HERO, code: code('<Button size="lg" onPress={go}>Start</Button>') },
      { filename: at("apps/web/src/features/pages/landing/component.tsx"), code: code('<Button size="lg" onPress={go}>Start</Button>') },
      { filename: at("scripts/render.tsx"), code: code('<Button size="lg" onPress={go}>Open</Button>') },
    ],
    invalid: [
      { filename: BLOCK, code: code('<Button size="lg" onPress={go}>Open</Button>'), errors: [{ messageId: "large" }] },
      { filename: BLOCK, code: code('<IconButton size={"lg"} label="More" glyph="more" />'), errors: [{ messageId: "large" }] },
    ],
  })
})
