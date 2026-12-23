import { heavyDefaults } from "../../shared/heavy/rules.js"
import { retentionDefaults } from "../../shared/state/history.js"

/** Built into the CLI. A private file can override any subset of its fields. */
export const resourceDefaults = {
    "retention.yaml": retentionDefaults,
    "heavy.yaml": heavyDefaults,
    "slots.yaml": {
        "schema": "starci/slots",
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
        },
        "kinds": {
            "npm": {
                "count": 3,
                "file": "_npm-slot-{n}.lock",
                "burst": {
                    "count": 1,
                    "minFreeMb": 10240
                },
                "warnMinutes": 30,
                "pollSeconds": 60,
                "heavy": "install"
            },
            "gate": {
                "count": 3,
                "file": "_gate-slot-{n}.lock",
                "warnMinutes": 120,
                "pollSeconds": 5
            },
            "shoot": {
                "count": 3,
                "file": "_shoot-slot-{n}.lock",
                "burst": {
                    "count": 3,
                    "minFreeMb": 10240
                },
                "minFreeMb": 6144,
                "warnMinutes": 30,
                "pollSeconds": 15
            },
            "stack": {
                "count": 1,
                "file": "_stack.lock",
                "warnMinutes": 45,
                "pollSeconds": 120
            }
        }
    }
} as const
