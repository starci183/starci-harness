import { heavyDefaults } from "../../shared/heavy/rules.js"

/** Built into the CLI. A private file can override any subset of its fields. */
export const resourceDefaults = {
    "heavy.yaml": heavyDefaults,
    "lanes.yaml": {
        "schema": "starci/lanes",
        "root": null,
        "reap": {
            "graceMinutes": 10
        },
        "janitor": {
            "idleHours": 6,
            "touchedMinutes": 60,
            "dirs": [
                "node_modules",
                ".next",
                "dist",
                ".turbo"
            ],
            "docker": {
                "buildCacheHours": 72,
                "batch": 50
            }
        }
    }
} as const
