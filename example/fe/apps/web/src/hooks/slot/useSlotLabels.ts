import { useTranslations } from "next-intl"
import type { SlotLabels } from "@/modules/types"

/** Resolves shared status copy once and leaves the empty sentence to the region. */
export const useSlotLabels = (): ((empty: string) => SlotLabels) => {
    const t = useTranslations("status")
    return (empty: string): SlotLabels => ({ empty, forbidden: t("forbidden"), error: t("error"), retry: t("retry") })
}
