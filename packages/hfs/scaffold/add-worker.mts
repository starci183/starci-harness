import fs from "node:fs";
import path from "node:path";
import { loadSlotManifest, resolveAppDeclaration } from "../runtime/scripts/hfs/slot/slots.mjs";
import type { SlotManifest } from "../runtime/scripts/hfs/slot/manifest-shape.mjs";
import { appSource, imageFiles } from "../managed/index.mjs";
import { bundledPins, type CanonPins } from "../runtime/scripts/hfs/check/canon-pins.mjs";
import { jsonText, packageJsonText } from "./app.mjs";
import { databaseOf, entitiesListOf } from "./migrations-dir.mjs";
import { packageExportEdits, registerPackageExports } from "./package-exports.mjs";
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
import { createJsonLogger, createNestLogger, drainOutputAtExit, LoggingLogEvent, type Logger } from "@modules/platform/logging"
import { AppModule } from "./app.module"
import { readWorkerEnv } from "./worker.env"

/** The background worker of the back end: runs queue relays, schedulers and job processors without an HTTP listener. */
const bootstrap = async (): Promise<void> => {
    const options = readWorkerEnv(EnvSource.fromProcess())
    const logger = createJsonLogger(new SystemClockService(), new SystemIds())
    const app = await NestFactory.createApplicationContext(AppModule.register(options), {
        logger: createNestLogger(logger),
    })
    app.enableShutdownHooks()
    drainOutputAtExit(logger, () => app.close())
    await app.init()
}

bootstrap().catch((error: unknown) => {
    const fallback: Logger = createJsonLogger(new SystemClockService(), new SystemIds())
    fallback.error(LoggingLogEvent.StartupFailed, error, { service: "worker" })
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

/** The members of the environment and of the options of the worker: the same values, named once by what is read and once by what is composed. */
const workerMembers = (hasJobs: boolean): string => `    /** Where log lines go besides stdout and stderr: Loki when LOKI_URL is declared. */
    readonly logging: ReturnType<typeof parseLoggingConfig>
    /** The least-privilege PostgreSQL connection to the app's own database. */
    readonly database: ReturnType<typeof parseDatabaseConfig>
    /** Who this program is to its monitor, and which parts of it run: each is off without its setting. */
    readonly monitor: ReturnType<typeof parseMonitorConfig>
${hasJobs ? "    /** The declared Redis, the relay, the queues this process works, and who it is: its name, lease and build. */\n    readonly jobs: ReturnType<typeof parseJobsOptions>\n" : ''}`;

const workerEnv = (database: string, project: string, { hasJobs }: { hasJobs: boolean }): string => `import { parseMonitorConfig } from "@starci/monitor"
import type { EnvSource } from "@modules/platform/config"
import { parseDatabaseConfig } from "@modules/platform/database"
${hasJobs ? 'import { parseJobsOptions } from "@modules/platform/jobs"\n' : ''}import { parseLoggingConfig } from "@modules/platform/logging"

/** The worker environment values required before composition. */
export interface WorkerEnv {
${workerMembers(hasJobs)}}

/** Reads the worker environment; missing or invalid values fail boot, and secrets use \`_FILE\` first. */
export const readWorkerEnv = (env: EnvSource): WorkerEnv => ({
    logging: parseLoggingConfig(env, "worker"),
    database: parseDatabaseConfig(env, ${JSON.stringify(database)}),
    monitor: parseMonitorConfig(env, { app: ${JSON.stringify(project)} }),
${hasJobs ? '    jobs: parseJobsOptions(env),\n' : ''}})
`;

const workerOptions = ({ hasJobs }: { hasJobs: boolean }): string => `import type { parseMonitorConfig } from "@starci/monitor"
import type { parseDatabaseConfig } from "@modules/platform/database"
${hasJobs ? 'import type { parseJobsOptions } from "@modules/platform/jobs"\n' : ''}import type { parseLoggingConfig } from "@modules/platform/logging"

/** Everything the worker is composed from, parsed by \`worker.env.ts\` and handed to \`AppModule.register\`. */
export interface WorkerOptions {
${workerMembers(hasJobs)}}
`;

const workerComposePlatform = (
  { name: database, schema }: { readonly name: string; readonly schema: string },
  entitiesConst: string,
  { hasJobs }: { hasJobs: boolean },
): string => {
  const dbImports = hasJobs ? "DatabaseModule, entityManagerToken" : "DatabaseModule";
  const imports = [
    'import type { DynamicModule } from "@nestjs/common"',
    'import { MonitorModule } from "@starci/monitor"',
    'import { ClockModule } from "@modules/platform/clock"',
    `import { ${dbImports} } from "@modules/platform/database"`,
    `import { ${entitiesConst} } from "@modules/platform/database/entities"`,
    'import { IdsModule } from "@modules/platform/ids"',
    ...(hasJobs ? ['import { JobsModule } from "@modules/platform/jobs"'] : []),
    'import { currentCorrelationId, LOGGER, LoggingModule } from "@modules/platform/logging"',
    'import type { WorkerOptions } from "../worker.options"',
  ];
  const modules = [
    "    ClockModule.register({ isGlobal: true }),",
    "    IdsModule.register({ isGlobal: true }),",
    "    LoggingModule.register({ isGlobal: true, ...options.logging }),",
    "    MonitorModule.register({ isGlobal: true, ...options.monitor, correlationId: currentCorrelationId, logger: LOGGER }),",
    "    DatabaseModule.register({",
    "        isGlobal: true,",
    `        connections: [{ ...options.database, entities: ${entitiesConst} }],`,
    "    }),",
    ...(hasJobs ? [
      "    JobsModule.register({",
      "        isGlobal: true,",
      "        ...options.jobs,",
      `        connection: entityManagerToken(${JSON.stringify(database)}),`,
      `        schema: ${JSON.stringify(schema)},`,
      "    }),",
    ] : []),
  ];
  return `${imports.join("\n")}\n\n/** The platform area of the worker: clock, ids, logging, monitor, database and jobs. */\nexport const platformModules = (options: WorkerOptions): Array<DynamicModule> => [\n${modules.join("\n")}\n]\n`;
};

const workerComposeJobs = (): string => `import type { DynamicModule } from "@nestjs/common"

/** The job feature modules composed by this worker process. */
export const jobsModules = (): Array<DynamicModule> => []
`;

/**
 * Creates the optional worker app (`be/apps/worker`, kind `worker`) when no worker app is declared yet.
 * Existing worker trees are never repaired or overwritten: drift remains a check finding.
 */
export function ensureWorkerApp({ root, manifest = loadSlotManifest(), pins = bundledPins() }: { root: string; manifest?: SlotManifest; pins?: CanonPins | undefined }): string[] {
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
  const hasJobs = fs.existsSync(path.join(root, "be", "src", "modules", "platform", "jobs", "index.ts"));
  const monitor = pins["@starci/monitor"]?.version;
  if (!monitor) throw new ScaffoldError("HFS_SCAFFOLD_PIN_MISSING", "@starci/monitor has no canon pin in knowledge/hfs/canon-pins.yaml");
  const packageFile = path.join(root, "package.json");
  if (!fs.existsSync(packageFile)) throw new ScaffoldError("HFS_ADD_NOT_AN_APP", "add worker needs the app root package.json");
  const pkg = JSON.parse(fs.readFileSync(packageFile, "utf8"));
  // Refused before anything is written when the app has no logging barrel to take the correlation id from.
  packageExportEdits({ root, generator: "monitor" });
  const files: Array<[string, string]> = [
    ["be/apps/worker/src/main.ts", workerMain()],
    ["be/apps/worker/src/app.module.ts", workerAppModule()],
    ["be/apps/worker/src/worker.env.ts", workerEnv(db.name, declaration.project, { hasJobs })],
    ["be/apps/worker/src/worker.options.ts", workerOptions({ hasJobs })],
    ["be/apps/worker/src/compose/platform.ts", workerComposePlatform(db, entitiesConst, { hasJobs })],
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
  changed.push(...registerPackageExports({ root, generator: "monitor" }));
  if (typeof pkg.dependencies?.["@starci/monitor"] !== "string") {
    pkg.dependencies = Object.fromEntries(Object.entries<string>({ ...pkg.dependencies, "@starci/monitor": monitor }).sort(([a], [b]) => a.localeCompare(b)));
    fs.writeFileSync(packageFile, packageJsonText(pkg));
    changed.push("package.json");
  }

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
