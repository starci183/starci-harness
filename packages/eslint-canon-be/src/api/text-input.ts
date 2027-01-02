/**
 * `text-input-bounded`: every text a door takes in states how long it may be, at the property of its input class: `@MaxLength(120)`, and for a list of
 * texts `@MaxLength(120, { each: true })`. The other right ways, one limit of the whole request or a check in the service, are not ours: the first lets a
 * name be as long as a document, the second is met after the text has travelled.
 *
 * An input class lies in a `dto/` folder in a file named `*.input.ts`, `*.args.ts` or `*.request.ts`, or is decorated `@InputType` or `@ArgsType`. A
 * property is a text when it is written `string` or carries `@IsString`. A decorator that allows only values of a known length (`@IsUUID`, `@IsIn`, a
 * `@Matches` whose pattern ends) is a bound too.
 *
 * WHAT IT LETS THROUGH: a property with a decorator of the app's own, and a `@Matches` whose pattern comes from another place, since this file does not
 * say what they hold; how many texts a list may have; and a schema of zod.
 */
import { hfsOf } from "../lib/hfs.ts"
import { originOf } from "../lib/names.ts"
import { isSpecFile } from "../lib/path.ts"
import type { TSESTree } from "@typescript-eslint/utils"
import type { Context, Node, Recommended, RuleModule, Rules } from "../lib/rule.ts"

const INPUT_FILE = /(?:^|\/)dto\/(?:.+\/)?[^/]+\.(?:input|args|request)\.ts$/
const INPUT_DECORATORS = new Set(["InputType", "ArgsType"])
const LISTS = new Set(["Array", "ReadonlyArray"])

/** Packages whose property decorators say nothing of a length, but for those of `BOUNDS`. */
const KNOWN_PACKAGES = /^(?:class-validator|class-transformer|@nestjs\/.+)$/

/** The decorators of `class-validator` that leave a text no longer than they say. */
const BOUNDS = new Set(["MaxLength", "Length", "IsIn", "IsEnum", "Equals", "IsUUID", "IsEmail", "IsUrl", "IsMongoId", "IsISO4217CurrencyCode", "IsISO31661Alpha2", "IsISO31661Alpha3", "IsHexColor", "IsBooleanString", "IsMilitaryTime", "IsHash"])

/** Whether a pattern ends: it holds the whole text, and repeats nothing without an upper end. */
const isFinite = (source: string): boolean => {
    const plain = source.replace(/\\./g, "x").replace(/\[[^\]]*\]/g, "x")
    return plain.startsWith("^") && plain.endsWith("$") && !/[+*]|\{\d+,\}/.test(plain)
}

/** Whether a decorator bounds the text it stands on, or is one this file does not know. */
const isBound = (context: Context, decorator: TSESTree.Decorator): boolean => {
    const call = decorator.expression.type === "CallExpression" ? decorator.expression : null
    const origin = originOf(context, call?.callee ?? decorator.expression)
    if (origin?.kind !== "import" || !KNOWN_PACKAGES.test(origin.from ?? "")) return true
    if (origin.from !== "class-validator") return false
    if (origin.name !== "Matches") return BOUNDS.has(origin.name)
    const pattern = call?.arguments[0]
    return pattern === undefined || pattern.type !== "Literal" || !("regex" in pattern) || isFinite(pattern.regex.pattern)
}

/** Whether a type is written as a text or a list of texts. */
const isText = (type: TSESTree.TypeNode | undefined): boolean => {
    switch (type?.type) {
        case "TSStringKeyword": return true
        case "TSArrayType": return isText(type.elementType)
        case "TSTypeOperator": return isText(type.typeAnnotation)
        case "TSUnionType": return type.types.some(isText)
        case "TSTypeReference": return type.typeName.type === "Identifier" && LISTS.has(type.typeName.name) && (type.typeArguments?.params.some(isText) ?? false)
        default: return false
    }
}

/** The name of the package's decorator a decorator is; null for one of another place. */
const nameFrom = (context: Context, decorator: TSESTree.Decorator, from: string): string | null => {
    const origin = originOf(context, decorator.expression.type === "CallExpression" ? decorator.expression.callee : decorator.expression)
    return origin?.kind === "import" && origin.from === from ? origin.name : null
}

const isInputClass = (context: Context, node: Node | undefined): boolean =>
    (node?.type === "ClassDeclaration" || node?.type === "ClassExpression") && node.decorators.some((decorator) => INPUT_DECORATORS.has(nameFrom(context, decorator, "@nestjs/graphql") ?? ""))

/** A text a door takes in is bounded. */
export const textInputBounded: RuleModule = {
    meta: {
        type: "problem",
        docs: { description: "A text of an input class carries `@MaxLength`." },
        schema: [],
        messages: {
            bound: "`{{name}}` takes a text of any length. Say how long it may be: `@MaxLength(<n>{{each}})`.",
        },
    },
    create(context) {
        if (isSpecFile(context.filename)) return {}
        const isInputFile = INPUT_FILE.test(hfsOf(context).relative(context.filename))
        return {
            PropertyDefinition(node) {
                if (node.static || !(isInputFile || isInputClass(context, node.parent.parent))) return
                const type = node.typeAnnotation?.typeAnnotation
                const isString = node.decorators.some((decorator) => nameFrom(context, decorator, "class-validator") === "IsString")
                if (!(isString || isText(type)) || node.decorators.some((decorator) => isBound(context, decorator))) return
                const name = node.key.type === "Identifier" ? node.key.name : context.sourceCode.getText(node.key)
                const isList = type !== undefined && context.sourceCode.getText(type).match(/\[\]|Array</) !== null
                context.report({ node, messageId: "bound", data: { name, each: isList ? ", { each: true }" : "" } })
            },
        }
    },
}

/** The rules of this file, by name. */
export const rules = { "text-input-bounded": textInputBounded } satisfies Rules
/** On at error. */
export const recommended: Recommended = { "starci-be/text-input-bounded": "error" }
