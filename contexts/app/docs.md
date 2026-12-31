# What people read about an app

Write from what the code does now: read it, and the concept of every folder the text speaks of. A business rule nobody has settled is asked of the owner, never written from a guess. One page holds a topic; change it there.

## Concepts

`.starcistacks/concepts/<topic>.md`: what stays true across the product (terms, data shapes, names, business rules, the folders that hold them), about sixty lines at most, listed in `concepts/README.md`. It states what holds now: no history, progress, status or file paths.

Headings, those it needs, in this order: title and summary, Terms, Data, Naming, Rules (numbered, with why), Example, Don't / Instead, Where, Related.

- A change edits **every** concept it made untrue, in the same change, rewriting the sentence rather than appending. Search for the old rule in its own words and in those of its opposite, and read the first lines of each concept: a change to what is sold, or to whom, hits them first.
- A request or the code contradicts a concept: put both statements to the owner and hold that part. A request that states the new rule is the answer: edit it and quote the old sentence in your report.
- A rule left to you: two or three ways with their numbers, what the customer gains, what it costs the owner, how it is misused and undone; recommend one. What needs the owner's pick does not reach `dev` before it. Nothing a customer holds or has free gets worse unless the owner orders exactly that.

## Other records

- `master-plan.yaml` binds the build. A change against it: stop, propose the change of the plan; it changes first. Do not write a missing one on the way.
- `tech-debt/<id>.yaml`: a known fault or slowness left on purpose until a named release; delete the file when mended. A security hole in a public repository is never written there.
- `writing/` shapes the app's own content; the voice stands once, in `brand/brand.md`.

## READMEs and side docs

How a package is used stands in its README and doc comments. Decisions and runbooks of one side are in `be/docs/` or `fe/docs/`. Open every path, command and link you cite.

## A documentation site

A site is `docs/<name>/`, declared in `hfs.json` under `docs.sites`, with its own `package.json` and lockfile. Vietnamese and English change together, page for page. A secret is named by its key, never its value. A changed package, command or concept changes its page in the same commit.

No gate builds a site, so before committing:

```sh
starci npm ci          # in the folder of the site
starci npm run build   # there too
```
