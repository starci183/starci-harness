/** Specs of `text-input-bounded`: a text of an input class with a length passes, one of any length is refused. */
import test from "node:test"
import { at, plainTester } from "../../fixtures/tester.ts"
import { textInputBounded } from "./text-input.ts"

const REQUEST = at("src/features/api/order/transport/http/dto/order.request.ts")
const SERVICE = at("src/modules/domain/order/order.service.ts")
const IMPORTS = 'import { ArrayMaxSize, IsIn, IsOptional, IsString, IsUUID, Matches, MaxLength } from "class-validator"\nimport { Field, InputType } from "@nestjs/graphql"\nimport { IsOrderCode } from "@modules/platform/validation"\n'
const withMember = (member: string, decorator = "") => `${IMPORTS}${decorator} class OrderRequest { ${member} }`

test("text-input-bounded: a text a door takes in says how long it may be", () => {
    plainTester().run("text-input-bounded", textInputBounded, {
        valid: [
            { filename: REQUEST, code: withMember("@IsString() @MaxLength(120) readonly name!: string") },
            { filename: REQUEST, code: withMember("@IsOptional() @IsString({ each: true }) @MaxLength(40, { each: true }) tags?: ReadonlyArray<string>") },
            { filename: REQUEST, code: withMember("@IsUUID() id!: string") },
            { filename: REQUEST, code: withMember('@IsIn(["a", "b"]) kind!: string') },
            { filename: REQUEST, code: withMember("@Matches(/^[a-z+]{1,40}$/) code!: string") },
            { filename: REQUEST, code: withMember("@Matches(CODE) code!: string") },
            { filename: REQUEST, code: withMember("@IsOrderCode() code!: string") },
            { filename: REQUEST, code: withMember("@IsInt() count!: number; static readonly label: string") },
            // no input class: nobody outside hands it in
            { filename: SERVICE, code: withMember("name!: string") },
        ],
        invalid: [
            { filename: REQUEST, code: withMember("@IsString() readonly name!: string"), errors: [{ messageId: "bound", data: { name: "name", each: "" } }] },
            { filename: REQUEST, code: withMember("@Field() @IsOptional() name?: string | null"), errors: [{ messageId: "bound" }] },
            { filename: REQUEST, code: withMember("@IsString() name!: OrderName"), errors: [{ messageId: "bound" }] },
            { filename: REQUEST, code: withMember("@ArrayMaxSize(10) @IsString({ each: true }) tags!: readonly string[]"), errors: [{ messageId: "bound", data: { name: "tags", each: ", { each: true }" } }] },
            { filename: REQUEST, code: withMember("@Matches(/^[a-z]+$/) code!: string"), errors: [{ messageId: "bound" }] },
            { filename: REQUEST, code: withMember("@Matches(/[a-z]/) code!: string"), errors: [{ messageId: "bound" }] },
            { filename: SERVICE, code: withMember("@Field() name!: string", "@InputType()"), errors: [{ messageId: "bound" }] },
        ],
    })
})
