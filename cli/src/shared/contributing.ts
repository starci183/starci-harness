/**
 * How the harness is changed stands in the root CONTRIBUTING.md. A policy file or a comment names one of its parts as
 * `CONTRIBUTING.md#<slug>`, the slug of a heading of that file.
 */

/** The slug of a heading, as the site that renders the file makes it. */
export const slugOf = (heading: string): string => heading.trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").replace(/\s/g, "-")
