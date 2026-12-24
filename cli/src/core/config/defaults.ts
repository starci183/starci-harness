/** Built into the CLI. A private file can override any subset of its fields. */
export const resourceDefaults = {
    "retention.yaml": {
        "hostEvents": 50000,
        "slotEvents": 10000,
        "memoryProfiles": 10000
    },
    "resources.yaml": {
        "memoryLimitMb": 81920,
        "pageFraction": 0.25,
        "ramReserveMb": 16384,
        "pageBudgetMb": 16384,
        "commitFloorMb": 8192,
        "commitRampSeconds": 60,
        "sampleIntervalMs": 250,
        "diskFloorMb": 15360,
        "diskWarnMb": 51200,
        "probe": {
            "minFreeMb": 8192,
            "maxSeconds": 180,
            "margin": 1.5,
            "kinds": ["tsc", "eslint", "test"]
        }
    },
    "liveness.yaml": {
        "heavy": {
            "pollSeconds": 2,
            "timeoutMinutes": {
                "install": 15,
                "tsc": 10,
                "eslint": 10
            },
            "timeoutMinutesPer1000Files": {
                "eslint": 5
            },
            "testWorkers": "50%",
            "bootProofTimeoutSeconds": 300,
            "scannerCpuPercent": 50
        }
    },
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
    },
    "formula/heavy.yaml": {
        "bytesPerLine": 52,
        "workload": {
            "eslint": {
                "baseMb": 4096,
                "perFileMb": 0.75,
                "perKlocMb": 8
            },
            "tsc": {
                "baseMb": 3072,
                "perFileMb": 0.5,
                "perKlocMb": 6
            },
            "build": {
                "baseMb": 1536,
                "perFileMb": 0.25,
                "perKlocMb": 2
            },
            "appBuild": {
                "baseMb": 4096,
                "perFileMb": 0.25,
                "perKlocMb": 5
            },
            "install": {
                "baseMb": 1024,
                "perLockMiB": 128
            },
            "uat": {
                "baseMb": 4096
            }
        },
        "testRun": {
            "parentMb": 2048,
            "workerMb": 1536
        },
        "caps": {
            "tsc": {
                "capMb": 8192
            },
            "eslint": {
                "capMb": 8192
            },
            "build": {
                "capMb": 4096
            },
            "appBuild": {
                "capMb": 12288
            },
            "install": {
                "capMb": 3072
            },
            "uat": {
                "capMb": 4096
            }
        },
        "tools": {
            "helm": 1024,
            "terraform": 1024,
            "kubeconform": 1024,
            "shellcheck": 1024,
            "docker-compose-up": 4096
        },
        "plan": {
            "parent": {
                "baseMb": 1024,
                "perRecordMb": 3,
                "perFileMb": 0.25,
                "perKlocMb": 4,
                "minMb": 2048,
                "maxMb": 16384
            },
            "lintChunk": {
                "files": 600,
                "referenceHeapMb": 8192,
                "sourceKiBPerFile": 8
            }
        }
    },
    "formula/tasks.yaml": {
        "safetyFactor": 1.2,
        "historySize": 5,
        "nestedWaitSeconds": 180,
        "backfillSeconds": 120,
        "outside": {
            "passSeconds": 600,
            "drainSeconds": 120
        },
        "cold": {
            "factor": 2,
            "peers": 3
        },
        "shortRun": {
            "mb": 1024,
            "maxMs": 1000
        },
        "server": {
            "upSeconds": 60,
            "measureSeconds": 60,
            "margin": 1.25,
            "idleMinutes": 20,
            "idleCpuPercent": 3
        },
        "baseMb": {
            "gate": 1024,
            "batch": 1024,
            "land": 1024,
            "check": 1024,
            "task": 512
        }
    }
} as const
