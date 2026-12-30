/**
 * Twin tests for the storage owner law (`be-storage-owner` `BE_STORAGE_OWNER`, judged by `infra-import-owner`): the AWS S3 client libraries
 * are the dependencies of `@starci/object-storage` and no app file imports them, the package is imported only by
 * `integrations/object-storage`, and `minio` is imported nowhere.
 *
 *   node --test src/architecture/object-storage-package.spec.ts
 */
import assert from "node:assert/strict"
import test from "node:test"
import { fixtureHfs } from "../../fixtures/typed/tester.ts"

test("the slot manifest gives the package to integrations/object-storage and the AWS S3 libraries to nobody", () => {
    const table = fixtureHfs().ruleParams.infraOwners
    assert.deepEqual(table["@starci/object-storage"], ["integrations/object-storage"])
    assert.deepEqual(table["@aws-sdk/client-s3"], [])
    assert.deepEqual(table["@aws-sdk/s3-request-presigner"], [])
    assert.deepEqual(table.minio, [])
})
