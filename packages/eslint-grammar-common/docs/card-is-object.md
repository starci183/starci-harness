# A card is one object

Law module: `card-is-object.ts`. Finding code: `FE_CARD_IS_OBJECT`. Knowledge: `knowledge/ui/presentation/grammar-laws.yaml#CARD-OBJECT`.

A `SurfaceCard` is ONE object: a customer, an agent, a provider, a plan, a message, an approval, a dialog or an overlay. Its body holds the object's name, its facts and a control. A collection (a list, a table, facts, figures, disclosures, a choice), a form and a placeholder stand flat: in a `Section`, or on their own. This rule refuses those shapes written as the body of a card.

Every rule below is an error in `commonGrammarConfig`; none can be switched off or suppressed inline.

## `starci-grammar/card-is-object`

A Grammar `SurfaceCard` of the body kind (no `kind`, or `kind="body"`) whose ONLY content is one of the following, looked through fragments, `cond && x`, `cond ? x : y`, `.map`, and the layout wrappers `Stack`, `Cluster`, `Inline`, `Grid` and a plain `div` (message `collection`, which names the replacement):

| Only content | Stands instead |
|---|---|
| `DataTable` | `<Section title ...><DataTable .../></Section>` |
| `Section` of any kind | the `Section` alone, no card around it |
| `DescriptionList` | `<Section title ...><DescriptionList isDivided items={...} /></Section>` |
| `DisclosureList`, `Accordion` | `<Section title ...><DisclosureList items={...} /></Section>` |
| `Form`, `Fieldset`, `Input`, `Textarea`, `Select`, `ComboBox`, `SearchField`, `NumberField`, `RadioGroup`, `CheckboxGroup` | `<Section title ...><Form .../></Section>` |
| `EmptyNotice` | the `EmptyNotice` on its own |
| `Markdown`, `MarkdownArticle` | `<Section title ...><Markdown .../></Section>` |
| `BarChart`, `LineChart`, `Sparkline`, `ProportionBar`, `MermaidDiagram` | `<Section title ...><BarChart .../></Section>` |

Not flagged: a card with `measure="formCompact"` (the sign-in form with no page around it), on the public site a card whose one content is a `Form` that sends (case-2 below), a `kind="tile"` card, a body card with more than one content (an object's name or facts beside a control is an object), a card with a JSX spread, a `kind` that is not a literal, a non-Grammar `SurfaceCard`, and non-product source. `Meter`, `Progress`, `Timeline` and `ListBox` are not in the table. There is no autofix: the card's `label` becomes the `Section` title, which the author reads.

**Invalid**

```tsx
<SurfaceCard label="Runs"><DataTable columns={columns} rows={runs} /></SurfaceCard>
<SurfaceCard label="Profile"><Form onSubmit={save}><Input label="Name" /></Form></SurfaceCard>
<SurfaceCard><EmptyNotice title="No runs" /></SurfaceCard>
```

**Valid**

```tsx
<Section title="Runs"><DataTable columns={columns} rows={runs} /></Section>
<SurfaceCard label="Agent"><DescriptionList items={facts} /><Button>Pause</Button></SurfaceCard>
<SurfaceCard measure="formCompact" label="Sign in"><Form onSubmit={signIn}><Input label="Email" /></Form></SurfaceCard>
```

### Case-2: the site's request form

On the public site (`isSiteFile`: a `Site…` or `Marketing…` owner of `fe.components`, `fe.feature` or the app's UI package `fe.package.ui`,
the `(site)` route group, a `site…` module) a body card whose ONE content is a Grammar `Form` holding a Grammar `Button type="submit"` is
not refused. The law keeps a console's page flat: there a form is the page's own work and a card around it is a second surface with no
object. A site's contact, sign-up or quote request is the one thing the visitor fills and sends, standing beside its pitch on a band: the
request is the object (a message to the team), and its card is its own ground. Still refused on the site: a form that sends nothing (a
filter), a lone field, a `Fieldset`, a `Section` holding the form, and every collection; in the console nothing changes.

```tsx
// packages/app-ui/src/leaves/SiteCompanyForm/index.tsx
<SurfaceCard><Form label="Contact"><Stack gap="section">{fields}<Button variant="primary" type="submit">Send</Button></Stack></Form></SurfaceCard>
```

Rule ownership: [FE-RULE-OWNERSHIP](../../../contexts/code/fe/README.md#the-placement-test-fe-rule-ownership).
