# StarCi contexts

What to read for a job stands in [index/main.md](index/main.md). This page says how the folder is built, for whoever writes in it.

| folder | answers |
|---|---|
| `index/` | where do I find it? A table of contents, no rule |
| `constraints/` | what must I have settled before I make it? One file a job |
| `update/` | what do I do when I change the harness, the Grammar or an app's version? One file a moment |
| every other folder | what is the answer? One file a question |

One yaml file answers one question; everybody else names it by its id. The pages (`.md`) are written from the files, so a change goes into the file:
[write-a-truth](update/harness/write-a-truth.yaml) has the steps, [CONTRIBUTING.md](../CONTRIBUTING.md#house-rules-for-editing-contexts) the house rules.

Data a program reads carries the exact identifier `schema: starci/<name>`; a suffix fails validation.
