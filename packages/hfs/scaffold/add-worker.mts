import fs from "node:fs";
import path from "node:path";
import { loadSlotManifest, resolveAppDeclaration } from "../runtime/scripts/hfs/slots.mjs";
import type { SlotManifest } from "../runtime/scripts/hfs/manifest-shape.mjs";
import { appSource, imageFiles } from "../managed/index.mjs";
import { jsonText } from "./app.mjs";
import { databaseOf, entitiesListOf } from "./migrations-dir.mjs";
import { ScaffoldError } from "./service.mjs";

/** An app entry of the be side of hfs.json. */
interface BeAppEntry {
  readonly name: string;
  readonly kind: string;
}

/** The entry `starci app add worker` writes. */
export const workerMain = (): string => `import "reflect-metadata"
import { NestFactory } from "@nestjs/core"
import { SystemClockService } from "@modules/platform/clock"
import { EnvSource } from "@modules/platform/config"
import { SystemIds } from "@modules/platform/ids"
import { createJsonLogger, createNestLogger, drainOutputAtExit, LoggingLogEvent } from "@modules/platform/logging"
import { AppModule } from "./app.module"
import { readWorkerEnv } from "./worker.env"
import { createWorkerOptions } from "./worker.options"

/** The background worker of the back end: runs queue relays, schedulers and job processors without an HTTP listener. */
const bootstrap = async (): Promise<void> => {
    const options = createWorkerOptions(readWorkerEnv(EnvSource.fromProcess()))
    const logger = createJsonLogger(new SystemClockService(), new SystemIds())
    const app = await NestFactory.createApplicationContext(AppModule.register(options), {
        logger: createNestLogger(logger),
    })
    app.enableShutdownHooks()
    drainOutputAtExit(logger, () => app.close())
    await app.init()
}

bootstrap().catch((error: unknown) => {
    createJsonLogger(new SystemClockService(), new SystemIds()).error(
        LoggingLogEvent.StartupFailed,
        error,
        { service: "worker" },
    )
    process.exit(1)
})
`;

const workerAppModule = (): string => `import { Module, type DynamicModule } from "@nestjs/common"
import { platformModules } from "./compose/platform"
import { jobsModules } from "./compose/jobs"
import type { WorkerOptions } from "./worker.options"

@Module({})
/** The composition root of the worker: platform capabilities and job processors with no HTTP listener. */
export class AppModule {
    /** Builds the worker from its parsed options. */
    static register(options: WorkerOptions): DynamicModule {
        return {
            module: AppModule,
            imports: [...platformModules(options), ...jobsModules()],
        }
    }
}
`;

const workerEnv = (database: string, { hasQueue, hasJobs }: { hasQueue: boolean; hasJobs: boolean }): string => {
  const imports = [
    'import type { EnvSource } from "@modules/platform/config"',
    'import { parseDatabaseConfig } from "@modules/platform/database"',
    ...(hasJobs ? ['import { parseJobsConfig } from "@modules/platform/jobs"'] : []),
    'import { parseLoggingConfig } from "@modules/platform/logging"',
    ...(hasQueue ? ['import { parseQueueConfig } from "@modules/platform/queue"'] : []),
  ];
  const fields = [
    "    /** Where log lines go besides stdout and stderr: Loki when LOKI_URL is declared. */",
    "    readonly logging: ReturnType<typeof parseLoggingConfig>",
    "    /** The least-privilege PostgreSQL connection to the app's own database. */",
    "    readonly database: ReturnType<typeof parseDatabaseConfig>",
    ...(hasQueue ? [
      "    /** The BullMQ queue transport and relay settings on the declared Redis. */",
      "    readonly queue: ReturnType<typeof parseQueueConfig>",
    ] : []),
    ...(hasJobs ? [
      "    /** The fenced jobs worker identity, lease length and build version. */",
      "    readonly jobs: ReturnType<typeof parseJobsConfig>",
    ] : []),
  ];
  const values = [
    '    logging: parseLoggingConfig(env, "worker"),',
    `    database: parseDatabaseConfig(env, ${JSON.stringify(database)}),`,
    ...(hasQueue ? ["    queue: parseQueueConfig(env),"] : []),
    ...(hasJobs ? ["    jobs: parseJobsConfig(env),"] : []),
  ];
  return `${imports.join("\n")}\n\n/** The worker environment values required before composition. */\nexport interface WorkerEnv {\n${fields.join("\n")}\n}\n\n/** Reads the worker environment; missing or invalid values fail boot, and secrets use \`_FILE\` first. */\nexport const readWorkerEnv = (env: EnvSource): WorkerEnv => ({\n${values.join("\n")}\n})\n`;
};

const workerOptions = (): string => `import type { WorkerEnv } from "./worker.env"

/** Everything the worker needs to compose its platform and job modules. */
export type WorkerOptions = WorkerEnv

/** Builds the worker composition options from its validated environment. */
export const createWorkerOptions = (env: WorkerEnv): WorkerOptions => env
`;

const workerComposePlatform = (
  { name: database, schema }: { readonly name: string; readonly schema: string },
  entitiesConst: string,
  { hasQueue, hasJobs }: { hasQueue: boolean; hasJobs: boolean },
): string => {
  const dbImports = hasQueue || hasJobs ? "DatabaseModule, entityManagerToken" : "DatabaseModule";
  const imports = [
    'import type { DynamicModule } from "@nestjs/common"',
    'import { ClockModule } from "@modules/platform/clock"',
    `import { ${dbImports} } from "@modules/platform/database"`,
    `import { ${entitiesConst} } from "@modules/platform/database/entities"`,
    'import { IdsModule } from "@modules/platform/ids"',
    ...(hasJobs ? ['import { JobsModule, PARKED_JOBS_SWEEP_QUEUE } from "@modules/platform/jobs"'] : []),
    'import { LoggingModule } from "@modules/platform/logging"',
    ...(hasQueue ? ['import { QueueModule } from "@modules/platform/queue"'] : []),
    ...(hasJobs ? ['import { RetryModule } from "@modules/platform/retry"'] : []),
    'import type { WorkerOptions } from "../worker.options"',
  ];
  const schedulers = hasJobs
    ? '[{ queue: PARKED_JOBS_SWEEP_QUEUE, id: "parked-jobs:sweep", cron: "*/15 * * * *", tz: "UTC" }]'
    : "[]";
  const modules = [
    "    ClockModule.register({ isGlobal: true }),",
    "    IdsModule.register({ isGlobal: true }),",
    "    LoggingModule.register({ isGlobal: true, ...options.logging }),",
    ...(hasJobs ? ["    RetryModule.register({ isGlobal: true }),"] : []),
    "    DatabaseModule.register({",
    "        isGlobal: true,",
    `        connections: [{ ...options.database, entities: ${entitiesConst} }],`,
    "    }),",
    ...(hasQueue ? [
      "    QueueModule.register({",
      "        isGlobal: true,",
      "        ...options.queue,",
      `        connections: [entityManagerToken(${JSON.stringify(database)})],`,
      `        schema: ${JSON.stringify(schema)},`,
      `        schedulers: ${schedulers},`,
      "    }),",
    ] : []),
    ...(hasJobs ? [
      "    JobsModule.register({",
      "        isGlobal: true,",
      "        ...options.jobs,",
      `        connection: entityManagerToken(${JSON.stringify(database)}),`,
      `        schema: ${JSON.stringify(schema)},`,
      "    }),",
    ] : []),
  ];
  return `${imports.join("\n")}\n\n/** The platform area of the worker: clock, ids, logging, database, queue relay and fenced jobs. */\nexport const platformModules = (options: WorkerOptions): Array<DynamicModule> => [\n${modules.join("\n")}\n]\n`;
};

const workerComposeJobs = (): string => `import type { DynamicModule } from "@nestjs/common"

/** The job feature modules composed by this worker process. */
export const jobsModules = (): Array<DynamicModule> => []
`;

/**
 * Creates the optional worker app (`be/apps/worker`, kind `worker`) when no worker app is declared yet.
 * Existing worker trees are never repaired or overwritten: drift remains a check finding.
 */
export function ensureWorkerApp({ root, manifest = loadSlotManifest() }: { root: string; manifest?: SlotManifest }): string[] {
  const declarationFile = path.join(root, "hfs.json");
  if (!fs.existsSync(declarationFile)) {
    throw new ScaffoldError("HFS_ADD_NOT_AN_APP", "add worker runs at the app root (the folder of hfs.json)");
  }
  const declaration = JSON.parse(fs.readFileSync(declarationFile, "utf8"));
  const apps: BeAppEntry[] = declaration.sides?.be?.apps ?? [];
  const workerApps = apps.filter((app) => app.kind === "worker");
  if (workerApps.length > 0) {
    const missing = workerApps.find((app) => !fs.existsSync(path.join(root, "be", "apps", app.name)));
    if (missing) {
      throw new ScaffoldError(
        "HFS_ADD_WORKER_DRIFT",
        `hfs.json declares the worker app ${missing.name} but be/apps/${missing.name} is missing; restore the declared tree before adding a queue`,
      );
    }
    return [];
  }
  const workerRoot = path.join(root, "be", "apps", "worker");
  if (fs.existsSync(workerRoot)) {
    throw new ScaffoldError(
      "HFS_ADD_EXISTS",
      "a worker tree exists but hfs.json does not declare it; starci app add never adopts an unowned tree",
    );
  }
  const db = databaseOf(root);
  const entitiesConst = entitiesListOf(db);
  const hasQueue = fs.existsSync(path.join(root, "be", "src", "modules", "platform", "queue", "index.ts"));
  const hasJobs = fs.existsSync(path.join(root, "be", "src", "modules", "platform", "jobs", "index.ts"));
  const files: Array<[string, string]> = [
    ["be/apps/worker/src/main.ts", workerMain()],
    ["be/apps/worker/src/app.module.ts", workerAppModule()],
    ["be/apps/worker/src/worker.env.ts", workerEnv(db.name, { hasQueue, hasJobs })],
    ["be/apps/worker/src/worker.options.ts", workerOptions()],
    ["be/apps/worker/src/compose/platform.ts", workerComposePlatform(db, entitiesConst, { hasQueue, hasJobs })],
    ["be/apps/worker/src/compose/jobs.ts", workerComposeJobs()],
  ];

  declaration.sides.be.apps.push({ name: "worker", kind: "worker" });
  const dbEntry = declaration.databases?.[db.name];
  if (Array.isArray(dbEntry?.apps) && !dbEntry.apps.includes("worker")) {
    dbEntry.apps.push("worker");
  }
  const resolved = resolveAppDeclaration(manifest, declaration);
  const image = imageFiles(resolved, appSource(root)).find(
    (file: { path: string }) => file.path === "be/apps/worker/Dockerfile",
  );
  if (!image) {
    throw new ScaffoldError("HFS_ADD_TEMPLATE_MISSING", "the worker Dockerfile template did not render");
  }
  files.push([image.path, image.content]);

  for (const [relative, body] of files) {
    const target = path.join(root, ...relative.split("/"));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, body);
  }

  const changed: string[] = [...files.map(([relative]) => relative), "hfs.json"];
  fs.writeFileSync(declarationFile, jsonText(declaration));

  const nestFile = path.join(root, "be", "nest-cli.json");
  if (fs.existsSync(nestFile)) {
    const nest = JSON.parse(fs.readFileSync(nestFile, "utf8"));
    nest.projects = {
      ...nest.projects,
      worker: {
        type: "application",
        root: "apps/worker",
        entryFile: "main",
        sourceRoot: "apps/worker/src",
      },
    };
    fs.writeFileSync(nestFile, jsonText(nest));
    changed.push("be/nest-cli.json");
  }

  return changed;
}
