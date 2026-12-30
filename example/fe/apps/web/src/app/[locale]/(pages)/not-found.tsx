import { AppNotFoundPage } from "@/features/pages/AppNotFoundPage"

/** The pages group's not-found boundary slot: the same page as the locale's, so no group falls through to another look (`fe-state-page-not-shared`). */
const NotFound = () => <AppNotFoundPage />

export default NotFound
