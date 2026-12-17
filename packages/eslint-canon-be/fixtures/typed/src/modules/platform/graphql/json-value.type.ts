import { GraphQLScalarType } from "graphql"

/** Any JSON value (fixture): one scalar on the wire, whatever the value's shape. */
export const GraphqlJsonValue: GraphQLScalarType<unknown, unknown> = new GraphQLScalarType<unknown, unknown>({ name: "JSONValue" })

/** A JSON object (fixture). */
export const GraphqlJson: GraphQLScalarType<object, object> = new GraphQLScalarType<object, object>({ name: "JSON" })

/** Not a scalar: a plain value declared by the same capability (fixture). */
export const GRAPHQL_DEPTH = 10

/** Bounds the byte length of a JSON value's text (fixture: a class-validator constraint in the app). */
export declare function MaxJsonBytes(bytes: number): PropertyDecorator
