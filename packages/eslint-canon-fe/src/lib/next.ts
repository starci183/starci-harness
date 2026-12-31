/** The exports Next.js reads by name from a route segment file: a naming rule never asks an author to spell one otherwise. */
export const NEXT_RESERVED_EXPORTS: ReadonlySet<string> = new Set([
  "dynamic", "dynamicParams", "fetchCache", "generateMetadata", "generateStaticParams", "generateViewport",
  "maxDuration", "metadata", "preferredRegion", "revalidate", "runtime", "viewport",
])
