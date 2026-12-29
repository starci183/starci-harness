import { Injectable } from "@nestjs/common"
import { resolveExecutable, run } from "@starci/execa"
import { DatabaseError, DatabaseErrorCode } from "./errors/database.error"
import { InjectMigrationCommand } from "./database.decorators"

/** The process a migration run starts: an executable and its arguments, never a shell line. */
export interface MigrationCommand {
    /** The executable the run starts, looked up on PATH. */
    readonly command: string
    /** The arguments handed to the executable, each one argument (no shell splitting). */
    readonly args: ReadonlyArray<string>
}

/** The managed wrapper that owns the db/migrations schema authority (`npm run db:push`), as npm is named on `platform`. */
export const dbPushCommand = (platform: NodeJS.Platform): MigrationCommand => ({
    command: platform === "win32" ? "npm.cmd" : "npm",
    args: ["run", "db:push"],
})

/** The managed wrapper on this host's platform: the process a migration run starts. */
export const DB_PUSH_COMMAND: MigrationCommand = dbPushCommand(process.platform)

/** The refusal of a migration run: the wrapper's exit status, or `none` when it ended without one or could not start. */
const failed = (status: number | null): DatabaseError =>
    new DatabaseError({ code: DatabaseErrorCode.MigrationFailed, params: { status: status ?? "none" } })

@Injectable()
/** The migration runner delegates the db/migrations schema authority to the managed db:push wrapper. */
export class MigrationRunnerService {
    constructor(@InjectMigrationCommand() private readonly migration: MigrationCommand) {}

    /** Runs the managed wrapper and propagates a CLI or migration failure as DATABASE_MIGRATION_FAILED. */
    async run(): Promise<void> {
        const { command, args } = this.migration
        // On Windows a missing program still starts a command shell, which exits 1; only the lookup tells the two apart.
        if (resolveExecutable(command) === undefined) throw failed(null)
        const { exitCode } = await run(command, args, { stdio: "inherit" })
        if (exitCode !== 0) throw failed(exitCode ?? null)
    }
}
