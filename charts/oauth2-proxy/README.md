<!--- app-name: OAuth2 Proxy -->

# StarCi Helm chart for OAuth2 Proxy

OAuth2 Proxy 7 from the upstream [`quay.io/oauth2-proxy/oauth2-proxy`](https://quay.io/repository/oauth2-proxy/oauth2-proxy) image: a reverse proxy and `auth_request` endpoint that signs users in with an OAuth 2.0 / OpenID Connect provider.
The chart follows the layout and the values of the [Bitnami OAuth2 Proxy chart](https://github.com/bitnami/charts/tree/main/bitnami/oauth2-proxy) and is built on the [Bitnami `common` library chart](https://github.com/bitnami/charts/tree/main/bitnami/common).

## TL;DR

```console
kubectl create secret generic oauth2-proxy-auth \
  --from-literal=client-id='<client id>' --from-literal=client-secret='<client secret>' \
  --from-literal=cookie-secret="$(openssl rand -base64 32 | head -c 32)"
helm install my-release oci://ghcr.io/starci183/charts/oauth2-proxy \
  --set auth.existingSecret=oauth2-proxy-auth \
  --set configuration.oidcIssuerUrl=https://sso.example.com/realms/main \
  --set configuration.redirectUrl=https://app.example.com/oauth2/callback
```

## Introduction

This chart bootstraps one [OAuth2 Proxy](https://oauth2-proxy.github.io/oauth2-proxy/) on [Kubernetes](https://kubernetes.io) using [Helm](https://helm.sh).
The image is the upstream `quay.io/oauth2-proxy/oauth2-proxy:v7.15.6` (distroless, uid 65532), used as is and pinned by its index digest.

Differences from the Bitnami chart:

- **Upstream image contract.** The container runs `/bin/oauth2-proxy --http-address=0.0.0.0:4180 --config=/etc/oauth2-proxy/oauth2_proxy.cfg` with a read-only root filesystem. There is no `/bitnami` path.
- **Rendered configuration.** `oauth2_proxy.cfg` is rendered into a ConfigMap from structured values (`configuration.provider`, `oidcIssuerUrl`, `redirectUrl`, `emailDomains`, `upstreams`, `whiteList`, cookie settings, ...), and `configuration.content` is appended. Bitnami passes the same settings partly as flags and partly as a free-form `configuration.content`. `configuration.existingConfigmap` replaces the whole file.
- **Credentials: existingSecret only.** `configuration.clientID`, `configuration.clientSecret` and `configuration.cookieSecret` are dropped: the client ID, client secret and cookie secret come only from `auth.existingSecret` (keys `client-id`, `client-secret`, `cookie-secret`). Rendering fails without it.
- **No bundled Redis.** Sessions are cookies by default (`sessionStorage.type: cookie`). `sessionStorage.type: redis` points at an external Redis (`sessionStorage.redis.connectionUrl`, password from `sessionStorage.redis.existingSecret`); the Bitnami `redis` subchart and its Sentinel options are not part of this chart.
- **Single instance.** `replicaCount` is 0 or 1.
- **Metrics.** `metrics.enabled` adds `--metrics-address=0.0.0.0:44180`, a metrics Service and an optional ServiceMonitor (not in the Bitnami chart).
- **Probes.** Liveness calls `/ping`; readiness calls `/ready` (which also checks the Redis session store).
- **Dropped:** the Google service-account, htpasswd and authenticated-emails Secrets (each would be a chart-made Secret; mount your own with `extraVolumes` and `extraArgs`), and the self-signed or chart-made ingress TLS Secrets.

## Prerequisites

- Kubernetes 1.23+
- Helm 3.8.0+ (OCI) or Helm 4
- An OAuth 2.0 / OIDC client registered at the provider, with the redirect URL `https://<host>/oauth2/callback`

oauth2-proxy fetches the issuer discovery document (`<issuer>/.well-known/openid-configuration`) when it starts and exits if it cannot: the pod becomes Ready only when the issuer answers. Use `extraArgs: [--skip-oidc-discovery, ...]` with explicit endpoints when the issuer is not reachable at start.

## Credentials: existingSecret only

This chart never generates a password, a key or a token. `auth.existingSecret` must hold:

- `client-id` (`auth.clientIDKey`): the OAuth client ID (`OAUTH2_PROXY_CLIENT_ID`)
- `client-secret` (`auth.clientSecretKey`): the OAuth client secret (`OAUTH2_PROXY_CLIENT_SECRET`)
- `cookie-secret` (`auth.cookieSecretKey`): 16, 24 or 32 bytes (`OAUTH2_PROXY_COOKIE_SECRET`)

## Parameters

### Global parameters

| Name                                                  | Description                                                                                                                                                                                                                                                                                                                                                         | Value   |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| `global.imageRegistry`                                | Global Docker image registry                                                                                                                                                                                                                                                                                                                                        | `""`    |
| `global.imagePullSecrets`                             | Global Docker registry secret names as an array                                                                                                                                                                                                                                                                                                                     | `[]`    |
| `global.defaultStorageClass`                          | Global default StorageClass for Persistent Volume(s)                                                                                                                                                                                                                                                                                                                | `""`    |
| `global.security.allowInsecureImages`                 | Allows skipping image verification                                                                                                                                                                                                                                                                                                                                  | `false` |
| `global.compatibility.openshift.adaptSecurityContext` | Adapt the securityContext sections of the deployment to make them compatible with Openshift restricted-v2 SCC: remove runAsUser, runAsGroup and fsGroup and let the platform use their allowed default IDs. Possible values: auto (apply if the detected running cluster is Openshift), force (perform the adaptation always), disabled (do not perform adaptation) | `auto`  |

### Common parameters

| Name                     | Description                                                                             | Value           |
| ------------------------ | --------------------------------------------------------------------------------------- | --------------- |
| `kubeVersion`            | Force target Kubernetes version (using Helm capabilities if not set)                    | `""`            |
| `apiVersions`            | Override Kubernetes API versions reported by .Capabilities                              | `[]`            |
| `nameOverride`           | String to partially override common.names.fullname                                      | `""`            |
| `fullnameOverride`       | String to fully override common.names.fullname                                          | `""`            |
| `namespaceOverride`      | String to fully override common.names.namespace                                         | `""`            |
| `commonLabels`           | Labels to add to all deployed objects                                                   | `{}`            |
| `commonAnnotations`      | Annotations to add to all deployed objects                                              | `{}`            |
| `clusterDomain`          | Default Kubernetes cluster domain                                                       | `cluster.local` |
| `extraDeploy`            | Array of extra objects to deploy with the release                                       | `[]`            |
| `diagnosticMode.enabled` | Enable diagnostic mode (all probes will be disabled and the command will be overridden) | `false`         |
| `diagnosticMode.command` | Command to override all containers in the deployment                                    | `["sleep"]`     |
| `diagnosticMode.args`    | Args to override all containers in the deployment                                       | `["infinity"]`  |

### OAuth2 Proxy Image parameters

| Name                | Description                                                                                                  | Value                                                                     |
| ------------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------- |
| `image.registry`    | OAuth2 Proxy image registry                                                                                  | `quay.io`                                                                 |
| `image.repository`  | OAuth2 Proxy image repository                                                                                | `oauth2-proxy/oauth2-proxy`                                               |
| `image.tag`         | OAuth2 Proxy image tag (immutable tags are recommended)                                                      | `v7.15.6`                                                                 |
| `image.digest`      | OAuth2 Proxy image digest in the way sha256:aa.... Please note this parameter, if set, will override the tag | `sha256:c3415e8660af553f5e18f5d90db050614c02493c0ac6260ac59442f6d9b12048` |
| `image.pullPolicy`  | OAuth2 Proxy image pull policy                                                                               | `IfNotPresent`                                                            |
| `image.pullSecrets` | OAuth2 Proxy image pull secrets                                                                              | `[]`                                                                      |

### OAuth2 Proxy credentials

| Name                   | Description                                                                                                         | Value           |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------- | --------------- |
| `auth.existingSecret`  | Existing Secret with the OAuth client ID, client secret and cookie secret (REQUIRED, the chart never generates one) | `""`            |
| `auth.clientIDKey`     | Key in `auth.existingSecret` with the OAuth client ID                                                               | `client-id`     |
| `auth.clientSecretKey` | Key in `auth.existingSecret` with the OAuth client secret                                                           | `client-secret` |
| `auth.cookieSecretKey` | Key in `auth.existingSecret` with the cookie secret                                                                 | `cookie-secret` |

### OAuth2 Proxy configuration parameters

| Name                                             | Description                                                                                                                      | Value              |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- | ------------------ |
| `configuration.provider`                         | OAuth provider (`provider`), e.g. `oidc`, `keycloak-oidc`, `github`, `google`                                                    | `oidc`             |
| `configuration.providerDisplayName`              | Provider name shown on the sign-in page (`provider_display_name`)                                                                | `""`               |
| `configuration.oidcIssuerUrl`                    | OpenID Connect issuer URL (`oidc_issuer_url`), required by the oidc providers                                                    | `""`               |
| `configuration.redirectUrl`                      | OAuth redirect URL (`redirect_url`), e.g. https://app.example.com/oauth2/callback                                                | `""`               |
| `configuration.scope`                            | OAuth scope (`scope`), empty for the provider default                                                                            | `""`               |
| `configuration.emailDomains`                     | Authenticate emails with these domains (`email_domains`), `*` for any                                                            | `["*"]`            |
| `configuration.upstreams`                        | Upstreams to proxy to (`upstreams`), e.g. `http://my-app:8080/` or `static://202` for auth-request only                          | `["static://202"]` |
| `configuration.whiteList`                        | Allowed domains for redirection after authentication (`whitelist_domains`). Prefix a domain with a . or a *. to allow subdomains | `[]`               |
| `configuration.cookieName`                       | Cookie name (`cookie_name`)                                                                                                      | `_oauth2_proxy`    |
| `configuration.cookieDomains`                    | Cookie domains (`cookie_domains`)                                                                                                | `[]`               |
| `configuration.cookieSecure`                     | Set the secure (HTTPS only) cookie flag (`cookie_secure`)                                                                        | `true`             |
| `configuration.cookieExpire`                     | Cookie lifetime (`cookie_expire`)                                                                                                | `168h0m0s`         |
| `configuration.cookieRefresh`                    | Refresh the session after this duration (`cookie_refresh`), `0` to disable                                                       | `0`                |
| `configuration.reverseProxy`                     | Trust X-Forwarded-* headers from the ingress (`reverse_proxy`)                                                                   | `true`             |
| `configuration.skipProviderButton`               | Skip the sign-in page and go straight to the provider (`skip_provider_button`)                                                   | `false`            |
| `configuration.setXauthrequest`                  | Set X-Auth-Request-* response headers, for nginx auth_request (`set_xauthrequest`)                                               | `true`             |
| `configuration.passAccessToken`                  | Pass the OAuth access token to the upstream (`pass_access_token`)                                                                | `false`            |
| `configuration.content`                          | Extra oauth2_proxy.cfg lines appended after the rendered settings (tpl rendered)                                                 | `""`               |
| `configuration.existingConfigmap`                | ConfigMap with a complete `oauth2_proxy.cfg` (replaces the rendered one)                                                         | `""`               |
| `sessionStorage.type`                            | Session store: `cookie` (default, stateless) or `redis` (an external Redis only, never a bundled one)                            | `cookie`           |
| `sessionStorage.redis.connectionUrl`             | External Redis URL (`redis_connection_url`), e.g. `redis://redis-master:6379/0` (REQUIRED with `sessionStorage.type=redis`)      | `""`               |
| `sessionStorage.redis.existingSecret`            | Existing Secret with the Redis password (empty: Redis without a password)                                                        | `""`               |
| `sessionStorage.redis.existingSecretPasswordKey` | Key in `sessionStorage.redis.existingSecret` with the Redis password                                                             | `redis-password`   |

### OAuth2 Proxy deployment parameters

| Name                                                | Description                                                                                                                                                                                                       | Value            |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| `containerPort`                                     | OAuth2 Proxy port number                                                                                                                                                                                          | `4180`           |
| `extraContainerPorts`                               | Array of additional container ports for the OAuth2 Proxy container                                                                                                                                                | `[]`             |
| `replicaCount`                                      | Number of OAuth2 Proxy replicas to deploy (0 or 1)                                                                                                                                                                | `1`              |
| `command`                                           | Override default container command (useful when using custom images)                                                                                                                                              | `[]`             |
| `args`                                              | Override default container args (useful when using custom images)                                                                                                                                                 | `[]`             |
| `extraArgs`                                         | Extra args appended to the default command                                                                                                                                                                        | `[]`             |
| `startupProbe.enabled`                              | Enable startupProbe on OAuth2 Proxy nodes                                                                                                                                                                         | `false`          |
| `startupProbe.initialDelaySeconds`                  | Initial delay seconds for startupProbe                                                                                                                                                                            | `0`              |
| `startupProbe.periodSeconds`                        | Period seconds for startupProbe                                                                                                                                                                                   | `10`             |
| `startupProbe.timeoutSeconds`                       | Timeout seconds for startupProbe                                                                                                                                                                                  | `1`              |
| `startupProbe.failureThreshold`                     | Failure threshold for startupProbe                                                                                                                                                                                | `5`              |
| `startupProbe.successThreshold`                     | Success threshold for startupProbe                                                                                                                                                                                | `1`              |
| `livenessProbe.enabled`                             | Enable livenessProbe on OAuth2 Proxy nodes (GET /ping)                                                                                                                                                            | `true`           |
| `livenessProbe.initialDelaySeconds`                 | Initial delay seconds for livenessProbe                                                                                                                                                                           | `0`              |
| `livenessProbe.periodSeconds`                       | Period seconds for livenessProbe                                                                                                                                                                                  | `10`             |
| `livenessProbe.timeoutSeconds`                      | Timeout seconds for livenessProbe                                                                                                                                                                                 | `1`              |
| `livenessProbe.failureThreshold`                    | Failure threshold for livenessProbe                                                                                                                                                                               | `5`              |
| `livenessProbe.successThreshold`                    | Success threshold for livenessProbe                                                                                                                                                                               | `1`              |
| `readinessProbe.enabled`                            | Enable readinessProbe on OAuth2 Proxy nodes (GET /ready, which also checks the Redis session store)                                                                                                               | `true`           |
| `readinessProbe.initialDelaySeconds`                | Initial delay seconds for readinessProbe                                                                                                                                                                          | `0`              |
| `readinessProbe.periodSeconds`                      | Period seconds for readinessProbe                                                                                                                                                                                 | `10`             |
| `readinessProbe.timeoutSeconds`                     | Timeout seconds for readinessProbe                                                                                                                                                                                | `1`              |
| `readinessProbe.failureThreshold`                   | Failure threshold for readinessProbe                                                                                                                                                                              | `5`              |
| `readinessProbe.successThreshold`                   | Success threshold for readinessProbe                                                                                                                                                                              | `1`              |
| `customStartupProbe`                                | Custom startupProbe that overrides the default one                                                                                                                                                                | `{}`             |
| `customLivenessProbe`                               | Custom livenessProbe that overrides the default one                                                                                                                                                               | `{}`             |
| `customReadinessProbe`                              | Custom readinessProbe that overrides the default one                                                                                                                                                              | `{}`             |
| `resourcesPreset`                                   | Set container resources according to one common preset (allowed values: none, nano, micro, small, medium, large, xlarge, 2xlarge). This is ignored if resources is set (resources is recommended for production). | `nano`           |
| `resources`                                         | Set container requests and limits for different resources like CPU or memory (essential for production workloads)                                                                                                 | `{}`             |
| `pdb.create`                                        | Enable a Pod Disruption Budget creation                                                                                                                                                                           | `true`           |
| `pdb.minAvailable`                                  | Minimum number/percentage of pods that should remain scheduled                                                                                                                                                    | `""`             |
| `pdb.maxUnavailable`                                | Maximum number/percentage of pods that may be made unavailable. Defaults to `1` if both `pdb.minAvailable` and `pdb.maxUnavailable` are empty.                                                                    | `""`             |
| `podSecurityContext.enabled`                        | Enabled OAuth2 Proxy pods' Security Context                                                                                                                                                                       | `true`           |
| `podSecurityContext.fsGroupChangePolicy`            | Set filesystem group change policy                                                                                                                                                                                | `Always`         |
| `podSecurityContext.sysctls`                        | Set kernel settings using the sysctl interface                                                                                                                                                                    | `[]`             |
| `podSecurityContext.supplementalGroups`             | Set filesystem extra groups                                                                                                                                                                                       | `[]`             |
| `podSecurityContext.fsGroup`                        | Set OAuth2 Proxy pod's Security Context fsGroup                                                                                                                                                                   | `65532`          |
| `containerSecurityContext.enabled`                  | Enabled containers' Security Context                                                                                                                                                                              | `true`           |
| `containerSecurityContext.seLinuxOptions`           | Set SELinux options in container                                                                                                                                                                                  | `{}`             |
| `containerSecurityContext.runAsUser`                | Set containers' Security Context runAsUser                                                                                                                                                                        | `65532`          |
| `containerSecurityContext.runAsGroup`               | Set containers' Security Context runAsGroup                                                                                                                                                                       | `65532`          |
| `containerSecurityContext.runAsNonRoot`             | Set container's Security Context runAsNonRoot                                                                                                                                                                     | `true`           |
| `containerSecurityContext.privileged`               | Set container's Security Context privileged                                                                                                                                                                       | `false`          |
| `containerSecurityContext.readOnlyRootFilesystem`   | Set container's Security Context readOnlyRootFilesystem                                                                                                                                                           | `true`           |
| `containerSecurityContext.allowPrivilegeEscalation` | Set container's Security Context allowPrivilegeEscalation                                                                                                                                                         | `false`          |
| `containerSecurityContext.capabilities.drop`        | List of capabilities to be dropped                                                                                                                                                                                | `["ALL"]`        |
| `containerSecurityContext.seccompProfile.type`      | Set container's Security Context seccomp profile                                                                                                                                                                  | `RuntimeDefault` |
| `automountServiceAccountToken`                      | Mount Service Account token in pod                                                                                                                                                                                | `false`          |
| `hostAliases`                                       | Add deployment host aliases                                                                                                                                                                                       | `[]`             |
| `podLabels`                                         | Additional pod labels                                                                                                                                                                                             | `{}`             |
| `podAnnotations`                                    | Additional pod annotations                                                                                                                                                                                        | `{}`             |
| `podAffinityPreset`                                 | Pod affinity preset. Ignored if `affinity` is set. Allowed values: `soft` or `hard`                                                                                                                               | `""`             |
| `podAntiAffinityPreset`                             | Pod anti-affinity preset. Ignored if `affinity` is set. Allowed values: `soft` or `hard`                                                                                                                          | `soft`           |
| `nodeAffinityPreset.type`                           | Node affinity preset type. Ignored if `affinity` is set. Allowed values: `soft` or `hard`                                                                                                                         | `""`             |
| `nodeAffinityPreset.key`                            | Node label key to match. Ignored if `affinity` is set.                                                                                                                                                            | `""`             |
| `nodeAffinityPreset.values`                         | Node label values to match. Ignored if `affinity` is set.                                                                                                                                                         | `[]`             |
| `affinity`                                          | Affinity for pod assignment                                                                                                                                                                                       | `{}`             |
| `nodeSelector`                                      | Node labels for pod assignment                                                                                                                                                                                    | `{}`             |
| `tolerations`                                       | Tolerations for pod assignment                                                                                                                                                                                    | `[]`             |
| `priorityClassName`                                 | Priority class name                                                                                                                                                                                               | `""`             |
| `schedulerName`                                     | Name of the k8s scheduler (other than default)                                                                                                                                                                    | `""`             |
| `topologySpreadConstraints`                         | Topology Spread Constraints for pod assignment                                                                                                                                                                    | `[]`             |
| `updateStrategy.type`                               | OAuth2 Proxy deployment strategy type                                                                                                                                                                             | `RollingUpdate`  |
| `updateStrategy.rollingUpdate`                      | OAuth2 Proxy deployment rolling update configuration parameters                                                                                                                                                   | `{}`             |
| `extraVolumes`                                      | Optionally specify extra list of additional volumes for the OAuth2 Proxy pod(s)                                                                                                                                   | `[]`             |
| `extraVolumeMounts`                                 | Optionally specify extra list of additional volumeMounts for the OAuth2 Proxy container(s)                                                                                                                        | `[]`             |
| `initContainers`                                    | Add additional init containers to the OAuth2 Proxy pod(s)                                                                                                                                                         | `[]`             |
| `sidecars`                                          | Add additional sidecar containers to the OAuth2 Proxy pod(s)                                                                                                                                                      | `[]`             |
| `lifecycleHooks`                                    | for the OAuth2 Proxy container(s) to automate configuration before or after startup                                                                                                                               | `{}`             |
| `extraEnvVars`                                      | Array with extra environment variables to add to the OAuth2 Proxy container                                                                                                                                       | `[]`             |
| `extraEnvVarsCM`                                    | Name of existing ConfigMap containing extra env vars                                                                                                                                                              | `""`             |
| `extraEnvVarsSecret`                                | Name of existing Secret containing extra env vars                                                                                                                                                                 | `""`             |
| `dnsPolicy`                                         | DNS Policy for pod                                                                                                                                                                                                | `""`             |
| `dnsConfig`                                         | DNS Configuration pod                                                                                                                                                                                             | `{}`             |

### Traffic Exposure Parameters

| Name                                    | Description                                                                                                                                                                                                  | Value                    |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------ |
| `service.type`                          | OAuth2 Proxy service type                                                                                                                                                                                    | `ClusterIP`              |
| `service.port`                          | OAuth2 Proxy service HTTP port                                                                                                                                                                               | `80`                     |
| `service.nodePorts.http`                | Node port for HTTP                                                                                                                                                                                           | `""`                     |
| `service.clusterIP`                     | OAuth2 Proxy service Cluster IP                                                                                                                                                                              | `""`                     |
| `service.loadBalancerIP`                | OAuth2 Proxy service Load Balancer IP                                                                                                                                                                        | `""`                     |
| `service.loadBalancerSourceRanges`      | OAuth2 Proxy service Load Balancer sources                                                                                                                                                                   | `[]`                     |
| `service.externalTrafficPolicy`         | OAuth2 Proxy service external traffic policy                                                                                                                                                                 | `Cluster`                |
| `service.extraPorts`                    | Extra ports to expose (normally used with the `sidecar` value)                                                                                                                                               | `[]`                     |
| `service.annotations`                   | Additional custom annotations for OAuth2 Proxy service                                                                                                                                                       | `{}`                     |
| `service.sessionAffinity`               | Session Affinity for Kubernetes service, can be "None" or "ClientIP"                                                                                                                                         | `None`                   |
| `service.sessionAffinityConfig`         | Additional settings for the sessionAffinity                                                                                                                                                                  | `{}`                     |
| `networkPolicy.enabled`                 | Specifies whether a NetworkPolicy should be created                                                                                                                                                          | `true`                   |
| `networkPolicy.allowExternal`           | Don't require server label for connections                                                                                                                                                                   | `true`                   |
| `networkPolicy.allowExternalEgress`     | Allow the pod to access any range of port and all destinations.                                                                                                                                              | `true`                   |
| `networkPolicy.extraIngress`            | Add extra ingress rules to the NetworkPolicy                                                                                                                                                                 | `[]`                     |
| `networkPolicy.extraEgress`             | Add extra egress rules to the NetworkPolicy (ignored if allowExternalEgress=true)                                                                                                                            | `[]`                     |
| `networkPolicy.ingressNSMatchLabels`    | Labels to match to allow traffic from other namespaces                                                                                                                                                       | `{}`                     |
| `networkPolicy.ingressNSPodMatchLabels` | Pod labels to match to allow traffic from other namespaces                                                                                                                                                   | `{}`                     |
| `ingress.enabled`                       | Enable ingress record generation for OAuth2 Proxy                                                                                                                                                            | `false`                  |
| `ingress.pathType`                      | Ingress path type                                                                                                                                                                                            | `ImplementationSpecific` |
| `ingress.apiVersion`                    | Force Ingress API version (automatically detected if not set)                                                                                                                                                | `""`                     |
| `ingress.ingressClassName`              | IngressClass that will be be used to implement the Ingress (Kubernetes 1.18+)                                                                                                                                | `""`                     |
| `ingress.hostname`                      | Default host for the ingress record                                                                                                                                                                          | `oauth2-proxy.local`     |
| `ingress.path`                          | Default path for the ingress record                                                                                                                                                                          | `/oauth2`                |
| `ingress.annotations`                   | Additional annotations for the Ingress resource. To enable certificate autogeneration, place here your cert-manager annotations.                                                                             | `{}`                     |
| `ingress.labels`                        | Additional labels for the Ingress resource.                                                                                                                                                                  | `{}`                     |
| `ingress.tls`                           | Enable TLS configuration for the host defined at `ingress.hostname` parameter (the certificate Secret `<hostname>-tls` comes from cert-manager or `ingress.existingSecretName`; the chart never creates one) | `false`                  |
| `ingress.existingSecretName`            | Existing TLS Secret for `ingress.hostname` (empty: `<hostname>-tls`)                                                                                                                                         | `""`                     |
| `ingress.extraHosts`                    | An array with additional hostname(s) to be covered with the ingress record                                                                                                                                   | `[]`                     |
| `ingress.extraPaths`                    | An array with additional arbitrary paths that may need to be added to the ingress under the main host                                                                                                        | `[]`                     |
| `ingress.extraTls`                      | TLS configuration for additional hostname(s) to be covered with this ingress record                                                                                                                          | `[]`                     |
| `ingress.extraRules`                    | Additional rules to be covered with this ingress record                                                                                                                                                      | `[]`                     |

### Metrics parameters

| Name                                       | Description                                                                           | Value   |
| ------------------------------------------ | ------------------------------------------------------------------------------------- | ------- |
| `metrics.enabled`                          | Serve Prometheus metrics on `metrics.containerPort` and create the metrics Service    | `false` |
| `metrics.containerPort`                    | Metrics port number (`--metrics-address`)                                             | `44180` |
| `metrics.service.port`                     | Metrics service port                                                                  | `44180` |
| `metrics.service.annotations`              | Annotations for the metrics service                                                   | `{}`    |
| `metrics.serviceMonitor.enabled`           | Create ServiceMonitor Resource for scraping metrics using PrometheusOperator          | `false` |
| `metrics.serviceMonitor.namespace`         | Namespace which Prometheus is running in                                              | `""`    |
| `metrics.serviceMonitor.interval`          | Interval at which metrics should be scraped                                           | `30s`   |
| `metrics.serviceMonitor.scrapeTimeout`     | Specify the timeout after which the scrape is ended                                   | `""`    |
| `metrics.serviceMonitor.labels`            | Additional labels that can be used so ServiceMonitor will be discovered by Prometheus | `{}`    |
| `metrics.serviceMonitor.annotations`       | Additional annotations for the ServiceMonitor                                         | `{}`    |
| `metrics.serviceMonitor.selector`          | Prometheus instance selector labels                                                   | `{}`    |
| `metrics.serviceMonitor.relabelings`       | RelabelConfigs to apply to samples before scraping                                    | `[]`    |
| `metrics.serviceMonitor.metricRelabelings` | MetricRelabelConfigs to apply to samples before ingestion                             | `[]`    |
| `metrics.serviceMonitor.honorLabels`       | honorLabels chooses the metric's labels on collisions with target labels              | `false` |
| `metrics.serviceMonitor.jobLabel`          | The name of the label on the target service to use as the job name in prometheus.     | `""`    |

### Other Parameters

| Name                                          | Description                                                                                | Value   |
| --------------------------------------------- | ------------------------------------------------------------------------------------------ | ------- |
| `serviceAccount.create`                       | Specifies whether a ServiceAccount should be created                                       | `true`  |
| `serviceAccount.name`                         | The name of the ServiceAccount to use.                                                     | `""`    |
| `serviceAccount.automountServiceAccountToken` | Automount service account token for the server service account                             | `false` |
| `serviceAccount.annotations`                  | Annotations for service account. Evaluated as a template. Only used if `create` is `true`. | `{}`    |

## License

Copyright StarCi. Licensed under the Apache License, Version 2.0. Built on the Bitnami `common` library chart and adapted from the Bitnami OAuth2 Proxy chart (Copyright Broadcom, Inc., Apache-2.0).
