/** `no-unused-prop-types` (Sonar S6767): what a component declares and never reads. */
import assert from "node:assert/strict"
import test from "node:test"
import { RuleTester } from "eslint"
import tsParser from "@typescript-eslint/parser"
import { canonTester } from "../../fixtures/typed/tester.ts"
import { noUnusedPropTypes } from "./unused-prop-types.ts"

const tester = canonTester(new RuleTester({ languageOptions: { parser: tsParser, parserOptions: { ecmaFeatures: { jsx: true } } } }))

test("S6767: a member of the props type that the component never reads is removed", () => {
  assert.doesNotThrow(() => tester.run("no-unused-prop-types", noUnusedPropTypes, {
    valid: [
      // every member is read, through the parameter or through a destructuring
      "type Props = { readonly title: string; readonly on: { go: () => void } }\nconst Block = (props: Props) => <h1 onClick={props.on.go}>{props.title}</h1>",
      "type Props = { readonly title: string; readonly note: string }\nconst Block = ({ title, note }: Props) => <h1 title={note}>{title}</h1>",
      "interface Props { readonly title: string }\nconst Block = (props: Props) => { const { title } = props; return <h1>{title}</h1> }",
      // the parameter escapes whole, or is rest-destructured: every member counts as read
      "type Props = { readonly a: string; readonly b: string }\nconst Block = (props: Props) => <Inner {...props} />",
      "type Props = { readonly a: string; readonly b: string }\nconst Block = ({ a, ...rest }: Props) => <Inner a={a} {...rest} />",
      // a type declared elsewhere cannot be seen, and a function without JSX is not a component
      "const Block = (props: Props) => <h1>{props.title}</h1>",
      "type Props = { readonly unused: string }\nconst helper = (props: Props) => 1",
    ],
    invalid: [
      {
        code: "type Props = { readonly state: 'list'; readonly props: { title: string } }\nconst Block = (props: Props) => <h1>{props.props.title}</h1>",
        errors: [{ messageId: "unused", data: { name: "state" } }],
      },
      {
        code: "type Props = { readonly title: string; readonly note: string }\nconst Block = ({ title }: Props) => <h1>{title}</h1>",
        errors: [{ messageId: "unused", data: { name: "note" } }],
      },
      {
        code: "interface Props { readonly title: string; readonly note: string }\nfunction Block(props: Readonly<Props>) { return <h1>{props.title}</h1> }",
        errors: [{ messageId: "unused", data: { name: "note" } }],
      },
    ],
  }))
})
