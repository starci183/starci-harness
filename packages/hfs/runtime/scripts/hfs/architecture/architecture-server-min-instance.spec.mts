import assert from "node:assert/strict"
import test from "node:test"
import { archFixture, findings, runArch } from "../../../../test/helpers/hfs-arch-fixture.mjs"

test("HFS_REQUIRED_FILE_MISSING: a single-backend repo with kind: server (http/graphql) satisfies the be.app.api minimum", (t) => {
    const root = archFixture(t, {
        files: {
            "hfs.json": JSON.stringify(
                {
                    hfs: 3,
                    kind: "be",
                    apps: [
                        { name: "api", kind: "server", transports: ["http", "graphql"] },
                        { name: "cli", kind: "cli" },
                    ],
                    kinds: ["api", "cli"],
                    optionalSlots: [],
                    patterns: [],
                },
                null,
                2,
            ),
            "apps/api/src/main.ts": "export {}\n",
            "apps/api/src/app.module.ts": "export {}\n",
            "apps/api/src/api.env.ts": "export {}\n",
        },
    })
    const report = runArch(root)
    const apiMinimumViolations = findings(report, "HFS_REQUIRED_FILE_MISSING").filter((item) =>
        item.message.includes("be.app.api"),
    )
    assert.deepEqual(apiMinimumViolations, [])
})
