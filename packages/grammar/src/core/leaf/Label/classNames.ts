import { cn } from "@heroui/react"

/**
 * Identifies surface label copy. The scale that recedes when the owner is nested is SHIPPED by
 * `.starci-core-label[data-grammar-label-depth]` in `src/common/styles.css`, read from the
 * attribute the component already emits.
 */
export const getLabelClassName = () => cn("starci-core-label") ?? "starci-core-label"
