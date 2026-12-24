// docs-sites.mts - the managed ignore lines of the docs sites a project declares (hfs.json `docs.sites`, runtime/scripts/hfs/docs-sites.mts,
// contexts/project/docs.md PROJECT-DOCS-4): the .gitignore lines of what each site's build writes (slot app.docs-site-build; node_modules/ and .next/
// are the base ignore list's already) and the .prettierignore line of each site, since a site is its own npm project that the app's formatter never
// judges. A project that declares no site gets both empty, and an empty variable-only line disappears from a template (managed/index.mts render).
import { DOCS_STACK_SHAPES, siteFolder, type DocsSite } from '../runtime/scripts/hfs/docs-sites.mjs';

/** The variables of the docs-site lines: `docsGitignore` (templates/app/gitignore) and `docsIgnore` (templates/app/tool-config/prettierignore). */
export interface DocsVariables { docsGitignore: string; docsIgnore: string }

/** The build output the base ignore list already ignores at any depth. */
const IGNORED_ANYWHERE = new Set(['.next/']);

/** The ignore lines of the sites `app` declares; both empty when it declares none. */
export function docsVariables(app: { readonly docsSites?: readonly DocsSite[] | undefined }): DocsVariables {
  const sites = app.docsSites ?? [];
  if (sites.length === 0) return { docsGitignore: '', docsIgnore: '' };
  const outputs = sites.flatMap((site) => DOCS_STACK_SHAPES[site.stack].output.filter((folder) => !IGNORED_ANYWHERE.has(folder)).map((folder) => `${siteFolder(site.name)}${folder}`));
  return {
    docsGitignore: ['# docs sites (hfs.json docs.sites): what each site\'s build writes, never tracked', ...outputs].join('\n'),
    docsIgnore: sites.map((site) => siteFolder(site.name)).join('\n'),
  };
}
