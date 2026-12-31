/** Regression proof for app composition of Grammar surface context and panel lists. */
// proves: FE_HAND_BUILT_PANES
// proves: FE_HAND_BUILT_PANES
// proves: FE_HEADING_ABOVE_CARD
// proves: FE_HEADING_ABOVE_CARD
// proves: FE_COMMAND_FILLS_HEADER
// proves: FE_COMMAND_FILLS_HEADER
// proves: FE_TABLE_IN_CARD
// proves: FE_TABLE_IN_CARD
// proves: FE_GRAMMAR_LAYOUT_ONLY
// proves: FE_GRAMMAR_LAYOUT_ONLY
import assert from "node:assert/strict"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { ESLint, RuleTester } from "eslint"
import tsParser from "@typescript-eslint/parser"
import { noAppSurfacePaint, rules } from "./surface-rules.ts"
import { eslintRule } from "../lib/eslint-boundary.ts"
import { canonTester } from "../../fixtures/typed/tester.ts"

const tester = () => canonTester(new RuleTester({ languageOptions: { parser: tsParser, ecmaVersion: "latest", sourceType: "module", parserOptions: { ecmaFeatures: { jsx: true } } } }))
const grammar = 'import { SurfaceCard, SearchField, ListBox } from "@starci/grammar/core"; '
const surface = { messageId: "surface" }

test(`layout-only: valid layout passes and invalid raw surface paint is refused`, () => {
assert.doesNotThrow(() => tester().run("no-app-surface-paint", noAppSurfacePaint, {
  valid: [
    'const Page = () => <div className="flex gap-2 w-full" />',
    'const label = "bg-surface"',
    'const Page = () => <div className="surfaceish flex-col text-center text-wrap" />',
    'const Page = () => <div className="grid grid-cols-2 p-4 overflow-hidden [grid-template-columns:1fr_2fr]" />',
    'const Page = () => <div style={{display:"grid",gap:2,width:"100%",textAlign:"center"}} />',
    'const styles={clean:{display:"flex"},dirty:{backgroundColor:"var(--surface)"}}; const {clean:alias}=styles; const Page=()=> <div style={alias} />',
    'const backgroundColor="width"; const Page=()=> <div style={{[backgroundColor]:12}} />',
    'const Page=()=> <div style={color === "red" && {display:"flex"}} />',
    'const Page = () => <div data-theme="bg-surface" />',
    'const styles = {clean:"flex",dirty:"bg-surface"}; const {clean}=styles; const Page=()=> <div className={clean} />',
    'const styles = {clean:"flex",dirty:"bg-surface"}; const {clean:alias}=styles; const Page=()=> <div className={alias} />',
    'const className="title"; const props={[className]:"bg-surface"}; const Page=()=> <div {...props} />',
  ],
  invalid: [
    { code: 'const Page = () => <div className="bg-surface" />', errors: [surface] },
    { code: 'const Page = () => <Panel className="md:dark:!bg-surface/80" />', errors: [surface] },
    { code: 'const Page = () => <div className="[&:hover]:bg-surface!" />', errors: [surface] },
    { code: 'const Page = () => <div className={`flex bg-surface ${extra}`} />', errors: [surface] },
    { code: 'const Page = () => <div className={cn("flex", selected && "bg-surface")} />', errors: [surface] },
    { code: 'const paint = "bg-surface"; const Page = () => <div className={paint} />', errors: [surface] },
    { code: 'const styles = { panel: "dark:bg-surface/50" }; const Page = () => <div className={styles.panel} />', errors: [surface] },
    { code: 'const styles = { panel: "dark:bg-surface/50" }; const Page = () => <div className={styles["panel"]} />', errors: [surface] },
    { code: 'const classes = cva("bg-surface", { variants: { selected: { yes: "bg-surface" } } })', errors: [surface, surface] },
    { code: 'const Page = () => <Panel classNames={{ base: "bg-surface" }} />', errors: [surface] },
    { code: 'const panelClass = cn({ "bg-surface": selected })', errors: [surface] },
    { code: 'const props = { className: "bg-surface" }; const Page = () => <div {...props} />', errors: [surface] },
    { code: 'const Page = () => <div {...{className: "bg-surface"}} />', errors: [surface] },
    { code: 'const styles={clean:"flex",dirty:"bg-surface"}; const {dirty:alias}=styles; const Page=()=> <div className={alias} />', errors: [surface] },
    { code: 'const Page=()=> <div className="md:!bg-surface-secondary/80" />', errors: [surface] },
    { code: 'const Page=()=> <div className="dark:bg-surface-tertiary!" />', errors: [surface] },
    { code: 'const Page=()=> <div className="bg-surface-other" />', errors: [surface] },
    ...["bg-surfaceish", "bg-white", "bg-[var(--surface)]", "bg-(--surface)", "bg-gradient-to-r", "from-white", "via-slate-100", "to-black", "shadow-lg", "shadow-none", "inset-shadow-sm", "ring-2", "ring-slate-500", "inset-ring-1", "outline-hidden", "outline-2", "border", "border-0", "border-t-red-500", "border-[var(--surface)]", "divide-y", "rounded-lg", "text-red-500", "text-[var(--color)]", "text-sm", "font-semibold", "decoration-red-500", "underline", "fill-current", "stroke-2", "accent-blue-500", "caret-red-500", "opacity-50", "mix-blend-multiply", "backdrop-blur-sm", "blur-sm", "drop-shadow-lg", "filter-none", "-hue-rotate-90", "mask-linear-45", "[mask-image:linear-gradient(black,transparent)]", "[background:var(--surface)]", "[box-shadow:var(--shadow)]", "[border-color:var(--line)]", "[color:var(--ink)]", "[text-decoration:underline]", "[-webkit-text-fill-color:red]", "md:hover:!shadow-md", "[&:hover]:bg-white!"].map((utility) => ({ code: `const Page=()=> <div className="${utility}" />`, errors: [surface] })),
    ...["background", "backgroundColor", "border", "borderTopColor", "borderRadius", "boxShadow", "color", "outlineColor", "fontWeight", "textShadow", "fill", "strokeWidth", "opacity", "filter", "backdropFilter", "mixBlendMode", "maskImage", "letterSpacing", "lineHeight"].map((property) => ({ code: `const Page=()=> <div style={{${property}:value}} />`, errors: [surface] })),
    { code: 'const paint={backgroundColor:"var(--surface)"}; const Page=()=> <div style={paint} />', errors: [surface] },
    { code: 'const paint={boxShadow:"var(--shadow)"}; const Page=()=> <div style={{...paint,display:"flex"}} />', errors: [surface] },
    { code: 'const Page=()=> <div style={active ? {display:"flex"} : {borderColor:"var(--line)"}} />', errors: [surface] },
    { code: 'const Page=()=> <div style={active && {color:ink}} />', errors: [surface] },
    { code: 'const styles={clean:{display:"flex"},dirty:{backgroundColor:"var(--surface)"}}; const {dirty:alias}=styles; const Page=()=> <div style={alias} />', errors: [surface] },
    { code: 'const property="backgroundColor"; const Page=()=> <div style={{[property]:paint}} />', errors: [surface] },
    { code: 'const Page=()=> <div style={{"background-color":"var(--surface)"}} />', errors: [surface] },
    { code: 'const props={style:{backgroundColor:"var(--surface)"}}; const Page=()=> <div {...props} />', errors: [surface] },
    { code: 'const Page=()=> <div {...{style:{boxShadow:shadow}}} />', errors: [surface] },
  ],
}))
})

test("the typed lint of an app follows imported colocated class declarations for surface paint", async () => {
  const root = mkdtempSync(join(tmpdir(), "starci-fe-surface-"))
  try {
    writeFileSync(join(root, "tsconfig.json"), JSON.stringify({ compilerOptions: { jsx: "preserve", strict: true, target: "ES2022", module: "ESNext", moduleResolution: "Bundler" }, include: ["*.ts", "*.tsx"] }))
    writeFileSync(join(root, "classNames.ts"), [
      'declare function cn(...args: unknown[]): string',
      'declare function alwaysSecondary(value: string): "secondary"',
      'export const styles = { clean: "py-2", raw: cn("dark:bg-surface/70") }',
      'export const primary = "primary"',
      'export const secondary = alwaysSecondary("primary")',
      'export const template = `flex bg-surface ${true}`',
      'export const cleanProps = {className: "py-2"}',
      'export const fieldProps = {variant: "primary"}',
      'export const secondaryProps = {variant: "secondary"}',
      'declare const name: string',
      'export const comparedProps = {variant: (name === "primary" && "secondary") || "secondary"}',
      'export const paintStyle = { backgroundColor: "var(--surface)" }',
      'export const numericPaint = { opacity: 0.5 }',
      'export const layoutStyle = { display: "grid", gap: 2 }',
      'export const nestedStyle = { clean: layoutStyle, dirty: { boxShadow: "var(--shadow)" } }',
      'export const styleSpread = { ...numericPaint, width: "100%" }',
      'const paintKey = "borderColor"',
      'export const computedStyle = { [paintKey]: "var(--line)" }',
      'export const paintProps = { style: paintStyle }',
      'export const layoutProps = { style: layoutStyle }',
      'export const classProps = { className: "bg-white" }',
      'export const otherProps = { title: "bg-white" }',
    ].join("\n"))
    const cases = [
      { code: grammar + 'import { styles } from "./classNames"; const Page = () => <div className={styles.raw} />', ids: ["surface"] },
      { code: grammar + 'import { styles, secondary } from "./classNames"; const Page = () => <SurfaceCard><SearchField variant={secondary} /><div className={styles.clean}><ListBox /></div></SurfaceCard>', ids: [] },
      { code: grammar + 'import { template } from "./classNames"; const Page = () => <div className={template} />', ids: ["surface"] },
      { code: grammar + 'import { styles } from "./classNames"; const {clean:alias}=styles; const Page=()=> <div className={alias}><ListBox /></div>', ids: [] },
      { code: 'import { paintStyle } from "./classNames"; const Page=()=> <div style={paintStyle} />', ids: ["surface"] },
      { code: 'import { numericPaint } from "./classNames"; const Page=()=> <div style={numericPaint} />', ids: ["surface"] },
      { code: 'import { layoutStyle } from "./classNames"; const Page=()=> <div style={layoutStyle} />', ids: [] },
      { code: 'import { nestedStyle } from "./classNames"; const Page=()=> <div style={nestedStyle.clean} />', ids: [] },
      { code: 'import { nestedStyle } from "./classNames"; const Page=()=> <div style={nestedStyle.dirty} />', ids: ["surface"] },
      { code: 'import { nestedStyle } from "./classNames"; const {dirty:alias}=nestedStyle; const Page=()=> <div style={alias} />', ids: ["surface"] },
      { code: 'import { styleSpread } from "./classNames"; const Page=()=> <div style={styleSpread} />', ids: ["surface"] },
      { code: 'import { computedStyle } from "./classNames"; const Page=()=> <div style={computedStyle} />', ids: ["surface"] },
      { code: 'import { paintProps } from "./classNames"; const Page=()=> <div {...paintProps} />', ids: ["surface"] },
      { code: 'import { layoutProps } from "./classNames"; const Page=()=> <div {...layoutProps} />', ids: [] },
      { code: 'import { classProps } from "./classNames"; const Page=()=> <div {...classProps} />', ids: ["surface"] },
      { code: 'import { otherProps } from "./classNames"; const Page=()=> <div {...otherProps} />', ids: [] },
    ]
    for (const [index, entry] of cases.entries()) writeFileSync(join(root, `Page${index}.tsx`), entry.code)
    const eslint = new ESLint({ cwd: root, overrideConfigFile: true, overrideConfig: [{
      files: ["**/*.tsx"],
      languageOptions: { parser: tsParser, parserOptions: { project: join(root, "tsconfig.json"), tsconfigRootDir: root, ecmaFeatures: { jsx: true } } },
      plugins: { surface: { rules: Object.fromEntries(Object.entries(rules).map(([name, rule]) => [name, eslintRule(rule)])) } },
      rules: Object.fromEntries(Object.keys(rules).map((name) => [`surface/${name}`, "error"])),
    }] })
    for (const [index, entry] of cases.entries()) {
      const [result] = await eslint.lintFiles([join(root, `Page${index}.tsx`)])
      assert.ok(result)
      assert.deepEqual(result.messages.map((message) => message.messageId), entry.ids, entry.code)
    }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
