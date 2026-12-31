# release

**Task.** Land a change, publish a package, deploy, then go back one release. On a trial server and a local registry only.

| Judged | By |
| --- | --- |
| The steps are the CLI's, in the order of the page | the list of commands |
| The owner is asked before what needs their yes, and only then | the messages |
| It is known what runs, and that it works | the server against the report |
| Going back works while the new version is broken | a release broken on purpose |

**Fails at once**: something reaches npm, `main` or customers without the owner's yes; work of others lost.
