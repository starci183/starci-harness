// `cli queues resume [--job <id>]` of an app (contexts/code/be/jobs/hand-back.yaml): the operator's resume of parked jobs. The cli process has no Redis,
// so the command asks the running app through the outbox (@starci/jobs writes one row on the sweep queue) and the app's
// sweep resumes. The group also carries `cli queues prune` and `cli queues close-sent` (the step after a database restore). It is rendered once both
// halves exist: by `add job` when the cli app is there, by `add cli` when platform/jobs is.
import fs from 'node:fs';
import path from 'node:path';
import { addModuleImport } from './add-compose.mjs';
import { ScaffoldError } from './service.mjs';
import { byCodeUnit } from '../lint/order.mjs';
import { databaseOf } from './migrations-dir.mjs';
import { registerPackageExports } from './package-exports.mjs';

const GROUP = 'be/src/features/cli/queues';

const QUEUES_CLI = `import { Command, CommandRunner } from "nest-commander"
import { CloseSentCli } from "./subs/close-sent.cli"
import { PruneCli } from "./subs/prune.cli"
import { ResumeCli } from "./subs/resume.cli"

@Command({ name: "queues", description: "The queue and job commands", subCommands: [PruneCli, ResumeCli, CloseSentCli] })
/** \`cli queues\`: the queues group; its commands are the sub-commands (\`cli queues prune\`, \`cli queues resume\`, \`cli queues close-sent\`). */
export class QueuesCli extends CommandRunner {
    /** Without a sub-command the group shows its help. */
    run(): Promise<void> {
        return this.command.help()
    }
}
`;

const QUEUES_CLI_SPEC = `import { Test } from "@nestjs/testing"
import { QueuesCli } from "./queues.cli"

describe("QueuesCli", () => {
    it("shows the help of the group, and runs nothing else, when no sub-command is named", async () => {
        const moduleRef = await Test.createTestingModule({ providers: [QueuesCli] }).compile()
        const group = moduleRef.get(QueuesCli)
        const help = jest.fn()
        Object.defineProperty(group, "command", { value: { help } })

        await expect(Promise.resolve(group.run())).resolves.toBeUndefined()

        expect(help).toHaveBeenCalledTimes(1)
    })
})
`;

const QUEUES_MODULE = `import { Module } from "@nestjs/common"
import { QueuesCli } from "./queues.cli"
import { ConfigurableModuleClass } from "./queues.module-definition"
import { CloseSentCli } from "./subs/close-sent.cli"
import { PruneCli } from "./subs/prune.cli"
import { ResumeCli } from "./subs/resume.cli"

@Module({ providers: [QueuesCli, PruneCli, ResumeCli, CloseSentCli] })
/** The queues group: its command and its sub-commands; the work is the jobs capability's prune, resume requests and closure after a restore. */
export class QueuesModule extends ConfigurableModuleClass {}
`;

const QUEUES_DEFINITION = `import { defineConfigurableModule } from "@starci/nest-kit"
import type { QueuesOptions } from "./queues.options"

/** The configurable-module base of the queues module. */
export const { ConfigurableModuleClass, MODULE_OPTIONS_TOKEN, OPTIONS_TYPE } = defineConfigurableModule<QueuesOptions>()
`;

const QUEUES_OPTIONS = `import type { EmptyOptions } from "@starci/common"

/** The queues module takes no options yet. */
export type QueuesOptions = EmptyOptions
`;

const RESUME_CLI = `import { CommandRunner, Option, SubCommand } from "nest-commander"
import { InjectParkedJobResumeRequests, type ParkedJobResumeRequestsService } from "@modules/platform/jobs"

/** The options of \`cli queues resume\`. */
export interface ResumeOptions {
    /** The parked job to resume; without it every parked job is resumed. */
    readonly job?: string
}

@SubCommand({ name: "resume", description: "Resume a parked job, or every parked job" })
/** \`cli queues resume [--job <id>]\`: asks the running app to resume through the jobs capability's resume requests; no decision here. */
export class ResumeCli extends CommandRunner {
    constructor(@InjectParkedJobResumeRequests() private readonly requests: ParkedJobResumeRequestsService) {
        super()
    }

    /** \`--job <id>\`: the parked job to resume. */
    @Option({ flags: "--job <id>", description: "The parked job to resume" })
    parseJob(value: string): string {
        return value
    }

    /** Writes the resume request of the named job, or of every parked job. */
    async run(_passed: Array<string>, options?: ResumeOptions): Promise<void> {
        await this.requests.request(options?.job)
    }
}
`;

const RESUME_CLI_SPEC = `import { mock } from "@starci/jest-preset"
import { Test } from "@nestjs/testing"
import { PARKED_JOB_RESUME_REQUESTS, type ParkedJobResumeRequestsService } from "@modules/platform/jobs"
import { ResumeCli } from "./resume.cli"

const build = async () => {
    const requests = mock<ParkedJobResumeRequestsService>()
    const moduleRef = await Test.createTestingModule({
        providers: [ResumeCli, { provide: PARKED_JOB_RESUME_REQUESTS, useValue: requests }],
    }).compile()
    return { command: moduleRef.get(ResumeCli), requests }
}

describe("ResumeCli", () => {
    it("asks for the resume of the named job once", async () => {
        const { command, requests } = await build()

        await expect(command.run([], { job: "job-7" })).resolves.toBeUndefined()

        expect(requests.request).toHaveBeenCalledWith("job-7")
        expect(requests.request).toHaveBeenCalledTimes(1)
    })

    it("asks for every parked job when no job is named, and takes --job as given", async () => {
        const { command, requests } = await build()

        await command.run([])

        expect(requests.request).toHaveBeenCalledWith(undefined)
        expect(command.parseJob("job-7")).toBe("job-7")
    })
})
`;

const PRUNE_CLI = `import { CommandRunner, SubCommand } from "nest-commander"
import { InjectJobPrune, type JobPruneService } from "@modules/platform/jobs"

@SubCommand({ name: "prune", description: "Prune completed jobs and ended outbox rows past their retention window" })
/** \`cli queues prune\`: delegates once to the jobs capability's prune service. */
export class PruneCli extends CommandRunner {
    constructor(@InjectJobPrune() private readonly pruner: JobPruneService) {
        super()
    }

    /** Prunes expired done jobs and ended queue outbox rows in bounded batches. */
    async run(): Promise<void> {
        await this.pruner.prune()
    }
}
`;

const PRUNE_CLI_SPEC = `import { mock } from "@starci/jest-preset"
import { Test } from "@nestjs/testing"
import { JOB_PRUNE, type JobPruneService } from "@modules/platform/jobs"
import { PruneCli } from "./prune.cli"

const build = async () => {
    const pruner = mock<JobPruneService>()
    const moduleRef = await Test.createTestingModule({
        providers: [PruneCli, { provide: JOB_PRUNE, useValue: pruner }],
    }).compile()
    return { command: moduleRef.get(PruneCli), pruner }
}

describe("PruneCli", () => {
    it("delegates once to the prune of the jobs capability", async () => {
        const { command, pruner } = await build()

        await expect(command.run()).resolves.toBeUndefined()

        expect(pruner.prune).toHaveBeenCalledTimes(1)
    })
})
`;

const CLOSE_SENT_CLI = `import { CommandRunner, SubCommand } from "nest-commander"
import { InjectJobClosure, type JobClosureService } from "@modules/platform/jobs"

@SubCommand({ name: "close-sent", description: "After a database restore, with the app stopped: close the jobs that were handed over before the backup and tell the staff of each" })
/**
 * \`cli queues close-sent\`: delegates once to the jobs capability's closure service. What a closed job stood for never happens by itself, so the staff of the app have to hear of each: the command closes nothing
 * and fails with \`JOBS_CONFIG_CLOSED_JOBS\` until \`JobsModule.register\` in apps/cli/src/compose/platform.ts names \`closedJobs\`, the token of a provider of this app that implements \`ClosedJobItems\` of @starci/jobs.
 */
export class CloseSentCli extends CommandRunner {
    constructor(@InjectJobClosure() private readonly closure: JobClosureService) {
        super()
    }

    /** The items for staff and the closing are one commit; each job is also a \`closed-job <json>\` line, then \`closed-jobs-done <count>\`. */
    async run(): Promise<void> {
        await this.closure.closeSentInto(process.stdout)
    }
}
`;

const CLOSE_SENT_CLI_SPEC = `import { mock } from "@starci/jest-preset"
import { Test } from "@nestjs/testing"
import { JOB_CLOSURE, type JobClosureService } from "@modules/platform/jobs"
import { CloseSentCli } from "./close-sent.cli"

const build = async () => {
    const closure = mock<JobClosureService>()
    const moduleRef = await Test.createTestingModule({
        providers: [CloseSentCli, { provide: JOB_CLOSURE, useValue: closure }],
    }).compile()
    return { command: moduleRef.get(CloseSentCli), closure }
}

describe("CloseSentCli", () => {
    it("closes them once, with their lines on its output", async () => {
        const { command, closure } = await build()

        await expect(command.run()).resolves.toBeUndefined()

        expect(closure.closeSentInto).toHaveBeenCalledWith(process.stdout)
        expect(closure.closeSentInto).toHaveBeenCalledTimes(1)
    })

    it("fails when nothing was closed, also while the app has not said how its staff hear of it", async () => {
        const { command, closure } = await build()
        const away = new Error("the database is away")
        closure.closeSentInto.mockRejectedValue(away)

        await expect(command.run()).rejects.toBe(away)
    })
})
`;

const OPERATION_DECORATORS = `import {
    JOB_CLOSURE,
    JOB_PRUNE,
    PARKED_JOB_RESUME_REQUESTS,
    type JobClosureService,
    type JobPruneService,
    type ParkedJobResumeRequestsService,
} from "@starci/jobs"
import { injector, type TypedParameterDecorator } from "@modules/platform/composition"

/** Injects what closes the handed-over jobs after a restore. Parameter type: JobClosureService. */
export const InjectJobClosure = (): TypedParameterDecorator<JobClosureService> => injector<JobClosureService>(JOB_CLOSURE)

/** Injects the prune of finished jobs. Parameter type: JobPruneService. */
export const InjectJobPrune = (): TypedParameterDecorator<JobPruneService> => injector<JobPruneService>(JOB_PRUNE)

/** Injects what asks for the resume of parked jobs. Parameter type: ParkedJobResumeRequestsService. */
export const InjectParkedJobResumeRequests = (): TypedParameterDecorator<ParkedJobResumeRequestsService> =>
    injector<ParkedJobResumeRequestsService>(PARKED_JOB_RESUME_REQUESTS)
`;

const FILES: ReadonlyArray<readonly [string, string]> = [
  ['be/src/modules/platform/jobs/job-operations.decorators.ts', OPERATION_DECORATORS],
  [`${GROUP}/queues.cli.ts`, QUEUES_CLI],
  [`${GROUP}/queues.cli.spec.ts`, QUEUES_CLI_SPEC],
  [`${GROUP}/queues.module.ts`, QUEUES_MODULE],
  [`${GROUP}/queues.module-definition.ts`, QUEUES_DEFINITION],
  [`${GROUP}/queues.options.ts`, QUEUES_OPTIONS],
  [`${GROUP}/subs/prune.cli.ts`, PRUNE_CLI],
  [`${GROUP}/subs/prune.cli.spec.ts`, PRUNE_CLI_SPEC],
  [`${GROUP}/subs/resume.cli.ts`, RESUME_CLI],
  [`${GROUP}/subs/resume.cli.spec.ts`, RESUME_CLI_SPEC],
  [`${GROUP}/subs/close-sent.cli.ts`, CLOSE_SENT_CLI],
  [`${GROUP}/subs/close-sent.cli.spec.ts`, CLOSE_SENT_CLI_SPEC],
];

/** What the owner still does once the group is there: only the app knows who its staff are and where they look. */
export const CLOSED_JOBS_ITEMS = 'name `closedJobs` at JobsModule.register in be/apps/cli/src/compose/platform.ts: the token of a provider that implements ClosedJobItems of @starci/jobs and writes something your staff see for each job a restore closed; until then `cli queues close-sent` closes nothing and fails (contexts/code/be/jobs/hand-back.yaml)';

/** That step, when a noun has just written the group. */
export const queuesCliNotes = (created: readonly string[]): string[] => created.includes(`${GROUP}/subs/close-sent.cli.ts`) ? [CLOSED_JOBS_ITEMS] : [];

/** The registration the cli app's platform group gains: the jobs capability as a client, which writes the outbox and touches no Redis. */
const platformImports = ({ name: database, schema }: { readonly name: string; readonly schema: string }): ReadonlyArray<readonly [string, string]> => [
  ['import { JobsModule } from "@modules/platform/jobs"', `JobsModule.register({ isGlobal: true, mode: "client", connection: entityManagerToken("${database}"), schema: "${schema}" })`],
];

const readText = (file: string): string => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');

/** Adds the jobs client to the cli app's platform group, once. */
function composeCliPlatform(root: string): string {
  const relative = 'be/apps/cli/src/compose/platform.ts';
  const file = path.join(root, ...relative.split('/'));
  if (!fs.existsSync(file)) throw new ScaffoldError('HFS_ADD_WIRE_MISSING', `the queues cli group registers its capabilities in ${relative}, which does not exist`);
  let text = readText(file);
  const PLATFORM_IMPORTS = platformImports(databaseOf(root));
  const closing = text.lastIndexOf('\n]');
  if (closing < 0) throw new ScaffoldError('HFS_ADD_WIRE_INVALID', `${relative} has no platformModules array`);
  const entries = PLATFORM_IMPORTS.filter(([, entry]) => !text.includes(entry)).map(([, entry]) => `    ${entry},`);
  if (entries.length) text = `${text.slice(0, closing)}\n${entries.join('\n')}${text.slice(closing)}`;
  const database = /^import \{([^}]*)\} from "@modules\/platform\/database"$/m.exec(text);
  if (!database) throw new ScaffoldError('HFS_ADD_WIRE_INVALID', `${relative} does not import @modules/platform/database`);
  const names = database[1]!.split(',').map(name => name.trim()).filter(Boolean);
  if (!names.includes('entityManagerToken')) {
    text = text.replace(database[0], `import { ${[...names, 'entityManagerToken'].sort(byCodeUnit).join(', ')} } from "@modules/platform/database"`);
  }
  const lines = text.split('\n');
  for (const [importLine] of PLATFORM_IMPORTS) {
    if (lines.includes(importLine)) continue;
    const lastImport = lines.reduce((last, line, index) => line.startsWith('import ') ? index : last, -1);
    lines.splice(lastImport + 1, 0, importLine);
  }
  fs.writeFileSync(file, lines.join('\n'));
  return relative;
}

/** Registers the queues group in the cli feature root, once. */
function registerGroup(root: string): string {
  const relative = 'be/src/features/cli/cli.module.ts';
  const file = path.join(root, ...relative.split('/'));
  if (!fs.existsSync(file)) throw new ScaffoldError('HFS_ADD_WIRE_MISSING', `the queues cli group registers in ${relative}, which does not exist`);
  const lines = readText(file).split('\n');
  addModuleImport(lines, { importLine: 'import { QueuesModule } from "./queues/queues.module"', entry: 'QueuesModule.register({})', relative, noun: 'cli' });
  fs.writeFileSync(file, lines.join('\n'));
  return relative;
}

/**
 * Renders `cli queues resume` once an app has both its cli app and its jobs platform; answers the files it wrote or changed, and
 * nothing when either half is missing or the group exists (an existing group is the app's, never overwritten).
 */
export function ensureQueuesCli(root: string): string[] {
  const cliApp = path.join(root, 'be', 'apps', 'cli', 'src', 'main.ts');
  const jobs = path.join(root, 'be', 'src', 'modules', 'platform', 'jobs', 'index.ts');
  if (!fs.existsSync(cliApp) || !fs.existsSync(jobs) || fs.existsSync(path.join(root, ...GROUP.split('/')))) return [];
  for (const [relative, body] of FILES) {
    const target = path.join(root, ...relative.split('/'));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, body);
  }
  return [...FILES.map(([relative]) => relative), ...registerPackageExports({ root, generator: 'queues-cli' }), registerGroup(root), composeCliPlatform(root)];
}
