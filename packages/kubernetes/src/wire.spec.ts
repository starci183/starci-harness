import assert from "node:assert/strict"
import { X509Certificate } from "node:crypto"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, test } from "node:test"
import { createKubernetesClusters } from "./clusters.ts"
import { selfSigned } from "./self-signed.spec.ts"
import { wireCases } from "./wire-cases.spec.ts"
import type { OpenCluster } from "./wire-cases.spec.ts"

const folders: string[] = []
/** The certificate of this run's servers; the client trusts it and nothing is left unverified. */
const tls = selfSigned()

after(() => {
    for (const folder of folders) rmSync(folder, { recursive: true, force: true })
})

/** A kubeconfig file that names the fake server, the certificate to trust it by and a token. */
const open: OpenCluster = (api) => {
    const folder = mkdtempSync(join(tmpdir(), "kube-wire-"))
    folders.push(folder)
    const path = join(folder, "config")
    writeFileSync(
        path,
        JSON.stringify({
            apiVersion: "v1",
            kind: "Config",
            clusters: [{ name: "fake", cluster: { server: api.url, "certificate-authority-data": Buffer.from(tls.cert).toString("base64") } }],
            users: [{ name: "fake", user: { token: "fake-token" } }],
            contexts: [{ name: "fake", context: { cluster: "fake", user: "fake" } }],
            "current-context": "fake",
        }),
    )
    return createKubernetesClusters().open({ kind: "kubeconfig", path }, { namespace: "demo" })
}

test("the certificate is for 127.0.0.1 and signed by its own key", () => {
    const certificate = new X509Certificate(tls.cert)
    assert.equal(certificate.checkIP("127.0.0.1"), "127.0.0.1")
    assert.equal(certificate.verify(certificate.publicKey), true)
})

for (const wireCase of wireCases) {
    test(wireCase.name, { timeout: 10_000 }, () => wireCase.run(open, tls))
}
