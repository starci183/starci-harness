// The GitHub Actions runners of a machine (the service ci.gh-runners, contexts/harness/managed-vps.md "GitHub Actions runners") without a server:
// the service and its settings in the role catalog, the policy's pins, the judge that refuses a box before any change, the caps beside the role
// app-host, the plan steps (the runner's user never in the host's docker group, rootless Docker, the slice caps, the disk image, a token only as
// a named step secret) and the readers of the observation and of GitHub's list. Built with the CLI, run by `npm test`.
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { parse } from "yaml"
import { applySetting, loadHostRoles, machineServices, placementOf, serviceSettings } from "../services/host-roles.js"
import { loadVpsPolicy, parseServer } from "./policy.js"
import { parseAppPlacement } from "./app-placement.js"
import {
    absentOnGitHub,
    allOnline,
    capsFor,
    deployCaps,
    fittingCount,
    hostRefusals,
    judgeOnline,
    judgeRunners,
    leftoverRunners,
    readGhRunners,
    readRunnerObservation,
    readRunnerProbe,
    repoOfUrl,
    retiredFolders,
    runnerBaseSteps,
    runnerFinalSteps,
    runnerRepoSteps,
    runnerRetireStep,
    runnerSlots,
    runnerUnitFile,
} from "./runner.js"
import type { RunnerProbe } from "./runner.js"
import { RUNNER_SERVICE, runnerSettings } from "./app-placement.js"

const infraDir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "infra")
const policy = loadVpsPolicy(infraDir)
const catalog = loadHostRoles(infraDir)
const exampleFile = join(infraDir, "..", ".config.example", "vps", "server.example.yaml")
const example = parse(readFileSync(exampleFile, "utf8")) as Record<string, unknown>
const debianBox = parseServer(policy, { ...example, id: "example", os: "ubuntu" }, join(infraDir, "vps", "example.yaml"), join(infraDir, "vps"))
const rhelBox = parseServer(policy, { ...example, id: "example", os: "almalinux" }, join(infraDir, "vps", "example.yaml"), join(infraDir, "vps"))
const placement = placementOf(catalog, RUNNER_SERVICE, "remote")
const probeText = ["os.id=almalinux", "arch=x86_64", "systemd=yes", "cgroup=cgroup2fs", "userns.max=63000", "userns.clone=1", "userns.apparmor=0", "docker.server=29.9.3", "stacks=", "clean.panels=", "clean.listeners=0.0.0.0:443", "mem.totalKb=67108864", "cpu.count=16", "disk.availKb=419430400", "image.bytes=0", "user.docker=no"].join("\n")
const settings = runnerSettings(policy.runner, { repos: ["acme/shop"], count: 6, labels: ["starci"] })

void test("the app owns one runner pool and a VM with one namespace per environment", () => {
    const github = { repository: "acme/shop", visibility: "private", defaultBranch: "main" }
    const runner = { use: "self-hosted", vps: "box-1", count: 3, labels: ["shop-build"], containerizedFrontend: true, containerizedCoverage: true }
    const buildkit = { vps: "box-2" }
    const ci = { github, runner, imageBuilder: "remote", buildkit, secrets: [{ name: "EXAMPLE_TOKEN" }] }
    const cluster = { vps: "box-1", size: { vcpu: 2, memoryGiB: 4, diskGiB: 40 }, terraform: "terraform/app" }
    const k3ses = { "shop-app": cluster }
    const unit = (namespace: string, host = "shop-app") => ({ runtime: "k3s", deploy: { kind: "k3s", remote: { host, sealed: "vps" }, k3s: { namespace, chart: "charts/shop" } } })
    const environments = { "dev/app": { runtime: "local" }, "staging/app": { ...unit("preview"), cutover: { state: "pending" } }, "prod/app": unit("stable") }
    const doc = { schema: "starci/application-stacks", ci, k3ses, environments }
    const parsed = parseAppPlacement(doc, "manifest")
    assert.deepEqual(parsed.runner, runner)
    assert.deepEqual(parsed.buildkit, buildkit)
    assert.deepEqual(parsed.k3ses["shop-app"]?.units, [
        { unit: "staging/app", namespace: "preview", chart: "charts/shop", pending: true },
        { unit: "prod/app", namespace: "stable", chart: "charts/shop", pending: false },
    ])
    assert.ok(!JSON.stringify(parsed).includes("EXAMPLE_TOKEN"))
    const publicCi = { github: { ...github, visibility: "public" }, runner: { use: "github" } }
    assert.equal(parseAppPlacement({ ...doc, ci: publicCi }, "manifest").runner.use, "github")
    assert.deepEqual(parseAppPlacement({ schema: doc.schema, ci }, "manifest").k3ses, {})
    const refused = (bad: unknown) => { assert.throws(() => parseAppPlacement(bad, "manifest"), { code: "APP_PLACEMENT_INVALID" }); }
    refused({ ...doc, schema: doc.schema + "@1" })
    refused({ ...doc, schema: undefined })
    for (const change of [{ labels: ["self-hosted"] }, { labels: ["foo", "FOO"] }, { count: policy.runner.maxCount + 1 }, { count: 0 }]) {
        refused({ ...doc, ci: { ...ci, runner: { ...runner, ...change } } })
    }
    refused({ ...doc, ci: { ...publicCi, runner } })
    refused({ ...doc, ci: { ...publicCi, imageBuilder: "remote", buildkit } })
    refused({ ...doc, ci: { ...ci, buildkit: undefined } })
    refused({ ...doc, k3ses: { ...k3ses, unused: cluster } })
    refused({ ...doc, k3ses: { "shop-app": { ...cluster, terraform: "terraform/../outside" } } })
    refused({ ...doc, environments: { ...environments, "prod/app": unit("preview") } })
    refused({ ...doc, environments: { ...environments, "prod/app": unit("stable", "unknown") } })
})

/** A clean almalinux box of 64 GB, 16 CPUs and 400 GB free beside its stacks. */
const box = (over: Partial<RunnerProbe> = {}): RunnerProbe => ({
    osId: "almalinux",
    arch: "x86_64",
    systemd: true,
    cgroup: "cgroup2fs",
    usernsMax: 63_000,
    usernsClone: 1,
    usernsApparmor: 0,
    docker: "29.9.3",
    appStacks: [],
    panels: [],
    totalMb: 64 * 1024,
    cpus: 16,
    imageDirFreeMb: 400 * 1024,
    imageMb: 0,
    userInDocker: false,
    ...over,
})

void test("ci.gh-runners is a service of the role ci beside jenkins, on by default, deployed by its own deployer as host units, its settings declared", () => {
    assert.deepEqual(Object.keys(catalog.roles.ci?.services ?? {}), ["jenkins", "gh-runners"])
    const service = catalog.roles.ci?.services["gh-runners"]
    assert.equal(service?.default, true)
    assert.deepEqual(service.settings, { repos: [], count: 6, labels: ["starci"] })
    assert.equal(placement?.via, "gh-runners")
    assert.equal(placement.kind, "host-units")
    assert.deepEqual(placement.images, [], "no image: the runners are processes of a user, not containers of the host's Docker")
    assert.deepEqual(placement.probe, { kind: "hook", name: "gh-runners" })
    assert.equal(placementOf(catalog, RUNNER_SERVICE, "local"), undefined, "never on the harness host")
    // The catalog's limits are the slice caps at the default settings (one repository, 6 runners).
    const caps = capsFor(policy.runner, 6)
    assert.deepEqual(placement.limits, { memory: `${String(caps.memoryMb / 1024)}G`, cpus: caps.cpus.toFixed(2) })
    // A machine of the owner's model carries several roles; the runners come with ci and sit beside app-host, monitor and edge.
    assert.deepEqual(machineServices(catalog, { roles: ["app-host", "monitor", "ci", "edge"], services: {} }).filter((id) => id.startsWith("ci.")), ["ci.jenkins", "ci.gh-runners"])
    assert.deepEqual(machineServices(catalog, { roles: ["ci"], services: { "ci.jenkins": false } }), ["ci.gh-runners"])
})

void test("the pinned downloads name their version and a sha256; the runner's folders, names and units follow the policy", () => {
    for (const pin of [policy.runner.release, policy.runner.tools.gh, policy.runner.tools.node]) {
        assert.match(pin.sha256, /^[0-9a-f]{64}$/)
        assert.ok(pin.url.startsWith("https://") && pin.url.includes(pin.version))
    }
    assert.match(policy.runner.release.url, /actions-runner-linux-x64-\d+\.\d+\.\d+\.tar\.gz$/)
    const slots = runnerSlots(policy.runner, "box-1", runnerSettings(policy.runner, { repos: ["Acme/Shop.Web", "acme/api"], count: 2, labels: ["starci"] }))
    assert.deepEqual(
        slots.map((slot) => [slot.name, slot.folder, slot.unit]),
        [
            ["box-1-1", "actions-runner-acme-shop-web-1", "starci-actions-runner-acme-shop-web-1.service"],
            ["box-1-2", "actions-runner-acme-shop-web-2", "starci-actions-runner-acme-shop-web-2.service"],
            ["box-1-1", "actions-runner-acme-api-1", "starci-actions-runner-acme-api-1.service"],
            ["box-1-2", "actions-runner-acme-api-2", "starci-actions-runner-acme-api-2.service"],
        ],
    )
})

void test("a machine's settings override the catalog's defaults by type; --setting reads the default's type and drops back without a value", () => {
    let own = applySetting(catalog, {}, "ci.gh-runners.repos=acme/shop, acme/api")
    own = applySetting(catalog, own, "ci.gh-runners.count=4")
    assert.deepEqual(own, { "ci.gh-runners": { repos: ["acme/shop", "acme/api"], count: 4 } })
    assert.deepEqual(serviceSettings(catalog, { settings: own }, RUNNER_SERVICE), { repos: ["acme/shop", "acme/api"], count: 4, labels: ["starci"] })
    assert.deepEqual(applySetting(catalog, own, "ci.gh-runners.count"), { "ci.gh-runners": { repos: ["acme/shop", "acme/api"] } }, "no `=`: back to the default")
    assert.throws(() => applySetting(catalog, {}, "ci.gh-runners.count=six"), { code: "HOST_SETTING_INVALID" })
    assert.throws(() => applySetting(catalog, {}, "ci.gh-runners.size=6"), { code: "HOST_SETTING_UNKNOWN" })
    assert.throws(() => applySetting(catalog, {}, "ci.nope.count=1"), { code: "HOST_SERVICE_UNKNOWN" })
    assert.throws(() => serviceSettings(catalog, { settings: { "ci.gh-runners": { count: "6" } } }, RUNNER_SERVICE), { code: "HOST_SETTING_INVALID" })
    assert.throws(() => runnerSettings(policy.runner, { repos: ["not a repo"], count: 6, labels: ["starci"] }), { code: "HOST_SETTING_INVALID" })
    assert.throws(() => runnerSettings(policy.runner, { repos: ["acme/shop"], count: policy.runner.maxCount + 1, labels: ["starci"] }), { code: "HOST_SETTING_INVALID" })
    assert.throws(() => runnerSettings(policy.runner, { repos: ["acme/shop"], count: 6, labels: ["self-hosted"] }), { code: "HOST_SETTING_INVALID" }, "config.sh adds the built-in labels itself")
})

void test("a clean box passes; beside app-host the slice may take half the box, and a count over it is refused naming the count that fits", () => {
    assert.deepEqual(hostRefusals(policy, rhelBox, box(), ["app-host", "monitor", "ci", "edge"], settings), [])
    // 6 runners at 4G cap 24G; a 32 GB box beside app-host allows 16G: 4 runners.
    const small = box({ totalMb: 32 * 1024 })
    const refused = hostRefusals(policy, rhelBox, small, ["app-host", "ci"], settings)
    assert.equal(refused.length, 1)
    assert.match(refused[0] ?? "", /6 runners cap at 24G .* allows 16G \(50% of 32G, beside an environment's stack\), which holds 4 per repository/)
    assert.equal(fittingCount(policy.runner, small, ["app-host", "ci"], 1), 4)
    // Without app-host the box keeps keepMemory for itself and the runners may take the rest.
    assert.deepEqual(hostRefusals(policy, rhelBox, small, ["ci"], settings), [])
    // A box whose swarm runs an app's stack counts as beside the apps whatever its roles say; the harness's own stacks do not.
    assert.equal(hostRefusals(policy, rhelBox, box({ totalMb: 32 * 1024, appStacks: ["shop-prod"] }), ["monitor", "ci"], settings).length, 1)
    assert.equal(readRunnerProbe(probeText.replace("stacks=", "stacks=starci-monitor,shop-prod")).appStacks.join(), "shop-prod")
    // The CPUs are held within the allowance, never refused: fewer CPUs make jobs slower, not fail.
    assert.equal(deployCaps(policy.runner, settings, box({ cpus: 8 }), ["app-host", "ci"]).cpus, 4)
    assert.equal(deployCaps(policy.runner, settings, box(), ["ci"]).cpus, 9)
})

void test("the box refuses what rootless Docker or the runner cannot stand on, and names a host security setting instead of changing it", () => {
    const roles = ["ci"]
    const reasons = (over: Partial<RunnerProbe>): string => hostRefusals(policy, rhelBox, box(over), roles, settings).join("\n")
    assert.match(reasons({ arch: "aarch64" }), /registered linux x64/)
    assert.match(reasons({ osId: "ubuntu" }), /its file says almalinux/)
    assert.match(reasons({ systemd: false }), /no systemd/)
    assert.match(reasons({ cgroup: "tmpfs" }), /need cgroup v2/)
    assert.match(reasons({ usernsMax: 0 }), /user namespaces are off .* the owner decides/)
    assert.match(reasons({ usernsApparmor: 1 }), /apparmor_restrict_unprivileged_userns .* nothing was changed/)
    assert.match(reasons({ docker: "" }), /vps bootstrap .* --execute/)
    assert.equal(reasons({ panels: ["directadmin"] }), "", "a control panel on the box is not the runners' concern (owner 2026-12-12)")
    assert.match(reasons({ imageDirFreeMb: 100 * 1024 }), /disk image needs 130G/)
    assert.equal(reasons({ imageDirFreeMb: 30 * 1024, imageMb: 130 * 1024 }), "", "an image already at its size needs no more disk")
})

void test("the base steps keep the runner's user out of the host's docker group and give it rootless Docker, a capped slice and a disk image", () => {
    const caps = deployCaps(policy.runner, settings, box(), ["app-host", "ci"])
    const steps = runnerBaseSteps(policy, rhelBox, caps, "29.9.3")
    assert.deepEqual(steps.map((step) => step.id), ["runner-user", "runner-tools", "runner-disk", "runner-slice", "runner-gh", "runner-node", "runner-docker", "runner-release"])
    const all = steps.map((step) => step.script).join("\n")
    assert.doesNotMatch(all, /usermod -aG docker|usermod -a -G docker|gpasswd -a/, "never joins the host's docker group")
    assert.match(steps[0]?.script ?? "", /for G in docker sudo wheel admin; do .* gpasswd -d "\$U" "\$G"/)
    assert.doesNotMatch(all, /\/var\/run\/docker\.sock|--privileged/)
    assert.match(steps[2]?.script ?? "", /mkfs\.ext4 .*\n[\s\S]*loop,nodev,nosuid/)
    assert.match(steps[0]?.script ?? "", /usermod -d "\$H" "\$U"/, "an existing user moves to the declared home")
    assert.match(steps[2]?.script ?? "", /\$1 == img && \$2 != h[\s\S]*umount "\$P"/, "the image mounted at an older home moves to the declared one")
    assert.match(steps[3]?.script ?? "", /if \[ ! -S "\$RT\/bus" \]; then systemctl start "user@\$UID_\.service"/, "a lingering user whose manager was stopped (a home move) gets it started again")
    assert.match(steps[2]?.script ?? "", /chmod 755 "\$D"/, "every folder above the home is readable: config.sh reads each one")
    assert.match(steps[2]?.script ?? "", /WANT=133120\b/, "130G: 6 runners x 15G and 40G for their Docker")
    const slice = steps[3]?.script ?? ""
    assert.match(slice, /user-\$UID_\.slice\.d\/50-starci-runner\.conf/)
    assert.match(slice, /MemoryMax=24576M\nMemoryHigh|MemoryHigh=22118M\nMemoryMax=24576M/)
    assert.match(slice, /CPUQuota=800%/, "beside app-host: half of 16 CPUs")
    assert.match(slice, /CPUWeight=50\nIOWeight=50/)
    assert.match(slice, /Delegate=cpu cpuset io memory pids/)
    assert.match(slice, /loginctl enable-linger/)
    const docker = steps[6]?.script ?? ""
    assert.match(docker, /dnf install -y -q "docker-ce-rootless-extras-\$P" shadow-utils slirp4netns fuse-overlayfs/)
    assert.match(docker, /dockerd-rootless-setuptool\.sh install/)
    assert.match(docker, /grep -q rootless \|\| \{ echo "the runner's Docker does not run rootless"/)
    assert.match(runnerBaseSteps(policy, debianBox, caps, "29.9.3")[6]?.script ?? "", /apt-get install .*"docker-ce-rootless-extras=\$P" uidmap dbus-user-session/)
    for (const id of ["runner-gh", "runner-node", "runner-release"]) assert.match(steps.find((step) => step.id === id)?.script ?? "", /sha256sum -c --quiet/, `${id} checks the sha256 before use`)
    assert.ok(steps.every((step) => step.secrets.length === 0), "the base steps read no secret")
})

void test("a runner registers with the token as a named secret on its environment only, and runs as a user unit against the rootless socket", () => {
    const [first] = runnerRepoSteps(policy.runner, "box-1", settings, "acme/shop", ["box-1-1"])
    assert.ok(first !== undefined)
    assert.deepEqual(first.secrets, ["RUNNER_TOKEN"])
    assert.match(first.script, /ACTIONS_RUNNER_INPUT_TOKEN="\$RUNNER_TOKEN" US \.\/config\.sh --unattended --replace --url "\$URL" --name 'box-1-1' --labels 'starci'/)
    assert.doesNotMatch(first.script, /--token/, "the token is never an argument")
    assert.match(first.script, /registered again|rm -f "\$D\/\.runner"/, "a runner GitHub no longer lists registers again")
    assert.match(first.script, /is registered to .*, not \$URL/)
    const unit = runnerUnitFile(policy.runner, runnerSlots(policy.runner, "box-1", settings)[0] ?? assert.fail("a slot"))
    assert.match(unit, /Environment=DOCKER_HOST=unix:\/\/%t\/docker\.sock/)
    assert.match(unit, /ExecStart=\/var\/lib\/starci-runner\/home\/actions-runner-acme-shop-1\/run\.sh/)
    assert.match(unit, /Environment=DOCKER_CONFIG=\/var\/lib\/starci-runner\/home\/actions-runner-acme-shop-1\/\.docker/, "each runner its own Docker client config, so one job's logout never empties another's")
    assert.doesNotMatch(unit, /=\/home\//, "the runner's home is outside /home, which a hosting panel keeps unreadable (0711)")
    assert.match(unit, /WantedBy=default\.target/)
    assert.equal(runnerRepoSteps(policy.runner, "box-1", settings, "acme/shop", []).length, 6)
    const retire = runnerRetireStep(policy.runner, "https://github.com/acme/old", ["actions-runner-acme-old-1"])
    assert.deepEqual(retire.secrets, ["RUNNER_TOKEN"])
    assert.match(retire.script, /config\.sh remove/)
    const [prune] = runnerFinalSteps(policy.runner)
    assert.match(prune?.script ?? "", /ExecStart=\/usr\/bin\/docker builder prune -af --filter until=72h/)
    assert.match(prune?.script ?? "", /Environment=DOCKER_HOST=unix:\/\/%t\/docker\.sock/, "it prunes the runner's own Docker, never the host's")
})

void test("the observation judges the service: running, topped up, retired, or unset with the command that sets it", () => {
    assert.ok(placement !== undefined)
    const slots = runnerSlots(policy.runner, "box-1", runnerSettings(policy.runner, { repos: ["acme/shop"], count: 2, labels: ["starci"] }))
    const two = runnerSettings(policy.runner, { repos: ["acme/shop"], count: 2, labels: ["starci"] })
    const observed = readRunnerObservation(
        [
            "swarm=active",
            "runner.rootless=active",
            "runner.folder actions-runner-acme-shop-1|box-1-1|https://github.com/acme/shop|active",
            "runner.folder actions-runner-acme-shop-2|box-1-2|https://github.com/acme/shop|active",
        ].join("\n"),
    )
    assert.equal(judgeRunners("s", placement, two, slots, observed, "box-1").state, "running")
    const dead = readRunnerObservation(["runner.rootless=active", "runner.folder actions-runner-acme-shop-1|box-1-1|https://github.com/acme/shop|failed"].join("\n"))
    const judged = judgeRunners("s", placement, two, slots, dead, "box-1")
    assert.equal(judged.state, "missing")
    assert.match(judged.evidence, /starci-actions-runner-acme-shop-1\.service is failed; box-1-2 of acme\/shop is not installed/)
    const extra = readRunnerObservation([...observed.runners.map((runner) => `runner.folder ${runner.folder}|${runner.name}|${runner.url}|active`), "runner.rootless=active", "runner.folder actions-runner-acme-old-1|box-1-1|https://github.com/acme/old|active"].join("\n"))
    assert.match(judgeRunners("s", placement, two, slots, extra, "box-1").evidence, /actions-runner-acme-old-1 is no longer asked for/)
    assert.deepEqual([...retiredFolders(slots, extra)], [["https://github.com/acme/old", ["actions-runner-acme-old-1"]]])
    const unset = judgeRunners("s", placement, runnerSettings(policy.runner, { repos: [], count: 6, labels: ["starci"] }), [], readRunnerObservation(""), "box-1")
    assert.equal(unset.state, "unsupported")
    assert.match(unset.evidence, /starci vps set box-1 --setting ci\.gh-runners\.repos=<owner>\/<name>/)
    assert.equal(repoOfUrl("https://github.com/acme/shop"), "acme/shop")
    assert.equal(repoOfUrl("https://example.com/acme/shop"), undefined)
})

void test("the probe and GitHub's list are read; online means every runner with every label, labels without case", () => {
    const probe = readRunnerProbe(
        ["os.id=almalinux", "arch=x86_64", "systemd=yes", "cgroup=cgroup2fs", "userns.max=63000", "userns.clone=1", "userns.apparmor=0", "docker.server=29.9.3", "clean.panels=", "clean.listeners=0.0.0.0:443", "mem.totalKb=67108864", "cpu.count=16", "disk.availKb=419430400", "image.bytes=0", "user.docker=no"].join("\n"),
    )
    assert.deepEqual([probe.totalMb, probe.cpus, probe.imageDirFreeMb, probe.userInDocker], [65_536, 16, 409_600, false])
    assert.throws(() => readRunnerProbe("os.id=almalinux"), { code: "VPS_RUNNER_PROBE_UNREAD" })
    const rows = readGhRunners(
        [
            JSON.stringify({ id: 1, name: "box-1-1", status: "online", busy: true, labels: ["self-hosted", "Linux", "X64", "starci"] }),
            JSON.stringify({ id: 2, name: "box-1-2", status: "offline", busy: false, labels: ["self-hosted", "Linux", "X64", "starci"] }),
            JSON.stringify({ id: 3, name: "box-1-3", status: "online", busy: false, labels: ["self-hosted", "Linux", "X64"] }),
            JSON.stringify({ id: 9, name: "box-1-9", status: "offline", busy: false, labels: [] }),
        ].join("\n"),
    )
    const judged = judgeOnline(rows, ["box-1-1", "box-1-2", "box-1-3", "box-1-4"], ["starci"])
    assert.deepEqual(judged, { online: ["box-1-1"], offline: ["box-1-2"], missing: ["box-1-4"], mislabelled: ["box-1-3"] })
    assert.equal(allOnline(judged), false)
    assert.deepEqual(absentOnGitHub(rows, ["box-1-1", "box-1-4"]), ["box-1-4"])
    assert.deepEqual(leftoverRunners(rows, "box-1", 3).map((row) => row.name), ["box-1-9"], "only an offline runner past the count is deleted")
    assert.throws(() => readGhRunners("{\"token\":\"x\"}"), { code: "VPS_RUNNER_GH" })
})
