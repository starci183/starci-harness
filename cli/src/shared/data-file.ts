import { z } from "zod"

/** The form of a data file of the harness that code reads: `data` beside the words that explain it. It yields `data` alone, in the shape of its reader. */
export const dataFile = <T>(data: z.ZodType<T>): z.ZodType<T> => z.object({ data }).transform((file) => file.data)
