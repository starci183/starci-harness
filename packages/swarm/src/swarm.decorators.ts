import { Inject } from "@nestjs/common"

/** Token of `SwarmJobs`. */
export const SWARM_JOBS: unique symbol = Symbol.for("@starci/swarm/jobs")
/** Token of `SwarmSecrets`. */
export const SWARM_SECRETS: unique symbol = Symbol.for("@starci/swarm/secrets")
/** Token of `SwarmServices`. */
export const SWARM_SERVICES: unique symbol = Symbol.for("@starci/swarm/services")

/** Injects `SwarmJobs`. Parameter type: SwarmJobs. */
export const InjectSwarmJobs = (): PropertyDecorator & ParameterDecorator => Inject(SWARM_JOBS)

/** Injects `SwarmSecrets`. Parameter type: SwarmSecrets. */
export const InjectSwarmSecrets = (): PropertyDecorator & ParameterDecorator => Inject(SWARM_SECRETS)

/** Injects `SwarmServices`. Parameter type: SwarmServices. */
export const InjectSwarmServices = (): PropertyDecorator & ParameterDecorator => Inject(SWARM_SERVICES)
