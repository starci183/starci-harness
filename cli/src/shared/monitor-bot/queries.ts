/**
 * The PromQL and LogQL the monitor bot sends, built from an app's scope: the `stack` label of its environments, which each app's collector puts
 * on everything it sends (Kubernetes' own series and the logs too). Every app query carries a stack matcher of the scope, so an app's bot never
 * reads another app's series; the host queries read the machine's own series. A stack name is checked before it is quoted into a matcher.
 */

/** A stack label: one app in one environment, as `nivo-production`. */
export const STACK_NAME = /^[a-z0-9][a-z0-9_-]{0,62}$/

/** The scope of one app bot: its project and the stacks of its environments. */
export interface Scope {
    readonly project: string
    readonly stacks: readonly string[]
}

/** Escapes a value for a double-quoted PromQL or LogQL string. */
export const quote = (value: string): string => `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`

/** Escapes a literal for a RE2 regex. */
const reEscape = (value: string): string => value.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&")

/** The stack matcher of a scope (`stack=~"a|b"`); refused when the scope holds no stack or a malformed one. */
export const stackMatcher = (scope: Scope, label = "stack"): string => {
    if (scope.stacks.length === 0) throw new Error(`the scope of ${scope.project} holds no stack`)
    for (const stack of scope.stacks) if (!STACK_NAME.test(stack)) throw new Error(`${stack} is no stack name`)
    return `${label}=~${quote(scope.stacks.map(reEscape).join("|"))}`
}

/** The root filesystem node-exporter reads (it mounts / at /rootfs) and the file systems no disk view counts. */
const ROOT_FS = 'fstype!~"tmpfs|overlay|squashfs|nsfs"'

/** The PromQL of the host summary every app may read: the machine's CPU, memory and root disk use as fractions. */
export const hostQueries = {
    cpu: '1 - avg(rate(node_cpu_seconds_total{mode="idle"}[5m]))',
    memoryUsed: "sum(node_memory_MemTotal_bytes - node_memory_MemAvailable_bytes)",
    memoryTotal: "sum(node_memory_MemTotal_bytes)",
    memory: "1 - sum(node_memory_MemAvailable_bytes) / sum(node_memory_MemTotal_bytes)",
    disk: `1 - sum(node_filesystem_avail_bytes{mountpoint="/rootfs",${ROOT_FS}}) / sum(node_filesystem_size_bytes{mountpoint="/rootfs",${ROOT_FS}})`,
    diskSize: `node_filesystem_size_bytes{${ROOT_FS}}`,
    diskAvail: `node_filesystem_avail_bytes{${ROOT_FS}}`,
    diskAvail7dAgo: `node_filesystem_avail_bytes{${ROOT_FS}} offset 7d`,
    diskAvail1dAgo: `sum(node_filesystem_avail_bytes{mountpoint="/rootfs",${ROOT_FS}} offset 1d)`,
    diskAvailRoot: `sum(node_filesystem_avail_bytes{mountpoint="/rootfs",${ROOT_FS}})`,
    uptime: "min(time() - node_boot_time_seconds)",
} as const

/** The CPU use (in cores) of the scope's containers, the top `limit`. */
export const topCpu = (scope: Scope, limit = 5): string => `topk(${String(limit)}, sum by (container) (rate(container_cpu_usage_seconds_total{${stackMatcher(scope)},container!=""}[5m])))`

/** The working memory of the scope's containers, the top `limit`. */
export const topMemory = (scope: Scope, limit = 5): string => `topk(${String(limit)}, sum by (container) (container_memory_working_set_bytes{${stackMatcher(scope)},container!=""}))`

/** A pod's series under the name of its deployment (a pod is `<deployment>-<hash>-<hash>`). */
const byDeployment = (series: string): string => `label_replace(${series}, "deployment", "$1", "pod", "(.+)-[^-]+-[^-]+")`

/** The deployments of the scope: pods wanted and available, start time of the newest pod, restarts over 24h, images, database connections. */
export const serviceQueries = (scope: Scope): { readonly wanted: string; readonly available: string; readonly started: string; readonly restarts: string; readonly images: string; readonly dbConnections: string } => ({
    wanted: `max by (stack, deployment) (kube_deployment_spec_replicas{${stackMatcher(scope)}})`,
    available: `max by (stack, deployment) (kube_deployment_status_replicas_available{${stackMatcher(scope)}})`,
    started: `max by (stack, deployment) (${byDeployment(`kube_pod_start_time{${stackMatcher(scope)}}`)})`,
    restarts: `sum by (stack, deployment) (${byDeployment(`increase(kube_pod_container_status_restarts_total{${stackMatcher(scope)}}[24h])`)})`,
    images: `count by (stack, deployment, image) (${byDeployment(`kube_pod_container_info{${stackMatcher(scope)}}`)})`,
    dbConnections: `sum by (stack, service) (pg_stat_activity_count{${stackMatcher(scope)}})`,
})

/** The requests of the scope as @starci/monitor counts them: the 5xx share, the p95 latency and the number over `window` (a PromQL duration). */
export const requestQueries = (scope: Scope, window: string): { readonly errorRate: string; readonly p95: string; readonly requests: string } => {
    const matcher = stackMatcher(scope)
    return {
        errorRate: `sum(rate(http_server_request_duration_seconds_count{${matcher},status_code=~"5.."}[${window}])) / sum(rate(http_server_request_duration_seconds_count{${matcher}}[${window}]))`,
        p95: `histogram_quantile(0.95, sum by (le) (rate(http_server_request_duration_seconds_bucket{${matcher}}[${window}])))`,
        requests: `sum(increase(http_server_request_duration_seconds_count{${matcher}}[${window}]))`,
    }
}

/** How often the scope's alerts fired over `window`, by name (Prometheus keeps ALERTS as a series); host alerts carry no stack. */
export const alertHistory = (scope: Scope, window: string): string => `count by (alertname) (count_over_time(ALERTS{alertstate="firing",${stackMatcher(scope)}}[${window}]))`

/** The share of the scope's scraped targets up over `window`. */
export const uptimeShare = (scope: Scope, window: string): string => `avg(avg_over_time(up{${stackMatcher(scope)}}[${window}]))`

/** The step of a range query of `seconds`: about 48 points, never under 30 seconds (the scrape interval). */
export const stepOf = (seconds: number): number => Math.max(30, Math.ceil(seconds / 48 / 30) * 30)

/** The PromQL a chart of a metric draws for the scope (the host metrics are the machine's, 5xx the scope's). */
export const chartQuery = (metric: "cpu" | "ram" | "disk" | "5xx", scope: Scope): string => {
    switch (metric) {
        case "cpu":
            return hostQueries.cpu
        case "ram":
            return hostQueries.memory
        case "disk":
            return hostQueries.disk
        case "5xx":
            return requestQueries(scope, "5m").errorRate
    }
}

/** The LogQL of /logs: the errors and warnings of one service of the scope, newest first (the caller asks for 15 lines). */
export const logsQuery = (scope: Scope, name: string): string => `{${stackMatcher(scope)}, service=~${quote(reEscape(name))}} |~ "(?i)(error|warn|fatal|panic|exception)"`

/** The Grafana Explore link of a LogQL query over the last `seconds`, or null without a Grafana door. */
export const exploreLink = (grafana: string | null, expr: string, seconds: number): string | null => {
    if (grafana === null) return null
    const left = { datasource: "loki", queries: [{ refId: "A", expr }], range: { from: `now-${String(Math.round(seconds / 60))}m`, to: "now" } }
    return `${grafana.replace(/\/$/, "")}/explore?orgId=1&left=${encodeURIComponent(JSON.stringify(left))}`
}
