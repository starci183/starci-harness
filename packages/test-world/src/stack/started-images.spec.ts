import assert from "node:assert/strict"
import test from "node:test"
import { DEFAULT_K3S_IMAGE, REGISTRY_IMAGE } from "./cluster/config"
import { TOXIPROXY_IMAGE } from "./naming"
import { startedImages } from "./started-images"

test("the images a world starts: toxiproxy, its declared services and siblings, and the registry and k3s only with a cluster", () => {
    const services = [{ service: "redis", image: "redis:7.4.11" }, { service: "postgresql", image: "postgres:17" }] as const
    assert.deepEqual(startedImages({ services, siblings: {}, cluster: false }, {}), [TOXIPROXY_IMAGE, "postgres:17", "redis:7.4.11"].sort())
    assert.deepEqual(
        startedImages({ services, siblings: { core: "demo/core:local" }, cluster: true }, { STARCI_TEST_K3S_IMAGE: "rancher/k3s:v9" }),
        [TOXIPROXY_IMAGE, "postgres:17", "redis:7.4.11", "demo/core:local", REGISTRY_IMAGE, "rancher/k3s:v9"].sort(),
    )
    assert.ok(startedImages({ services: [], siblings: {}, cluster: true }, {}).includes(DEFAULT_K3S_IMAGE))
})
