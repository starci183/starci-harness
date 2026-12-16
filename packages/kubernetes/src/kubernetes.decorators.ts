import { Inject } from "@nestjs/common"

/** Token of the `KubernetesJobs` service. */
export const KUBERNETES_JOBS: unique symbol = Symbol.for("@starci/kubernetes/jobs")
/** Token of the `KubernetesSecrets` service. */
export const KUBERNETES_SECRETS: unique symbol = Symbol.for("@starci/kubernetes/secrets")
/** Token of the `KubernetesWorkloads` service. */
export const KUBERNETES_WORKLOADS: unique symbol = Symbol.for("@starci/kubernetes/workloads")
/** Token of the namespace every call works in (a string). */
export const KUBERNETES_NAMESPACE: unique symbol = Symbol.for("@starci/kubernetes/namespace")
/** Token of the loaded client configuration (`KubeConfig`, or null when off); internal to the module. */
export const KUBERNETES_CONFIG: unique symbol = Symbol.for("@starci/kubernetes/config")
/** Token of the API clients (`KubernetesApis`): the provider boundary a spec overrides; not exported to consumers. */
export const KUBERNETES_APIS: unique symbol = Symbol.for("@starci/kubernetes/apis")
/** Token of the resolved settings (`KubernetesSettings`); internal to the module. */
export const KUBERNETES_SETTINGS: unique symbol = Symbol.for("@starci/kubernetes/settings")

/** Injects the Jobs service. Parameter type: KubernetesJobs. */
export const InjectKubernetesJobs = (): PropertyDecorator & ParameterDecorator => Inject(KUBERNETES_JOBS)

/** Injects the Secrets service. Parameter type: KubernetesSecrets. */
export const InjectKubernetesSecrets = (): PropertyDecorator & ParameterDecorator => Inject(KUBERNETES_SECRETS)

/** Injects the Workloads service. Parameter type: KubernetesWorkloads. */
export const InjectKubernetesWorkloads = (): PropertyDecorator & ParameterDecorator => Inject(KUBERNETES_WORKLOADS)

/** Injects the namespace the module works in. Parameter type: string. */
export const InjectKubernetesNamespace = (): PropertyDecorator & ParameterDecorator => Inject(KUBERNETES_NAMESPACE)
