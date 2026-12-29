import type { TransformFnParams } from "class-transformer"
import { ValidateBy, buildMessage, type ValidationOptions } from "class-validator"

/** Trims incoming text before validation and preserves nonstrings so their validators can refuse them. */
export const trimString = ({ value }: TransformFnParams): unknown => (typeof value === "string" ? value.trim() : value)

/**
 * Bounds a free-form JSON value by the byte length of its JSON text. A free-form object carries `@IsObject()` beside it:
 * a nested validation on a type with no class would make the validation pipe refuse every filled object.
 */
export const MaxJsonBytes = (bytes: number, options?: ValidationOptions): PropertyDecorator =>
    ValidateBy(
        {
            name: "maxJsonBytes",
            constraints: [bytes],
            validator: {
                validate: (value: unknown): boolean => Buffer.byteLength(JSON.stringify(value) ?? "", "utf8") <= bytes,
                defaultMessage: buildMessage(
                    (prefix) => `${prefix}$property must be at most $constraint1 bytes of JSON`,
                    options,
                ),
            },
        },
        options,
    )
