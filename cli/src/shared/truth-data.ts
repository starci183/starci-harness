import { z } from "zod"

/** The form of a truth of contexts/ whose answer code reads: `{ ask, data }`. It yields `data` alone, in the shape of its reader. */
export const truthData = <T>(data: z.ZodType<T>): z.ZodType<T> => z.object({ data }).transform((truth) => truth.data)
