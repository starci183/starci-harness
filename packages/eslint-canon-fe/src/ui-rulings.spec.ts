/** Navigation selection and Grammar styling remain owned by the public component API. */
// proves: FE_NESTED_VARIANT
// proves: FE_NESTED_VARIANT
// proves: FE_GRAMMAR_LAYOUT_ONLY
// proves: FE_GRAMMAR_LAYOUT_ONLY
import assert from "node:assert/strict";
import test from "node:test";
import { at, slotTester } from "../fixtures/typed/tester.ts";
import {
  rules,
  recommended,
  noGrammarInternalSelector,
} from "./ui-rulings.ts";
import { rules as published, recommended as universal } from "./index.ts";
import { rules as buttonRules } from "./button-intent.ts";

const grammar =
  'import {ListBox, Rail, Sidebar, Button} from "@starci/grammar/core";';
const filename = at("apps/web/src/components/blocks/Messages/index.tsx");
const fixture = (code: string, messageId: string) => ({
  filename,
  code: grammar + code,
  errors: [{ messageId }],
});

test("the UI rules are registered universally at error", () => {
  for (const [name, rule] of Object.entries(rules)) {
    assert.equal(published[name], rule);
    assert.equal(recommended[`starci-fe/${name}`], "error");
    assert.equal(universal[`starci-fe/${name}`], "error");
  }
});

test(`contexts/ui/structure/action/link-or-button.yaml: application selectors cannot restyle Grammar internals`, () => {
    assert.doesNotThrow(() => slotTester().run(
      "no-grammar-internal-selector",
      noGrammarInternalSelector,
      {
        valid: [
          { filename, code: 'const C=()=> <div className="flex min-w-0" />' },
          {
            filename,
            code: 'const classes=cn("[&_.app-row]:flex", active && "gap-4")',
          },
          { filename, code: "const C=()=> <MessageBubble actions={actions} />" },
          { filename, code: 'const note="Grammar owns starci-core-bubble"' },
        ],
        invalid: [
          fixture(
            'const C=()=> <div className="[&_.starci-core-chat-bubble]:bg-transparent" />',
            "internal",
          ),
          fixture(
            'const classes=cn("[&_.starci-core-chat-bubble]:opacity-0")',
            "internal",
          ),
          fixture(
            'const classes=cn(active && "[&_.starci-core-button]:hidden")',
            "internal",
          ),
          fixture(
            'const classes={hover:"[&_.starci-core-chat-actions]:absolute"}',
            "internal",
          ),
          fixture(
            "const classes=`[&_.starci-core-chat-actions]:${tone}`",
            "internal",
          ),
          fixture(
            'const classes="[&_[class^=starci-core-]]:hidden"',
            "internal",
          ),
          {
            filename: at(
              "apps/web/src/components/blocks/Messages/classNames.ts",
            ),
            code: 'export const root=cn("[&_.starci-core-chat-bubble]:bg-transparent")',
            errors: [{ messageId: "internal" }],
          },
        ],
      },
    ));
  });

test("contexts/ui/structure/action/primary-in-item.yaml repeated commands are border and never primary", () => {
  assert.doesNotThrow(() => slotTester().run(
    "no-commit-in-collection-item",
    buttonRules["no-commit-in-collection-item"],
    {
      valid: [
        grammar +
          'const C=()=> rows.map(row=> <Button key={row.id} variant="border" />)',
      ],
      invalid: [
        fixture(
          'const C=()=> rows.map(row=> <Button key={row.id} variant="primary" />)',
          "FE_NO_COMMIT_IN_COLLECTION_ITEM",
        ),
      ],
    },
  ));
});
