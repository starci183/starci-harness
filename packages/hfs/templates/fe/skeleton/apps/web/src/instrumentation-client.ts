import { startBrowserMonitor } from "@starci/monitor/browser"
import { monitorConfig } from "@/modules/config"

/** Watches the page: errors nobody caught go to the tracker, when there is one. */
startBrowserMonitor(monitorConfig)
