// The CI stack of a server (the role ci, contexts/machine/ci/stack.yaml) rendered without a server: a stack of its own beside the
// monitoring stack (its own name, network, folder, secret names and verb), built by the monitoring stack's machinery; its one component is
// the shared Jenkins, on its own volume with no Docker socket, configured as code, its plugins pinned, its admin password a sealed swarm
// secret like Grafana's, behind its own door. The monitoring stack holds no Jenkins. Built with the CLI, run by `npm test`.
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { parse } from "yaml"
import { loadMonitorComponents, monitorBudget, monitorDesiredFiles, monitorDir, monitorImages, monitorUpPlan, renderMonitor, secretEnvOf, selectComponents } from "./monitor.js"
import { loadVpsPolicy, parseServer } from "./policy.js"

const infraDir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "infra")
const policy = loadVpsPolicy(infraDir)
const exampleFile = join(infraDir, "..", ".config.example", "vps", "server.example.yaml")
const server = parseServer(policy, { ...(parse(readFileSync(exampleFile, "utf8")) as Record<string, unknown>), ingress: { mode: "edge" } }, join(infraDir, "vps", "example.yaml"), join(infraDir, "vps"))
const components = loadMonitorComponents(policy, infraDir, "ci")
const selected = selectComponents(components)
const renderCi = (target: { readonly kind: "server"; readonly server: typeof server } | { readonly kind: "local" }): ReturnType<typeof renderMonitor> =>
    renderMonitor(policy, monitorDir(policy, infraDir, "ci"), components, selected, monitorImages(components, selected, infraDir), { target, alertBots: [] }, "ci")

void test("monitoring and CI are two stacks: the monitoring stack holds no Jenkins, the CI stack names its own stack, network and folder", () => {
    const monitor = loadMonitorComponents(policy, infraDir)
    assert.equal(monitor.jenkins, undefined, "Jenkins is no component of the monitoring stack")
    assert.throws(() => selectComponents(monitor, { jenkins: true }), { code: "VPS_MONITOR_COMPONENT" }, "and no server file turns it on there")
    assert.deepEqual([policy.ci.stack, policy.ci.network, policy.ci.components], ["starci-ci", "starci-ci", "vps/ci/components.yaml"])
    assert.notEqual(policy.ci.stack, policy.monitor.stack)
    assert.notEqual(policy.ci.network, policy.monitor.network)
    assert.deepEqual(Object.keys(components), ["jenkins"])
    assert.deepEqual(selected, ["jenkins"], "on by default within the stack: the role is the choice")
    assert.ok(monitorDir(policy, infraDir, "ci").replaceAll("\\", "/").endsWith("infra/vps/ci"))
    // A stack's components file is read as that stack's only.
    assert.throws(() => loadMonitorComponents({ ...policy, ci: policy.monitor }, infraDir, "ci"), /the ci stack's components are starci\/vps-ci/)
    assert.throws(() => loadMonitorComponents({ ...policy, monitor: policy.ci }, infraDir, "monitor"), /starci\/vps-monitor/)
})

void test("the CI stack renders Jenkins alone: its service, config as code, pinned plugins, door and sealed password, 1536M, nothing of the monitoring stack", () => {
    const budget = monitorBudget(components, selected)
    assert.deepEqual(budget.rows, [{ component: "jenkins", memoryMb: 1536, reserveMb: 512, cpus: 1 }])
    const target = { kind: "server", server } as const
    const rendered = renderCi(target)
    assert.deepEqual(Object.keys(rendered.files).sort((left, right) => left.localeCompare(right)), ["jenkins/jenkins.yaml", "jenkins/plugins.txt", "stack.yml"], "no Prometheus, Grafana or Alertmanager file")
    for (const [rel, text] of Object.entries(rendered.files)) assert.doesNotMatch(text, /\{\{[A-Za-z0-9_.-]+\}\}/, `${rel} holds an unfilled token`)
    assert.match(rendered.files["stack.yml"] ?? "", /^# Written by `starci vps up`: /)
    assert.doesNotMatch(rendered.files["stack.yml"] ?? "", /starci-monitor|starci_monitor|STARCI_MON_/, "the stack file names nothing of the monitoring stack")
    const door = rendered.doors.find((one) => one.component === "jenkins")
    const host = (door?.url ?? "").replace("https://", "")
    assert.match(host, new RegExp(`^jenkins-${server.id}\\.`))
    assert.equal(door?.target, "starci-ci_jenkins:8080")
    assert.deepEqual(rendered.secrets, ["jenkins"])
    assert.deepEqual(rendered.alertBots, [])
    interface Service { image: string; entrypoint: string[]; environment: Record<string, string>; volumes: string[]; networks: string[]; ports?: unknown[]; configs: { source: string; target: string }[]; secrets: { source: string; target: string }[]; healthcheck: { test: string[] }; deploy: { resources: { limits: { memory: string } }; update_config: { order: string; failure_action: string }; rollback_config: { order: string }; labels?: string[] } }
    const stack = parse(rendered.files["stack.yml"] ?? "") as { services: Record<string, Service>; networks: Record<string, { external?: boolean; name?: string }>; volumes: Record<string, unknown>; secrets: Record<string, { external: boolean; name: string }>; configs: Record<string, { name: string; file: string }> }
    assert.deepEqual(Object.keys(stack.services), ["jenkins"])
    const service = stack.services.jenkins
    assert.ok(service !== undefined)
    assert.match(service.image, /^jenkins\/jenkins:\d+\.\d+\.\d+-lts-jdk21@sha256:[0-9a-f]{64}$/)
    assert.deepEqual(service.networks, ["ci", "edge"])
    assert.deepEqual(stack.networks, { ci: { external: true, name: "starci-ci" }, edge: { external: true, name: policy.swarm.network } }, "its own network and the edge, never the monitoring network")
    assert.deepEqual(service.volumes, ["jenkins-home:/var/jenkins_home"], "JENKINS_HOME on a named volume, and nothing of the host")
    assert.ok("jenkins-home" in stack.volumes)
    assert.doesNotMatch(JSON.stringify(service), /docker\.sock/, "Jenkins never holds the Docker socket")
    assert.equal(service.deploy.resources.limits.memory, "1536M")
    assert.deepEqual([service.deploy.update_config.order, service.deploy.update_config.failure_action, service.deploy.rollback_config.order], ["stop-first", "rollback", "stop-first"], "the monitoring stack's rollout and rollback")
    const heap = Number(/-Xmx(\d+)m/.exec(service.environment.JAVA_OPTS ?? "")?.[1])
    assert.ok(heap > 0 && heap < 1536, "the heap is bounded below the limit")
    assert.match(service.environment.JAVA_OPTS ?? "", /-Djenkins\.install\.runSetupWizard=false/)
    assert.equal(service.environment.CASC_JENKINS_CONFIG, "/usr/share/jenkins/casc/jenkins.yaml")
    assert.deepEqual(service.configs.map((mount) => mount.target).sort((left, right) => left.localeCompare(right)), ["/usr/share/jenkins/casc/jenkins.yaml", "/usr/share/jenkins/casc/plugins.txt"])
    assert.match(stack.configs.jenkins_jenkins_yaml?.name ?? "", /^starci_ci_jenkins_jenkins_yaml_[0-9a-f]{12}$/)
    assert.match(service.entrypoint.at(-1) ?? "", /jenkins-plugin-cli --plugin-file \/usr\/share\/jenkins\/casc\/plugins\.txt .*--latest false .*exec \/usr\/local\/bin\/jenkins\.sh$/)
    assert.deepEqual(service.secrets.map((secret) => secret.source), ["jenkins_admin_password"])
    assert.equal(secretEnvOf("jenkins", "ci"), "STARCI_CI_JENKINS")
    assert.deepEqual(stack.secrets.jenkins_admin_password, { external: true, name: "${STARCI_CI_JENKINS}" })
    assert.ok(service.healthcheck.test.includes("http://127.0.0.1:8080/login"))
    assert.equal(service.ports, undefined, "on a server it is published on no port")
    const labels = service.deploy.labels ?? []
    assert.ok(labels.some((label) => label.endsWith(`.rule=Host(\`${host}\`)`)), "an edge server routes its door")
    assert.ok(labels.some((label) => label.endsWith(".loadbalancer.server.port=8080")))

    const casc = parse(rendered.files["jenkins/jenkins.yaml"] ?? "") as { jenkins: { slaveAgentPort: number; securityRealm: { local: { allowsSignup: boolean; users: { id: string; password: string }[] } }; authorizationStrategy: { loggedInUsersCanDoAnything: { allowAnonymousRead: boolean } }; crumbIssuer: unknown }; unclassified: { location: { url: string } } }
    assert.deepEqual(casc.jenkins.securityRealm.local, { allowsSignup: false, users: [{ id: "admin", password: "${jenkins_admin_password}" }] }, "the password is read from the mounted secret, never written")
    assert.equal(casc.jenkins.authorizationStrategy.loggedInUsersCanDoAnything.allowAnonymousRead, false)
    assert.equal(casc.jenkins.slaveAgentPort, -1)
    // The plugin refuses a key the core no longer has and Jenkins then exits at every start: 2.555 removed every setting of the crumb issuer.
    assert.equal(casc.jenkins.crumbIssuer, "standard", "CSRF protection on, by the issuer that takes no setting")
    // Only a start of the image judges the file, so it names the core it was started on: a new pin fails here until it has been started again.
    const proven = /^# Started on: jenkins\/jenkins:(\S+)$/m.exec(rendered.files["jenkins/jenkins.yaml"] ?? "")?.[1]
    assert.equal(service.image.replace(/^jenkins\/jenkins:|@sha256:.*$/g, ""), proven, "start the pinned image with jenkins.yaml until /login answers, then name it in the file's 'Started on' line")
    assert.equal(casc.unclassified.location.url, `https://${host}/`)
    const plugins = (rendered.files["jenkins/plugins.txt"] ?? "").split("\n").filter((line) => line !== "" && !line.startsWith("#"))
    for (const line of plugins) assert.match(line, /^[a-z0-9-]+:\d[\w.-]*$/, `${line} is pinned to a version`)
    for (const name of ["configuration-as-code", "git", "github-branch-source", "workflow-aggregator", "nodejs"]) assert.ok(plugins.some((line) => line.startsWith(`${name}:`)), `${name} is installed`)
    assert.equal(plugins.some((line) => line.startsWith("docker")), false, "no Docker plugin: there is no socket to drive")

    const local = renderCi({ kind: "local" })
    const localService = (parse(local.files["stack.yml"] ?? "") as { services: Record<string, Service> }).services.jenkins
    assert.deepEqual(localService?.ports, [{ target: 8080, published: 3304, protocol: "tcp", mode: "host" }])
    assert.deepEqual(localService.networks, ["ci"], "the local swarm has no edge network")
    assert.equal((parse(local.files["jenkins/jenkins.yaml"] ?? "") as typeof casc).unclassified.location.url, "http://localhost:3304/")
})

void test("vps up plans its own network and stack under /opt/starci/ci, the password on the step's stdin, and names the door to open", () => {
    const target = { kind: "server", server } as const
    const rendered = renderCi(target)
    const plan = monitorUpPlan(policy, target, rendered, monitorBudget(components, selected), "/opt/starci/ci", "ci")
    assert.equal(plan.verb, "ci stack")
    assert.deepEqual(plan.steps.map((step) => step.id), ["ci-network", "ci-stack"])
    const [network, stack] = plan.steps
    assert.ok(network !== undefined && stack !== undefined)
    assert.match(network.script, /docker network create --driver overlay --attachable 'starci-ci'/)
    assert.deepEqual(stack.secrets, ["CI_JENKINS_PASSWORD"], "the password reaches the server on the step's stdin")
    assert.match(stack.script, /export STARCI_CI_JENKINS="starci_ci_jenkins_\$\(printf '%s' "\$CI_JENKINS_PASSWORD" \| sha256sum/)
    assert.match(stack.script, /docker secret create --label starci\.ci=secret/)
    assert.match(stack.script, /docker stack deploy --quiet --prune -c '\/opt\/starci\/ci\/stack\.yml' 'starci-ci'/)
    assert.doesNotMatch(stack.script, /starci-monitor|\/opt\/starci\/monitor/, "it never touches the monitoring stack")
    assert.match(stack.summary, /the starci-ci stack: jenkins \(memory limits 1536 MB/)
    assert.ok(plan.notes.some((note) => note.includes(`starci vps domain add ${server.id} jenkins-${server.id} --to starci-ci_jenkins:8080 --execute`)))
    assert.equal(plan.notes.some((note) => note.includes("monitoring")), false, "no app opt-in note: that is the monitoring stack's")
    assert.deepEqual(monitorDesiredFiles(rendered, "/opt/starci/ci", "ci").map((file) => file.label).sort((left, right) => left.localeCompare(right)), ["ci/jenkins/jenkins.yaml", "ci/jenkins/plugins.txt", "ci/stack.yml"])
    // The monitoring stack's own plan keeps its names: the machinery's default is the monitoring stack.
    const monitor = loadMonitorComponents(policy, infraDir)
    const defaults = selectComponents(monitor)
    const monitorPlan = monitorUpPlan(policy, target, renderMonitor(policy, monitorDir(policy, infraDir), monitor, defaults, monitorImages(monitor, defaults, infraDir), { target, alertBots: [] }), monitorBudget(monitor, defaults), "/opt/starci/monitor")
    assert.deepEqual([monitorPlan.verb, ...monitorPlan.steps.map((step) => step.id)], ["monitor stack", "monitor-network", "monitor-stack"])
    assert.match(monitorPlan.steps[1]?.script ?? "", /export STARCI_MON_GRAFANA="starci_monitor_grafana_\$\(printf '%s' "\$MONITOR_GRAFANA_PASSWORD"/)
    assert.match(monitorPlan.steps[1]?.script ?? "", /--label starci\.monitor=secret/)
    assert.doesNotMatch(monitorPlan.steps[1]?.script ?? "", /jenkins/i)
})
