// The CI stack of a server (the role ci, contexts/machine/ci/stack.yaml) rendered without a server: its own name, network, folder, secret
// names and verb; its one component is
// the shared Jenkins, on its own volume with no Docker socket, configured as code, its plugins pinned, its admin password a sealed swarm
// secret, behind its own door. Built with the CLI, run by `npm test`.
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { parse } from "yaml"
import { ciBudget, ciDesiredFiles, ciDir, ciImages, ciUpPlan, loadCiComponents, renderCi, secretEnvOf, selectComponents } from "./ci-stack.js"
import { loadVpsPolicy, parseServer } from "./policy.js"

const infraDir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "infra")
const policy = loadVpsPolicy(infraDir)
const exampleFile = join(infraDir, "..", ".config.example", "vps", "server.example.yaml")
const server = parseServer(policy, { ...(parse(readFileSync(exampleFile, "utf8")) as Record<string, unknown>), ingress: { mode: "edge" } }, join(infraDir, "vps", "example.yaml"), join(infraDir, "vps"))
const components = loadCiComponents(policy, infraDir)
const selected = selectComponents(components)
const render = (target: { readonly kind: "server"; readonly server: typeof server } | { readonly kind: "local" }): ReturnType<typeof renderCi> =>
    renderCi(policy, ciDir(policy, infraDir), components, selected, ciImages(components, selected, infraDir), target)

void test("the CI stack names its own stack, network and folder", () => {
    assert.deepEqual([policy.ci.stack, policy.ci.network, policy.ci.components], ["starci-ci", "starci-ci", "vps/ci/components.yaml"])
    assert.deepEqual(Object.keys(components), ["jenkins"])
    assert.deepEqual(selected, ["jenkins"], "on by default within the stack: the role is the choice")
    assert.ok(ciDir(policy, infraDir).replaceAll("\\", "/").endsWith("infra/vps/ci"))
})

void test("the CI stack renders Jenkins alone: its service, config as code, pinned plugins, door and sealed password, 1536M, nothing of the monitoring", () => {
    const budget = ciBudget(components, selected)
    assert.deepEqual(budget.rows, [{ component: "jenkins", memoryMb: 1536, reserveMb: 512, cpus: 1 }])
    const target = { kind: "server", server } as const
    const rendered = render(target)
    assert.deepEqual(Object.keys(rendered.files).sort((left, right) => left.localeCompare(right)), ["jenkins/jenkins.yaml", "jenkins/plugins.txt", "stack.yml"], "no Prometheus, Grafana or Alertmanager file")
    for (const [rel, text] of Object.entries(rendered.files)) assert.doesNotMatch(text, /\{\{[A-Za-z0-9_.-]+\}\}/, `${rel} holds an unfilled token`)
    assert.match(rendered.files["stack.yml"] ?? "", /^# Written by `starci vps up`: /)
    assert.doesNotMatch(rendered.files["stack.yml"] ?? "", /starci-monitor|starci_monitor|STARCI_MON_/, "the stack file names nothing of the monitoring stack")
    const door = rendered.doors.find((one) => one.component === "jenkins")
    const host = (door?.url ?? "").replace("https://", "")
    assert.match(host, new RegExp(`^jenkins-${server.id}\\.`))
    assert.equal(door?.target, "starci-ci_jenkins:8080")
    assert.deepEqual(rendered.secrets, ["jenkins"])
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
    assert.equal(secretEnvOf("jenkins"), "STARCI_CI_JENKINS")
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

    const local = render({ kind: "local" })
    const localService = (parse(local.files["stack.yml"] ?? "") as { services: Record<string, Service> }).services.jenkins
    assert.deepEqual(localService?.ports, [{ target: 8080, published: 3304, protocol: "tcp", mode: "host" }])
    assert.deepEqual(localService.networks, ["ci"], "the local swarm has no edge network")
    assert.equal((parse(local.files["jenkins/jenkins.yaml"] ?? "") as typeof casc).unclassified.location.url, "http://localhost:3304/")
})

void test("vps up plans its own network and stack under /opt/starci/ci, the password on the step's stdin, and names the door to open", () => {
    const target = { kind: "server", server } as const
    const rendered = render(target)
    const plan = ciUpPlan(policy, target, rendered, ciBudget(components, selected), "/opt/starci/ci")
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
    assert.deepEqual(ciDesiredFiles(rendered, "/opt/starci/ci").map((file) => file.label).sort((left, right) => left.localeCompare(right)), ["ci/jenkins/jenkins.yaml", "ci/jenkins/plugins.txt", "ci/stack.yml"])
})
