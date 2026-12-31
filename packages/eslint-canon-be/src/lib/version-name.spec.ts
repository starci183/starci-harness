/**
 * What `no-version-in-name` calls a version, and what it leaves alone.
 *
 *   node --test src/lib/version-name.spec.ts
 */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import test from "node:test"
import { calleeDeclares, declaredNameHasVersion, identifierHasVersion, mediaKeyHasVersion, namesDeclare, versionedPathPart, withoutVendorVersions } from "./version-name.ts"

/** Each value the test says yes to, and none of the others. */
const judged = (test_: (value: string) => boolean, refused: readonly string[], allowed: readonly string[]): void => {
  assert.deepEqual(refused.filter((value) => !test_(value)), [], "refused")
  assert.deepEqual(allowed.filter(test_), [], "allowed")
}

test("identifiers", () => {
  judged(identifierHasVersion,
    ["isV2", "OrderV2", "SchemaV3Reader", "V2Order", "PLAN_V2", "rows_v2", "sendMailV2"],
    ["ipv4", "isIPv4", "IP_V4", "ipV6", "sha256", "uuidv7", "uuidV4", "generateUuidV7", "oauth2", "OAuthV2Client", "http2", "k3s", "s3", "utf8", "es2022", "sigV4", "SignatureV4", "escapeMarkdownV2", "recaptchaV3", "listObjectsV2", "isV8Isolate", "getV8Heap", "TLSv1_2_method", "Vector3D", "VerifiedMarker"])
})

test("files and folders", () => {
  judged((path) => versionedPathPart(path) !== null,
    ["src/brain/prices-v2.ts", "src/settings-lab.v2.package.ts", "src/app/api/v1/route.ts", "src/v2/index.ts", "src/home-v2/page.tsx", "src/components/CardV2/index.tsx", "src/plans_v3.ts"],
    ["src/ip-v4.ts", "src/uuid-v7.ts", "src/uuidv7.ts", "src/sig-v4.signer.ts", "src/s3.client.ts", "src/k3s.ts", "src/oauth2/token.ts", "src/es2022.d.ts", "src/v8.ts", "src/release-v1.0.0.ts", "db/migrations/20261209_plan-keys-v3/up.ts", "node_modules/x/v2/index.js"])
})

test("media keys", () => {
  judged(mediaKeyHasVersion,
    ["customers-v2.png", "brand/logo.v2.svg", "films/intro_v3.mp4"],
    ["customers.png", "https://cdn.vendor.com/logo-v2.png", "vendor/v2/logo.svg", "v2 of logo.png", "node-v20.11.1.png", "report-v2.txt"])
})

test("declared names", () => {
  judged(declaredNameHasVersion,
    ["order.paid.v2", "emails-v2", "user:v2:*", "card.v1", "internal/agent-log/v1", "/prices-v2"],
    ["https://api.vendor.com/v2/x", "graph.facebook.com/v19/me", "@scope/pkg-v2", "traefik:v3.1", "1.2.3", "v1.2.3", "ipv4", "sha256:*", "uuid-v4", "x-signature-v2", "s3", "oauth2", "node:v8", "a sentence about v2"])
})

test("the version of a declared vendor is the vendor's", () => {
  const vendors = ["sepay", "google-drive"]
  const left = (value: string): string => withoutVendorVersions(value, vendors)
  judged((name) => identifierHasVersion(left(name)),
    ["billingV2", "nsepayV2Account", "sepayBillingV2"],
    ["sepayV2Account", "SepayV2AccountPolicy", "getSepayV2", "SEPAY_V2_KEY", "googleDriveV3Files"])
  judged((path) => versionedPathPart(left(path)) !== null,
    ["src/billing-v2.policy.ts", "src/sepay/billing-v2.ts", "src/v2/sepay.ts"],
    ["src/sepay-v2-account.policy.ts", "src/sepay.v2.ts", "src/sepay/v2/account.ts"])
  assert.equal(withoutVendorVersions("sepayV2", []), "sepayV2")
})

test("what declares a name", () => {
  assert.ok(namesDeclare(["ORDER_PAID_EVENT"], "a.v2"))
  assert.ok(namesDeclare(["orderPaid", "Events"], "a.v2"))
  assert.ok(namesDeclare(["cacheKeyOf"], "a.v2"))
  assert.ok(namesDeclare(["CARD_KEY"], "a.v2"))
  assert.ok(!namesDeclare(["AGODA_MESSAGING"], "a.v2"))
  assert.ok(!namesDeclare(["TOKEN_PATH"], "a.v2"))
  assert.ok(!namesDeclare(["model", "JOBS"], "a.v2"))
  assert.ok(!namesDeclare(["apiKeyUrl"], "a.v2"))
  assert.ok(!namesDeclare(["monkey"], "a.v2"))
  assert.ok(!namesDeclare(["CALENDAR_EVENTS"], "/calendar/v3/events"))
  assert.ok(!namesDeclare(["SHOP_ROUTES"], "o/oauth2/v2/auth"))
  assert.ok(!namesDeclare(["eventPattern"], "a.v2"))
  assert.ok(calleeDeclares("Controller", true))
  assert.ok(calleeDeclares("emit", false))
  assert.ok(calleeDeclares("defineEvent", false))
  assert.ok(!calleeDeclares("get", false))
  assert.ok(!calleeDeclares("call", false))
})

test("the front-end canon holds the same detector", () => {
  const read = (canon: string): string => readFileSync(join(import.meta.dirname, "..", "..", "..", canon, "src", "lib", "version-name.ts"), "utf8").replaceAll("\r\n", "\n")
  assert.equal(read("eslint-canon-fe"), read("eslint-canon-be"))
})
