// app-root.mts - the tree checks of `starci app check` that read the WHOLE app from its root (app-relative paths over every tracked
// file of both sides): one list of the rule modules of the app root, so scripts/hfs/check.mts runs them as one step.
//   HFS_DEP_VERSION_SKEW (`dep-version-skew`, deps.mts), the monorepo shape
//   (HFS_MONO_*, monorepo.mts), the one ops cli app and the client clis (BE_CLI_REQUIRED, BE_CLI_CLIENT, cli.mts),
//   FE_GRAPHQL_CONTRACT (`fe-graphql-contract`, fe-contract-documents.mts), HFS_CI_LINT_GATE_MISSING (`ci-lint-gate-missing`, pipeline.mts),
//   BE_TEST_TOPOLOGY (`be-test-topology`, test-topology.mts), the app front-end
//   tree (FE_WIRE_GENERATED, FE_I18N_PLACEMENT, frontend-tree.mts), HFS_STACKS_SHAPE (`stacks-shape`, stacks.mts) and the root seed data
//   (HFS_SEED_*: `seeds-shape`, seeds.mts), the nivoos packages a project declares (HFS_NIVOOS_*: `nivoos-package-missing`, nivoos.mts) its docs sites (HFS_DOCS_SITE_*: `docs-site-undeclared`, docs-sites.mts), its databases (DB_DATABASES_*, DB_ENV_KEY_*, `db-databases-missing`, databases.mts) and the COPY set of every image (HFS_IMAGE_INPUT_MISSING: `image-input-missing`, image-inputs.mts). A rule of one side runs only when the project declares that side, and a rule that joins the two (the fe wire
//   generated from the be contract, the fe GraphQL documents against it) only when it declares both (contexts/app/stack.md, project-sides.mts).
import { cliFindings } from './cli.mjs';
import { sideDeclared } from '../project-sides.mjs';
import { contractCompatFindings } from './contract-compat.mjs';
import { depFindings } from './deps.mjs';
import { dockerFindings } from './docker.mjs';
import { docsSitesFindings } from './docs-sites.mjs';
import { databasesFindings } from './databases.mjs';
import { crossDatabaseSqlFindings } from './database-cross-schema.mjs';
import { eventClassContractFindings } from './event-bus.mjs';
import { feContractFindings } from './fe-contract-documents.mjs';
import { imageInputFindings } from './image-inputs.mjs';
import { appFrontendFindings } from './frontend-tree.mjs';
import { kindFindings } from './kinds.mjs';
import { monorepoFindings } from './monorepo.mjs';
import { nivoosFindings } from './nivoos.mjs';
import { pipelineFindings } from './pipeline.mjs';
import { seedsFindings } from './seeds.mjs';
import { serviceFindings } from './services.mjs';
import { stacksFindings } from './stacks.mjs';
import { testTopologyFindings } from './test-topology.mjs';
import { testInfraPlacementFindings } from './test-infra-placement.mjs';
import { databaseFunctionFindings } from './database-functions.mjs';
import { workerStartFindings } from './worker-start.mjs';
import { cliFailureFindings } from './cli-failure.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadTypescript } from '../../lib/package-at.mjs';
import type { Parsed, Repo } from './rule-types.mjs';
import type { Resolver } from '../slots.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

/**
 * The findings of the app-root rules: `files` are the root's own tracked paths, `all` every tracked path of the app, `repo` the
 * resolved app declaration, `resolver` its slot resolver and `harness` the CLI that runs the check.
 */
export function appRootFindings({ repoRoot, files, all, repo, resolver, harness, phase }: { repoRoot: string; files: string[]; all: string[]; repo: Repo; resolver: Resolver; harness?: { version?: string | undefined } | undefined; phase: Parsed }) {
  const be = sideDeclared(repo, 'be');
  const fe = sideDeclared(repo, 'fe');
  return [
    ...depFindings({ repoRoot, files: all }),
    ...monorepoFindings({ repoRoot, files: all, repo }),
    ...nivoosFindings({ repoRoot, files: all, repo }),
    ...docsSitesFindings({ repoRoot, files: all, repo }),
    ...databasesFindings({ repoRoot, files: all, repo }),
    ...dockerFindings({ repoRoot, files: all, repo }),
    ...imageInputFindings({ repoRoot, files: all, ts: loadTypescript(repoRoot, HERE) }),
    ...(be ? cliFindings({ repoRoot, files: all, repo, resolver }) : []),
    ...contractCompatFindings({ repoRoot, files: all }),
    ...eventClassContractFindings({ repoRoot, files: all, repo }),
    ...serviceFindings({ repoRoot, files: all, repo }),
    ...(be ? kindFindings({ files: all, repo, repoRoot }) : []),
    ...(be ? crossDatabaseSqlFindings({ repoRoot, files: all, declaration: repo, ts: loadTypescript(repoRoot, HERE) }) : []),
    ...(be ? databaseFunctionFindings({ repoRoot, files: all, declaration: repo, ts: loadTypescript(repoRoot, HERE) }) : []),
    ...(be ? cliFailureFindings({ repoRoot, files: all, repo, ts: loadTypescript(repoRoot, HERE) }) : []),
    ...(be ? workerStartFindings({ repoRoot, files: all, repo, ts: loadTypescript(repoRoot, HERE) }) : []),
    // the specs of be/ are judged with their side
    ...(be ? testInfraPlacementFindings({ repoRoot, files }) : []),
    ...(be && fe ? feContractFindings({ repoRoot, files: all }) : []),
    ...pipelineFindings({ repoRoot, files, harness }),
    ...testTopologyFindings({ repoRoot, files }),
    ...(fe ? appFrontendFindings({ repoRoot, files: all, repo, phase }) : []),
    ...stacksFindings({ repoRoot, files, resolver }),
    ...seedsFindings({ repoRoot, files }),
  ];
}
