/**
 * The Docker Engine API v1.44 shapes the package sends and reads, for the endpoints it uses only
 * (https://docs.docker.com/reference/api/engine/version/v1.44.yaml). Fields the package never sets are left out of the
 * request types; response types list only the fields it reads. A spec read back for an update is kept as raw JSON
 * (`EngineJson`) so the fields the package does not know travel back unchanged.
 */

/** A JSON value as the Engine sends it. */
export type EngineJson = string | number | boolean | null | readonly EngineJson[] | EngineJsonObject

/** A JSON object as the Engine sends it. */
export interface EngineJsonObject {
    readonly [key: string]: EngineJson
}

/** `ObjectVersion`: the index an update must send back. */
export interface EngineObjectVersion {
    readonly Index: number
}

/** `ContainerSpec.Secrets[].File`. */
export interface EngineSecretFile {
    readonly Name: string
    readonly UID: string
    readonly GID: string
    readonly Mode: number
}

/** `ContainerSpec.Secrets[]`: the secret is identified by `SecretID`; `SecretName` is for display. */
export interface EngineSecretReference {
    readonly File: EngineSecretFile
    readonly SecretID: string
    readonly SecretName: string
}

/** `Mount.TmpfsOptions`. */
export interface EngineTmpfsOptions {
    readonly SizeBytes: number
    readonly Mode?: number
}

/** `Mount` of type `tmpfs`, the only mount type the package creates. */
export interface EngineTmpfsMount {
    readonly Type: "tmpfs"
    readonly Target: string
    readonly TmpfsOptions: EngineTmpfsOptions
}

/** `Privileges.Seccomp` and `Privileges.AppArmor` at their default profile. */
export interface EngineProfile {
    readonly Mode: "default"
}

/** `ContainerSpec.Privileges` as the package sets it. */
export interface EnginePrivileges {
    readonly NoNewPrivileges: true
    readonly Seccomp: EngineProfile
    readonly AppArmor: EngineProfile
}

/** `TaskSpec.ContainerSpec` as the package sets it. */
export interface EngineContainerSpec {
    readonly Image: string
    readonly Command?: readonly string[]
    readonly Args?: readonly string[]
    readonly Env: readonly string[]
    readonly Dir?: string
    readonly User: string
    readonly ReadOnly: boolean
    readonly Privileges: EnginePrivileges
    readonly CapabilityDrop: readonly string[]
    readonly CapabilityAdd: readonly string[]
    readonly Mounts: readonly EngineTmpfsMount[]
    readonly Secrets: readonly EngineSecretReference[]
    readonly Init: true
    readonly TTY: false
}

/** `Limit`: CPU in billionths of a CPU, memory in bytes, PIDs (0 = unlimited). */
export interface EngineLimits {
    readonly NanoCPUs?: number
    readonly MemoryBytes?: number
    readonly Pids: number
}

/** `ResourceObject` as a reservation. */
export interface EngineReservations {
    readonly NanoCPUs?: number
    readonly MemoryBytes?: number
}

/** `TaskSpec.Resources`. */
export interface EngineResources {
    readonly Limits: EngineLimits
    readonly Reservations: EngineReservations
}

/** `TaskSpec.RestartPolicy`; a job never restarts. */
export interface EngineRestartPolicy {
    readonly Condition: "none"
    readonly MaxAttempts: 0
}

/** `TaskSpec.Placement`. */
export interface EnginePlacement {
    readonly Constraints: readonly string[]
}

/** `NetworkAttachmentConfig`. */
export interface EngineNetworkAttachment {
    readonly Target: string
}

/** `TaskSpec.LogDriver`. */
export interface EngineLogDriver {
    readonly Name: string
    readonly Options: Readonly<Record<string, string>>
}

/** `TaskSpec` as the package sets it. */
export interface EngineTaskSpec {
    readonly ContainerSpec: EngineContainerSpec
    readonly Resources: EngineResources
    readonly RestartPolicy: EngineRestartPolicy
    readonly Placement: EnginePlacement
    readonly Networks: readonly EngineNetworkAttachment[]
    readonly LogDriver: EngineLogDriver
}

/** `ServiceSpec.Mode.ReplicatedJob` (API 1.41, Docker 20.10). */
export interface EngineReplicatedJob {
    readonly MaxConcurrent: number
    readonly TotalCompletions: number
}

/** `ServiceSpec.Mode` of a job service. */
export interface EngineJobMode {
    readonly ReplicatedJob: EngineReplicatedJob
}

/** The `POST /services/create` body of a job. */
export interface EngineJobServiceSpec {
    readonly Name: string
    readonly Labels: Readonly<Record<string, string>>
    readonly TaskTemplate: EngineTaskSpec
    readonly Mode: EngineJobMode
}

/** `ServiceCreateResponse`. */
export interface EngineServiceCreated {
    readonly ID: string
    readonly Warnings?: readonly string[] | null
}

/** `Service` as `GET /services/{id}` and `GET /services` answer it; `Spec` stays raw so an update sends it back whole. */
export interface EngineService {
    readonly ID: string
    readonly Version: EngineObjectVersion
    readonly CreatedAt: string
    readonly UpdatedAt?: string
    readonly Spec: EngineJsonObject
}

/** `ContainerStatus`. */
export interface EngineContainerStatus {
    readonly ExitCode?: number
}

/** `TaskState`. */
export type EngineTaskState =
    | "new"
    | "allocated"
    | "pending"
    | "assigned"
    | "accepted"
    | "preparing"
    | "ready"
    | "starting"
    | "running"
    | "complete"
    | "shutdown"
    | "failed"
    | "rejected"
    | "remove"
    | "orphaned"

/** `TaskStatus`. */
export interface EngineTaskStatus {
    readonly Timestamp?: string
    readonly State: EngineTaskState
    readonly Message?: string
    readonly Err?: string
    readonly ContainerStatus?: EngineContainerStatus
}

/** `Task` as `GET /tasks` answers it. */
export interface EngineTask {
    readonly ID: string
    readonly CreatedAt?: string
    readonly UpdatedAt?: string
    readonly ServiceID?: string
    readonly Status: EngineTaskStatus
    readonly DesiredState?: EngineTaskState
}

/** The `POST /secrets/create` body: `Data` is standard base64, at most 500 KiB decoded. */
export interface EngineSecretSpec {
    readonly Name: string
    readonly Labels: Readonly<Record<string, string>>
    readonly Data: string
}

/** The answer of `POST /secrets/create`: the v1.44 reference names `IdResponse` (`Id`), while the Engine's own Go type answers `ID`; both are read. */
export interface EngineSecretCreated {
    readonly Id?: string
    readonly ID?: string
}

/** `Secret` as `GET /secrets` answers it (never with `Data`). */
export interface EngineSecret {
    readonly ID: string
    readonly CreatedAt?: string
    readonly Spec: EngineSecretSummarySpec
}

/** `Secret.Spec` without data. */
export interface EngineSecretSummarySpec {
    readonly Name: string
    readonly Labels?: Readonly<Record<string, string>>
}

/** The `filters` query of a list endpoint: `map[string][]string`, JSON-encoded. */
export type EngineFilters = Readonly<Record<string, readonly string[]>>

/** `EventActor`: the object an event is about; for a service, `ID` is the service ID. */
export interface EngineEventActor {
    readonly ID: string
    /** Key and value attributes that depend on the object type. */
    readonly Attributes?: Readonly<Record<string, string>>
}

/**
 * `EventMessage` (`SystemEventsResponse`) as `GET /events` streams it. `Type` is one of `builder`, `config`,
 * `container`, `daemon`, `image`, `network`, `node`, `plugin`, `secret`, `service`, `volume`; services report the
 * actions `create`, `update` and `remove`. Tasks are not an event type.
 */
export interface EngineEvent {
    readonly Type: string
    readonly Action: string
    readonly Actor: EngineEventActor
    /** `local` for Engine events, `swarm` for cluster events. */
    readonly scope?: string
    /** Seconds since the epoch. */
    readonly time?: number
    /** Nanoseconds since the epoch (beyond the exact range of a JavaScript number). */
    readonly timeNano?: number
}

/** What `GET /events` is asked for: the `since` timestamp (Unix seconds, as a string) and the filters. */
export interface EngineEventsQuery {
    readonly since: string
    readonly filters: EngineFilters
}
