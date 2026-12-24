import type { TabRows } from "../PageToolbar/index.js"
import type { PageHeaderTabs } from "./index.js"

/**
 * Whether `tabs` is the tuple (an array) rather than the one-row object. In a module without `"use client"` because `Page` calls it on the server, where
 * an export of the header's client module is only a reference.
 */
export const isTabTuple = (tabs: PageHeaderTabs | TabRows): tabs is TabRows => Array.isArray(tabs)
