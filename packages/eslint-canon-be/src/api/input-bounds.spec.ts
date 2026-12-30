/**
 * Twin tests for the input-bounds rules (`be-input-bounded`).
 *
 *   node --test src/api/input-bounds.spec.ts
 *
 * The bound a property owes comes from its TYPE (string, enum, array, nested object), so the cases rename fields freely.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { at, typedTester } from "../../fixtures/typed/tester.ts"
import { authDoorStrictRateTier, inputBounded, noOffsetPagination, rules } from "./input-bounds.ts"

const tester = typedTester()
const REQUEST = at("src/features/api/plan/transport/http/dto/create-plan.request.ts")
const INPUT = at("src/features/api/plan/transport/graphql/dto/create-plan.input.ts")
const ARGS = at("src/features/api/plan/transport/graphql/dto/list-plans.args.ts")
const SERVICE = at("src/modules/domain/plan/plan.service.ts")
const SPEC = at("src/features/api/plan/transport/http/dto/create-plan.request.spec.ts")

const IMPORTS =
    "import { ArrayMaxSize, IsArray, IsBoolean, IsEnum, IsIn, IsInt, IsOptional, IsString, IsUUID, MaxLength, Min, ValidateNested } from 'class-validator'\nimport { Type } from 'class-transformer'\nenum Tier { Free = 'free', Paid = 'paid' }\nclass Address { @IsString() @MaxLength(80) street!: string }\n"

test("every rule this law declares is exported under its published name", () => {
    for (const [name, rule] of Object.entries(rules)) assert.ok(rule && rule.meta && rule.create, `${name} is not a rule`)
    assert.equal("dto-needs-validator" in rules, false, "dto-needs-validator is merged into input-bounded")
})

test("`be-input-bounded`: every property of an input class is validated and bounded by its type", () => {
    assert.doesNotThrow(() => {
        tester.run("input-bounded", inputBounded, {
            valid: [
                { filename: REQUEST, code: `${IMPORTS}export class CreatePlanRequest { @IsString() @MaxLength(80) name!: string }` },
                { filename: REQUEST, code: `${IMPORTS}export class CreatePlanRequest { @IsOptional() @IsInt() @Min(0) count?: number }` },
                { filename: REQUEST, code: `${IMPORTS}export class CreatePlanRequest { @IsBoolean() flag!: boolean }` },
                { filename: REQUEST, code: `${IMPORTS}export class CreatePlanRequest { @IsEnum(Tier) tier!: Tier }` },
                { filename: REQUEST, code: `${IMPORTS}export class CreatePlanRequest { @IsOptional() @IsEnum(Tier) tier?: Tier }` },
                { filename: REQUEST, code: `${IMPORTS}export class CreatePlanRequest { @IsArray() @ArrayMaxSize(10) ids!: Array<number> }` },
                { filename: REQUEST, code: `${IMPORTS}export class CreatePlanRequest { @ValidateNested() @Type(() => Address) address!: Address }` },
                // a closed set of literals is bounded by its membership validator, no length bound is owed
                { filename: REQUEST, code: `${IMPORTS}export class CreatePlanRequest { @IsIn(["paid", "failed"]) status!: "paid" | "failed" }` },
                // a validator imported under an alias still counts
                { filename: REQUEST, code: "import { IsString as Str, MaxLength as Max } from 'class-validator'\nexport class CreatePlanRequest { @Str() @Max(5) name!: string }" },
                // a GraphQL input or args class in a dto folder
                { filename: INPUT, code: `${IMPORTS}export class CreatePlanInput { @IsUUID() @MaxLength(36) planId!: string }` },
                { filename: ARGS, code: `${IMPORTS}export class ListPlansArgs { @IsInt() @Min(1) first!: number }` },
                // a class decorated as an input, in any file
                { filename: SERVICE, code: `${IMPORTS}@InputType()\nexport class PlanInput { @Field() @IsUUID() @MaxLength(36) planId!: string }` },
                // a response type is not input
                { filename: at("src/features/api/plan/transport/http/dto/plan.response.ts"), code: "export class PlanResponse { name!: string }" },
                { filename: SERVICE, code: "@ObjectType()\nexport class PlanType { @Field() name!: string }" },
                // an ordinary class is not input
                { filename: SERVICE, code: "export class PlanService { private name!: string }" },
                // a file that is not an input file of a transport dto folder is not judged
                { filename: SPEC, code: "export class CreatePlanRequest { name!: string }" },
            ],
            invalid: [
                { filename: REQUEST, code: "export class CreatePlanRequest { name!: string }", errors: [{ messageId: "missing" }] },
                // a decorator that is not from class-validator does not count
                { filename: REQUEST, code: "export class CreatePlanRequest { @Field() @Type(() => String) name!: string }", errors: [{ messageId: "missing" }] },
                { filename: REQUEST, code: `${IMPORTS}export class CreatePlanRequest { @IsString() name!: string }`, errors: [{ messageId: "string" }] },
                // the type decides, not the field name: `title`, `code` and `description` all owe a bound
                { filename: REQUEST, code: `${IMPORTS}export class CreatePlanRequest { @IsString() title!: string; @IsString() code!: string; @IsString() description!: string }`, errors: [{ messageId: "string" }, { messageId: "string" }, { messageId: "string" }] },
                { filename: REQUEST, code: `${IMPORTS}export class CreatePlanRequest { @IsOptional() @IsString() name?: string }`, errors: [{ messageId: "string" }] },
                // membership bounds a literal set only: a free string with @IsIn, or a literal set with only @IsString, stays open
                { filename: REQUEST, code: `${IMPORTS}export class CreatePlanRequest { @IsIn(["a", "b"]) name!: string }`, errors: [{ messageId: "string" }] },
                { filename: REQUEST, code: `${IMPORTS}export class CreatePlanRequest { @IsString() status!: "paid" | "failed" }`, errors: [{ messageId: "string" }] },
                { filename: REQUEST, code: `${IMPORTS}export class CreatePlanRequest { @IsString() @MaxLength(5) tier!: Tier }`, errors: [{ messageId: "enum" }] },
                { filename: REQUEST, code: `${IMPORTS}export class CreatePlanRequest { @IsArray() ids!: Array<number> }`, errors: [{ messageId: "array" }] },
                { filename: REQUEST, code: `${IMPORTS}export class CreatePlanRequest { @IsArray() ids!: ReadonlyArray<string> }`, errors: [{ messageId: "array" }] },
                { filename: REQUEST, code: `${IMPORTS}export class CreatePlanRequest { @ValidateNested() address!: Address }`, errors: [{ messageId: "nested" }] },
                { filename: REQUEST, code: `${IMPORTS}export class CreatePlanRequest { @Type(() => Address) address!: Address }`, errors: [{ messageId: "missing" }] },
                { filename: INPUT, code: "export class CreatePlanInput { planId!: string }", errors: [{ messageId: "missing" }] },
                { filename: ARGS, code: "export class ListPlansArgs { first!: number }", errors: [{ messageId: "missing" }] },
                { filename: SERVICE, code: "@InputType()\nexport class PlanInput { @Field() planId!: string }", errors: [{ messageId: "missing" }] },
            ],
        })
    })
})

const JSON_FIELDS = [
    "import { Field, InputType } from '@nestjs/graphql'",
    "import { ArrayMaxSize, IsObject, IsOptional, ValidateNested } from 'class-validator'",
    "import { Type } from 'class-transformer'",
    "import { GRAPHQL_DEPTH, GraphqlJson, GraphqlJsonValue, MaxJsonBytes } from '@modules/platform/graphql'",
    "type JsonValue = string | number | boolean | null | ReadonlyArray<JsonValue> | { readonly [key: string]: JsonValue }",
    "",
].join("\n")
const WRITE = at("src/features/api/studio/transport/graphql/dto/write-studio-field.input.ts")

test("`be-input-bounded`: a JSON scalar field is bounded by the byte size of its value, never left unbounded", () => {
    assert.doesNotThrow(() => {
        tester.run("input-bounded", inputBounded, {
            valid: [
                // any JSON value: the byte bound of platform/graphql holds it
                { filename: WRITE, code: `${JSON_FIELDS}@InputType() export class W { @Field(() => GraphqlJsonValue, { nullable: true }) @IsOptional() @MaxJsonBytes(65536) value: JsonValue | null = null }` },
                // the byte bound is itself the validator
                { filename: WRITE, code: `${JSON_FIELDS}@InputType() export class W { @Field(() => GraphqlJsonValue) @MaxJsonBytes(1024) value!: JsonValue }` },
                // a free-form JSON object: held as an object, bounded by its bytes
                { filename: WRITE, code: `${JSON_FIELDS}@InputType() export class W { @Field(() => GraphqlJson) @IsObject() @MaxJsonBytes(4096) row!: object }` },
                { filename: WRITE, code: `${JSON_FIELDS}@InputType() export class W { @Field(() => GraphqlJson) @IsObject() @MaxJsonBytes(4096) row!: { readonly name: string } }` },
            ],
            invalid: [
                // unbounded: a list-shaped JSON value with no bound at all
                { filename: WRITE, code: `${JSON_FIELDS}@InputType() export class W { @Field(() => GraphqlJsonValue, { nullable: true }) @IsOptional() value: JsonValue | null = null }`, errors: [{ messageId: "json", data: { name: "value", scalar: "GraphqlJsonValue" } }] },
                // a collection bound on a scalar is what the emitter refuses: it does not count
                { filename: WRITE, code: `${JSON_FIELDS}@InputType() export class W { @Field(() => GraphqlJsonValue, { nullable: true }) @IsOptional() @ArrayMaxSize(200) value: JsonValue | null = null }`, errors: [{ messageId: "json" }] },
                // a bound that is not a positive integer literal holds nothing
                { filename: WRITE, code: `${JSON_FIELDS}@InputType() export class W { @Field(() => GraphqlJsonValue, { nullable: true }) @IsOptional() @MaxJsonBytes(0) value: JsonValue | null = null }`, errors: [{ messageId: "json" }] },
                { filename: WRITE, code: `${JSON_FIELDS}declare const size: number\n@InputType() export class W { @Field(() => GraphqlJsonValue, { nullable: true }) @IsOptional() @MaxJsonBytes(size) value: JsonValue | null = null }`, errors: [{ messageId: "json" }] },
                // a same-named local decorator is not the capability's bound
                { filename: WRITE, code: `${JSON_FIELDS.replace(", MaxJsonBytes }", " }")}const MaxJsonBytes = (_bytes: number): PropertyDecorator => () => undefined\n@InputType() export class W { @Field(() => GraphqlJsonValue, { nullable: true }) @IsOptional() @MaxJsonBytes(1024) value: JsonValue | null = null }`, errors: [{ messageId: "json" }] },
                // a JSON object with no bound at all
                { filename: WRITE, code: `${JSON_FIELDS}@InputType() export class W { @Field(() => GraphqlJson) @IsOptional() row!: { readonly name: string } }`, errors: [{ messageId: "freeForm" }] },
                // the nested pair on `Object` makes the validation pipe refuse every filled object
                { filename: WRITE, code: `${JSON_FIELDS}@InputType() export class W { @Field(() => GraphqlJson) @ValidateNested() @Type(() => Object) row!: object }`, errors: [{ messageId: "freeForm" }] },
                { filename: WRITE, code: `${JSON_FIELDS}@InputType() export class W { @Field(() => GraphqlJson) @IsObject() @MaxJsonBytes(64) @ValidateNested() @Type(() => Object) row!: object }`, errors: [{ messageId: "freeForm" }] },
                // the byte bound alone does not say it is an object
                { filename: WRITE, code: `${JSON_FIELDS}@InputType() export class W { @Field(() => GraphqlJson) @MaxJsonBytes(4096) row!: object }`, errors: [{ messageId: "freeForm" }] },
                // a value of platform/graphql that is not a scalar is no JSON field: the array still owes @ArrayMaxSize
                { filename: WRITE, code: `${JSON_FIELDS}@InputType() export class W { @Field(() => GRAPHQL_DEPTH) @IsOptional() ids!: Array<string> }`, errors: [{ messageId: "array" }] },
            ],
        })
    })
})

const OPEN = `${IMPORTS}import { IsObject } from 'class-validator'\nimport { MaxJsonBytes } from '@modules/platform/graphql'\ntype Json = string | number | null | ReadonlyArray<Json> | { readonly [key: string]: Json }\n`

test("`be-input-bounded`: a free-form object is held by @IsObject and its byte size; the nested pair counts only for a class with validated properties", () => {
    assert.doesNotThrow(() => {
        tester.run("input-bounded", inputBounded, {
            valid: [
                { filename: REQUEST, code: `${OPEN}export class R { @IsObject() @MaxJsonBytes(4096) data!: Record<string, unknown> }` },
                { filename: REQUEST, code: `${OPEN}export class R { @IsOptional() @IsObject() @MaxJsonBytes(4096) data: Record<string, unknown> | null = null }` },
                { filename: REQUEST, code: `${OPEN}export class R { @IsArray() @ArrayMaxSize(5) @IsObject({ each: true }) @MaxJsonBytes(4096) rows!: Array<Record<string, unknown>> }` },
                // a JSON value may be a list or a scalar: the byte bound alone holds it
                { filename: REQUEST, code: `${OPEN}export class R { @MaxJsonBytes(4096) value!: Json }` },
                // the class the pair names is what validates, whatever the property is typed as
                { filename: REQUEST, code: `${OPEN}interface Place { street: string }\nexport class R { @ValidateNested() @Type(() => Address) place!: Place }` },
                { filename: REQUEST, code: `${OPEN}class Home extends Address {}\nexport class R { @ValidateNested() @Type(() => Home) home!: Home }` },
                { filename: REQUEST, code: `${OPEN}export class R { @IsArray() @ArrayMaxSize(5) @ValidateNested({ each: true }) @Type(() => Address) places!: Array<Address> }` },
            ],
            invalid: [
                { filename: REQUEST, code: `${OPEN}export class R { @ValidateNested() @Type(() => Object) data!: Record<string, unknown> }`, errors: [{ messageId: "freeForm" }] },
                // an http request with no GraphQL field owes the same
                { filename: REQUEST, code: `${OPEN}export class R { @IsObject() data!: Record<string, unknown> }`, errors: [{ messageId: "freeForm" }] },
                { filename: REQUEST, code: `${OPEN}export class R { @IsOptional() data?: object }`, errors: [{ messageId: "freeForm" }] },
                { filename: REQUEST, code: `${OPEN}interface Place { street: string }\nexport class R { @ValidateNested() @Type(() => Place) place!: Place }`, errors: [{ messageId: "freeForm" }] },
                { filename: REQUEST, code: `${OPEN}export class R { @IsArray() @ArrayMaxSize(5) rows!: Array<Record<string, unknown>> }`, errors: [{ messageId: "freeFormList" }] },
                { filename: REQUEST, code: `${OPEN}export class R { @IsArray() @ArrayMaxSize(5) @ValidateNested({ each: true }) @Type(() => Object) rows!: Array<object> }`, errors: [{ messageId: "freeFormList" }] },
                { filename: REQUEST, code: `${OPEN}export class R { @IsOptional() value: Json = null }`, errors: [{ messageId: "jsonValue" }] },
                // a class with no validated property knows no key either
                { filename: REQUEST, code: `${OPEN}class Bare { a!: string }\nexport class R { @ValidateNested() @Type(() => Bare) bare!: Bare }`, errors: [{ messageId: "missing" }, { messageId: "nested" }] },
                { filename: REQUEST, code: `${OPEN}export class R { @ValidateNested() @Type(() => Object) address!: Address }`, errors: [{ messageId: "nested" }] },
            ],
        })
    })
})

const EM = "import { EntityManager } from 'typeorm'\nclass Plan {}\ndeclare const em: EntityManager\ndeclare const renamed: EntityManager\ndeclare const other: { find(e: unknown, o?: object): void }\ndeclare function sql(s: TemplateStringsArray, ...v: Array<unknown>): unknown\n"

test("`be-input-bounded`: reads page by cursor, never by offset", () => {
    assert.doesNotThrow(() => {
        tester.run("no-offset-pagination", noOffsetPagination, {
            valid: [
                { filename: SERVICE, code: `${EM}em.find(Plan, { take: 10 })` },
                { filename: SERVICE, code: `${EM}em.query('SELECT id FROM plan WHERE id > $1 ORDER BY id LIMIT $2', [1, 10])` },
                { filename: SERVICE, code: `${EM}sql\`SELECT id FROM plan WHERE id > \${1} ORDER BY id LIMIT 10\`` },
                // a receiver that is not a typeorm EntityManager is not judged, whatever it is called
                { filename: SERVICE, code: `${EM}other.find(Plan, { skip: 5 })` },
                // "offset" as a word inside a comment of ordinary code is not SQL
                { filename: SERVICE, code: "const offsetDays = 3\nexport const x = { offsetDays }" },
                { filename: REQUEST, code: "export class CreatePlanRequest { name!: string }" },
                // a page field outside a transport dto is not a request field
                { filename: SERVICE, code: "export class Window { page!: number }" },
            ],
            invalid: [
                { filename: SERVICE, code: `${EM}em.find(Plan, { skip: 5, take: 10 })`, errors: [{ messageId: "option" }] },
                { filename: SERVICE, code: `${EM}em.find(Plan, { offset: 5 })`, errors: [{ messageId: "option" }] },
                // a renamed receiver is still an EntityManager
                { filename: SERVICE, code: `${EM}renamed.find(Plan, { skip: 5 })`, errors: [{ messageId: "option" }] },
                // options built elsewhere are judged by their type
                { filename: SERVICE, code: `${EM}const options = { skip: 5 }\nem.find(Plan, options)`, errors: [{ messageId: "option" }] },
                // a transaction manager is an EntityManager
                { filename: SERVICE, code: `${EM}em.transaction(async (manager) => manager.find(Plan, { skip: 1 }))`, errors: [{ messageId: "option" }] },
                { filename: SERVICE, code: `${EM}sql\`SELECT id FROM plan ORDER BY id LIMIT 10 OFFSET \${5}\``, errors: [{ messageId: "sql" }] },
                { filename: SERVICE, code: `${EM}em.query('SELECT id FROM plan LIMIT 10 offset 5')`, errors: [{ messageId: "sql" }] },
                { filename: REQUEST, code: "export class ListPlansRequest { page!: number }", errors: [{ messageId: "field" }] },
                { filename: ARGS, code: "export class ListPlansArgs { pageNumber!: number; offset!: number }", errors: [{ messageId: "field" }, { messageId: "field" }] },
                // a spec is not exempt
                { filename: at("src/modules/domain/plan/plan.service.spec.ts"), code: `${EM}em.find(Plan, { skip: 1 })`, errors: [{ messageId: "option" }] },
            ],
        })
    })
})

const DOORS = [
    "import { Public, PublicReason } from \"@modules/domain/identity\"",
    "import { RateLimit, RateTier, Tier } from \"@modules/platform/http-security\"",
    "declare const Throttle: (tier: Tier) => MethodDecorator",
    "",
].join("\n")
const RESOLVER = at("src/features/api/identity/transport/graphql/sign-in.resolver.ts")
const WEBHOOK = at("src/features/api/payment/transport/http/beta-pay-webhook.controller.ts")

test("`be-input-bounded`: a handshake or webhook door is on the strict rate-limit tier", () => {
    assert.doesNotThrow(() => {
        tester.run("auth-door-strict-rate-tier", authDoorStrictRateTier, {
            valid: [
                { filename: RESOLVER, code: `${DOORS}class R { @Public({ reason: PublicReason.AuthHandshake }) @RateLimit(RateTier.Strict) signIn() {} }` },
                { filename: WEBHOOK, code: `${DOORS}class C { @RateLimit(RateTier.Strict) @Public({ reason: PublicReason.SignedWebhook }) receive() {} }` },
                // the tier on the class covers its methods
                { filename: RESOLVER, code: `${DOORS}@RateLimit(RateTier.Strict) class R { @Public({ reason: PublicReason.AuthHandshake }) signIn() {} @Public({ reason: PublicReason.AuthHandshake }) signUp() {} }` },
                // a class opened for a handshake, strict on the class
                { filename: RESOLVER, code: `${DOORS}@Public({ reason: PublicReason.AuthHandshake }) @RateLimit(RateTier.Strict) class R { signIn() {} }` },
                // a health door and a closed door owe no strict tier
                { filename: RESOLVER, code: `${DOORS}class R { @Public({ reason: PublicReason.Health }) live() {} me() {} }` },
                // a string reason is public-needs-reason's finding, not this one's
                { filename: RESOLVER, code: `${DOORS}class R { @Public({ reason: 'auth-handshake' }) signIn() {} }` },
                // a pod-bearer door is exempt from the strict tier: it sits on the per-identity tier, on the method or on its class
                { filename: WEBHOOK, code: `${DOORS}class C { @Public({ reason: PublicReason.PodBearer }) @RateLimit(RateTier.Account) execute() {} }` },
                { filename: WEBHOOK, code: `${DOORS}@RateLimit(RateTier.Account) class C { @Public({ reason: PublicReason.PodBearer }) execute() {} }` },
                { filename: WEBHOOK, code: `${DOORS}@Public({ reason: PublicReason.PodBearer }) @RateLimit(RateTier.Account) class C { execute() {} }` },
                // an anonymous asset stays on a per-address tier: the default (no tier), Default or Strict
                { filename: WEBHOOK, code: `${DOORS}@Public({ reason: PublicReason.PublicAsset }) class C { file() {} }` },
                { filename: WEBHOOK, code: `${DOORS}@Public({ reason: PublicReason.PublicAsset }) @RateLimit(RateTier.Default) class C { file() {} }` },
                { filename: WEBHOOK, code: `${DOORS}class C { @Public({ reason: PublicReason.PublicAsset }) @RateLimit(RateTier.Strict) file() {} }` },
            ],
            invalid: [
                { filename: RESOLVER, code: `${DOORS}class R { @Public({ reason: PublicReason.AuthHandshake }) signIn() {} }`, errors: [{ messageId: "strict", data: { reason: "AuthHandshake" } }] },
                { filename: WEBHOOK, code: `${DOORS}class C { @Public({ reason: PublicReason.SignedWebhook }) receive() {} }`, errors: [{ messageId: "strict", data: { reason: "SignedWebhook" } }] },
                // the default tier is not the strict tier
                { filename: RESOLVER, code: `${DOORS}class R { @Public({ reason: PublicReason.AuthHandshake }) @RateLimit(RateTier.Default) signIn() {} }`, errors: [{ messageId: "strict" }] },
                // a lookalike enum member named Strict is not RateTier.Strict of platform/http-security
                { filename: RESOLVER, code: `${DOORS}class R { @Public({ reason: PublicReason.AuthHandshake }) @Throttle(Tier.Strict) signIn() {} }`, errors: [{ messageId: "strict" }] },
                // strict on another method does not cover this one
                { filename: RESOLVER, code: `${DOORS}class R { @Public({ reason: PublicReason.AuthHandshake }) @RateLimit(RateTier.Strict) signIn() {} @Public({ reason: PublicReason.AuthHandshake }) signUp() {} }`, errors: [{ messageId: "strict" }] },
                // an opened class without the tier
                { filename: RESOLVER, code: `${DOORS}@Public({ reason: PublicReason.AuthHandshake }) class R { signIn() {} }`, errors: [{ messageId: "strict" }] },
                // exempt from the strict tier is not unlimited: a pod-bearer door with no per-identity rate limit fails
                { filename: WEBHOOK, code: `${DOORS}class C { @Public({ reason: PublicReason.PodBearer }) execute() {} }`, errors: [{ messageId: "identity", data: { reason: "PodBearer" } }] },
                // an anonymous asset on the per-identity tier is counted by nobody
                { filename: WEBHOOK, code: `${DOORS}@Public({ reason: PublicReason.PublicAsset }) @RateLimit(RateTier.Account) class C { file() {} }`, errors: [{ messageId: "address", data: { reason: "PublicAsset" } }] },
                { filename: WEBHOOK, code: `${DOORS}@RateLimit(RateTier.Account) class C { @Public({ reason: PublicReason.PublicAsset }) file() {} }`, errors: [{ messageId: "address", data: { reason: "PublicAsset" } }] },
                { filename: WEBHOOK, code: `${DOORS}@Public({ reason: PublicReason.PodBearer }) class C { execute() {} }`, errors: [{ messageId: "identity", data: { reason: "PodBearer" } }] },
                // the per-address tiers do not count per pod identity
                { filename: WEBHOOK, code: `${DOORS}class C { @Public({ reason: PublicReason.PodBearer }) @RateLimit(RateTier.Default) execute() {} }`, errors: [{ messageId: "identity" }] },
                { filename: WEBHOOK, code: `${DOORS}class C { @Public({ reason: PublicReason.PodBearer }) @RateLimit(RateTier.Strict) execute() {} }`, errors: [{ messageId: "identity" }] },
                // the per-identity tier on another method does not cover this one
                { filename: WEBHOOK, code: `${DOORS}class C { @RateLimit(RateTier.Account) other() {} @Public({ reason: PublicReason.PodBearer }) execute() {} }`, errors: [{ messageId: "identity" }] },
            ],
        })
    })
})
