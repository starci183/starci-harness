import "reflect-metadata"
import assert from "node:assert/strict"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, describe, it } from "node:test"
import { Module } from "@nestjs/common"
import type { DynamicModule } from "@nestjs/common"
import { Test } from "@nestjs/testing"
import { KubeConfig } from "@kubernetes/client-node"
import { apisOf, loadKubeConfig, namespaceOf, offApis, withDeadline } from "./client.ts"
import { FakeApis } from "./fake-apis.spec.ts"
import { KUBERNETES_APIS } from "./kubernetes.decorators.ts"
import { resolveSettings } from "./kubernetes.options.ts"
import type { KubernetesOptions } from "./kubernetes.options.ts"
import {
    InjectKubernetesJobs,
    InjectKubernetesNamespace,
    InjectKubernetesSecrets,
    InjectKubernetesWorkloads,
    KUBERNETES_ERROR_CODES,
    KUBERNETES_JOBS,
    KubernetesError,
    KubernetesJobs,
    KubernetesModule,
} from "./index.ts"
import type { KubernetesSecrets, KubernetesWorkloads } from "./index.ts"

const OPTIONS = Symbol("app.kubernetes.options")
const IMAGE = `ghcr.io/starci/worker@sha256:${"c".repeat(64)}`

/** The folders of the kubeconfig files, removed when the file is done. */
const folders: string[] = []
after(() => {
    for (const folder of folders) rmSync(folder, { recursive: true, force: true })
})

const kubeconfigFile = (): string => {
    const dir = mkdtempSync(join(tmpdir(), "starci-kubernetes-"))
    folders.push(dir)
    const file = join(dir, "config")
    writeFileSync(
        file,
        [
            "apiVersion: v1",
            "kind: Config",
            "clusters:",
            "- name: local",
            "  cluster: { server: 'https://127.0.0.1:1' }",
            "users:",
            "- name: dev",
            "  user: { token: not-a-real-token }",
            "contexts:",
            "- name: dev",
            "  context: { cluster: local, user: dev, namespace: dev-jobs }",
            "- name: bare",
            "  context: { cluster: local, user: dev }",
            "current-context: bare",
            "",
        ].join("\n"),
    )
    return file
}

/** What a domain service holds: the three services and the namespace, each injected through its decorator. */
class Consumer {
    readonly jobs: KubernetesJobs
    readonly secrets: KubernetesSecrets
    readonly workloads: KubernetesWorkloads
    readonly namespace: string

    constructor(jobs: KubernetesJobs, secrets: KubernetesSecrets, workloads: KubernetesWorkloads, namespace: string) {
        this.jobs = jobs
        this.secrets = secrets
        this.workloads = workloads
        this.namespace = namespace
    }
}
InjectKubernetesJobs()(Consumer, undefined, 0)
InjectKubernetesSecrets()(Consumer, undefined, 1)
InjectKubernetesWorkloads()(Consumer, undefined, 2)
InjectKubernetesNamespace()(Consumer, undefined, 3)

const consumerModule = (imports: DynamicModule[]): DynamicModule => {
    class ConsumerModule {
        readonly kind = "consumer"
    }
    Module({})(ConsumerModule)
    return { module: ConsumerModule, imports, providers: [Consumer], exports: [Consumer] }
}

describe("KubernetesModule", () => {
    it("registers off anywhere: the services exist and every call refuses with KUBERNETES_OFF", async () => {
        const app = await Test.createTestingModule({ imports: [consumerModule([KubernetesModule.register({ connection: { kind: "off" }, isGlobal: false })])] }).compile()
        const consumer = app.get(Consumer)
        assert.ok(consumer.jobs instanceof KubernetesJobs)
        assert.equal(consumer.namespace, "default")
        for (const action of [
            consumer.jobs.run({ namePrefix: "import", image: IMAGE }),
            consumer.jobs.status("import-abcdefgh"),
            consumer.jobs.logs("import-abcdefgh"),
            consumer.jobs.cancel("import-abcdefgh"),
            consumer.jobs.list(),
            consumer.jobs.wait("import-abcdefgh", { timeoutMs: 1_000 }),
            consumer.jobs.watch({}, () => undefined),
            consumer.secrets.upsertKeys("s", { a: "1" }),
            consumer.secrets.removeKeys("s", ["a"]),
            consumer.workloads.restart("deployment", "api"),
            consumer.workloads.restart("statefulset", "worker"),
        ]) {
            await assert.rejects(action, (error: unknown) => error instanceof KubernetesError && error.code === KUBERNETES_ERROR_CODES.Off && error.kind === "unavailable")
        }
        await app.close()
    })

    it("stops every watch when the application closes", async () => {
        const fake = new FakeApis()
        fake.watchRefusedWith = null
        fake.jobList = { metadata: { resourceVersion: "1" }, items: [] }
        const app = await Test.createTestingModule({ imports: [KubernetesModule.register({ connection: { kind: "off" }, isGlobal: false })] })
            .overrideProvider(KUBERNETES_APIS)
            .useValue(fake)
            .compile()
        const watch = await app.get<KubernetesJobs>(KUBERNETES_JOBS).watch({}, () => undefined)
        assert.equal(watch.state().connected, true)
        await app.close()
        assert.equal(watch.state().stopped, true)
        assert.equal(fake.stream().aborted, true)
    })

    it("still checks a spec first when off", async () => {
        const app = await Test.createTestingModule({ imports: [KubernetesModule.register({ connection: { kind: "off" }, namespace: "dev", isGlobal: true })] }).compile()
        await assert.rejects(app.get<KubernetesJobs>(KUBERNETES_JOBS).run({ namePrefix: "import", image: "worker:1" }), { code: "KUBERNETES_SPEC_INVALID" })
        await app.close()
    })

    it("registers asynchronously from a kubeconfig, takes the context's namespace, and calls the clients a spec replaces at the boundary", async () => {
        class SettingsModule {
            readonly kind = "settings"
        }
        const options: KubernetesOptions = { connection: { kind: "kubeconfig", path: kubeconfigFile(), context: "dev" } }
        Module({ providers: [{ provide: OPTIONS, useValue: options }], exports: [OPTIONS] })(SettingsModule)
        const fake = new FakeApis()
        const app = await Test.createTestingModule({
            imports: [KubernetesModule.registerAsync({ isGlobal: true, imports: [SettingsModule], inject: [OPTIONS], useFactory: (value: KubernetesOptions) => value }), consumerModule([])],
        })
            .overrideProvider(KUBERNETES_APIS)
            .useValue(fake)
            .compile()
        const consumer = app.get(Consumer)
        assert.equal(consumer.namespace, "dev-jobs")
        const ref = await consumer.jobs.run({ namePrefix: "import", image: IMAGE })
        assert.equal(ref.namespace, "dev-jobs")
        assert.equal(fake.callsOf("createNamespacedJob").length, 1)
        await app.close()
    })

    it("refuses at boot a context the kubeconfig lacks, a bad namespace and a bad timeout", async () => {
        const path = kubeconfigFile()
        await assert.rejects(
            Test.createTestingModule({ imports: [KubernetesModule.register({ connection: { kind: "kubeconfig", path, context: "prod" }, isGlobal: false })] }).compile(),
            (error: unknown) => error instanceof KubernetesError && error.code === KUBERNETES_ERROR_CODES.ConfigInvalid && error.context.context === "prod",
        )
        await assert.rejects(Test.createTestingModule({ imports: [KubernetesModule.register({ connection: { kind: "off" }, namespace: "Dev", isGlobal: false })] }).compile(), KubernetesError)
        await assert.rejects(Test.createTestingModule({ imports: [KubernetesModule.register({ connection: { kind: "off" }, requestTimeoutMs: 0, isGlobal: false })] }).compile(), RangeError)
    })
})

describe("connection", () => {
    it("loads a kubeconfig's current context and makes the three clients without contacting the server", () => {
        const config = loadKubeConfig({ kind: "kubeconfig", path: kubeconfigFile() })
        assert.ok(config)
        assert.equal(config.getCurrentContext(), "bare")
        assert.equal(namespaceOf({ kind: "kubeconfig" }, undefined, config), "default")
        const apis = apisOf(config)
        assert.equal(typeof apis.batch.createNamespacedJob, "function")
        assert.equal(typeof apis.core.patchNamespacedSecret, "function")
        assert.equal(typeof apis.apps.patchNamespacedDeployment, "function")
        assert.equal(loadKubeConfig({ kind: "off" }), null)
    })

    it("names the namespace: the option first, then the context's, else default; in-cluster with neither refuses", () => {
        const config = new KubeConfig()
        config.loadFromOptions({ clusters: [{ name: "c", server: "https://10.0.0.1" }], users: [{ name: "u" }], contexts: [{ name: "pod", cluster: "c", user: "u", namespace: "team-a\n" }], currentContext: "pod" })
        assert.equal(namespaceOf({ kind: "in-cluster" }, undefined, config), "team-a")
        assert.equal(namespaceOf({ kind: "in-cluster" }, "named", config), "named")
        assert.equal(namespaceOf({ kind: "off" }, undefined, null), "default")
        const bare = new KubeConfig()
        bare.loadFromOptions({ clusters: [{ name: "c", server: "https://10.0.0.1" }], users: [{ name: "u" }], contexts: [{ name: "pod", cluster: "c", user: "u" }], currentContext: "pod" })
        assert.throws(() => namespaceOf({ kind: "in-cluster" }, undefined, bare), (error: unknown) => error instanceof KubernetesError && error.code === KUBERNETES_ERROR_CODES.ConfigInvalid)
    })

    it("loads the client's default kubeconfig when no path is named", () => {
        const previous = process.env.KUBECONFIG
        process.env.KUBECONFIG = kubeconfigFile()
        try {
            assert.equal(loadKubeConfig({ kind: "kubeconfig", context: "dev" })?.getCurrentContext(), "dev")
        } finally {
            if (previous === undefined) Reflect.deleteProperty(process.env, "KUBECONFIG")
            else process.env.KUBECONFIG = previous
        }
    })

    it("refuses in-cluster outside a pod at boot, where no service-account namespace file exists", async () => {
        const config = loadKubeConfig({ kind: "in-cluster" })
        assert.ok(config)
        assert.throws(() => namespaceOf({ kind: "in-cluster" }, undefined, config), (error: unknown) => error instanceof KubernetesError && error.code === KUBERNETES_ERROR_CODES.ConfigInvalid)
        await assert.rejects(Test.createTestingModule({ imports: [KubernetesModule.register({ connection: { kind: "in-cluster" }, isGlobal: false })] }).compile(), { code: "KUBERNETES_CONFIG_INVALID" })
    })

    it("applies the defaults and bounds a call", async () => {
        const settings = resolveSettings({ connection: { kind: "off" } }, "ns")
        assert.equal(settings.requestTimeoutMs, 30_000)
        assert.equal(settings.pollIntervalMs, 2_000)
        assert.ok(settings.clock.now() instanceof Date)
        await settings.clock.sleep(1)
        const random = settings.random()
        assert.ok(random >= 0 && random < 1)
        await new Promise<void>((resolve) => {
            settings.timer.schedule(resolve, 1)
        })
        let ran = false
        const cancel = settings.timer.schedule(() => {
            ran = true
        }, 1)
        cancel()
        await new Promise((resolve) => setTimeout(resolve, 5))
        assert.equal(ran, false)
        assert.equal(await withDeadline(Promise.resolve(7), 50, "op"), 7)
        await assert.rejects(offApis().batch.readNamespacedJob({ name: "x", namespace: "y" }), { code: "KUBERNETES_OFF" })
    })
})
