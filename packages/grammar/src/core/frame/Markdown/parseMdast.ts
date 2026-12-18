import { fromMarkdown } from "mdast-util-from-markdown"
import { gfmFromMarkdown } from "mdast-util-gfm"
import { gfm } from "micromark-extension-gfm"
import type { Root } from "mdast"

/**
 * Shared CommonMark + GitHub Flavored Markdown parser (tables, task lists, strikethrough, autolinks, footnotes).
 * Zero optional peer dependencies; safe in both server and client modules.
 */
export const parseMdast = (source: string): Root =>
    fromMarkdown(source, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] })
