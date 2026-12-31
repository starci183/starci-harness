# Grammar boundary

Law module: `boundary/grammar-boundary.ts`. Catalogue: `fe-native-form-control` FE_NATIVE_FORM_CONTROL (the grammar owns the element).

Structure, text, media and controls are composed from `@starci/grammar` (or the repository's `<family>-ui` package), not drawn as raw HTML.

Every rule below is an error in `grammarConfig`; none can be switched off or suppressed inline.

## `starci-grammar/no-raw-structural-element`

Structure, text, media and controls are grammar components, not raw HTML; only `fe.package.ui` renderers draw raw tags.

Applies to app source that composes the grammar (slots `fe.feature`, `fe.components`, `fe.route`, `fe.hooks`) and to every workspace package except the `<family>-ui` package (`fe.package.ui`), whose components are the renderers. Spec files render raw HTML as a harness and are not judged; a file no slot owns is not judged.

The refused tags are exactly those `@starci/grammar` has a component for (the twin test reads the package source): `h1-h6` (`Heading`), `p` and `span` (`Text`), `hr` (`Divider`), `label` (`Input`, `Select`, `Textarea`), `form` (`Form`), `fieldset` (`Fieldset`), `dl` `dt` `dd` (`DescriptionList`), `table` `thead` `tbody` `tr` `td` `th` (`DataTable`), `ul` `ol` `li` (`Section` for a long list, `SurfaceListCard`, `StaticStateRow`), `header` (`Section`, `TopBar`), `footer` (`Footer`), `nav` (`NavLandmark` for a named row of links, `Page` for the breadcrumb trail, `TopBar` for the app bar), `section` (`Section` for a named non-card section, `SurfaceCard`), `main` (`WorkspaceShell`), `figure` and `figcaption` (`Image`, `Illustration`, `Video`), `img` and `picture` (`Image`, `Illustration`), `video` (`Video`), `button` (`Button`, `IconButton`), `input` (`Input`, `Switch`, `Checkbox`), `select` (`Select`), `textarea` (`Textarea`). `div`, `br`, `aside` and `article` are not refused: the grammar has no component for them.

An `<a>` whose `href` is an address of this app (`/orders`) is refused too: it reloads the page and drops the locale, so a route is the locale-aware `Link`. An address outside the app and an anchor of the page pass.

Native `<time>` remains available for an absolute timestamp. Live relative time and countdown labels use `RelativeTime` (the universal canon's `starci-fe/no-app-relative-clock`).

**Invalid** (`src/features/pages/home/component.tsx`)

```ts
export const Home = () => <section><p>{t("intro")}</p></section>
```

**Valid** (`src/features/pages/home/component.tsx`)

```ts
export const Home = () => <SurfaceCard><Text>{t("intro")}</Text></SurfaceCard>
```

**Finding code:** `FE_NATIVE_FORM_CONTROL`

**Why:** Raw `<tag>` in `<file>`. Structure, text, media and controls are composed from grammar components, not written as raw HTML.

**Fix:** Replace it with the matching grammar component (`Heading`, `Text`, `SurfaceCard`, ...); if the grammar lacks one, add it to the grammar or the ui package instead of drawing it in place.
