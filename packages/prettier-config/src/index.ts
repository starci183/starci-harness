/** The one StarCi Prettier config, for back end and front end alike. */
import type { Config } from "prettier"

const config: Config = {
    printWidth: 120,
    tabWidth: 4,
    useTabs: false,
    semi: false,
    singleQuote: false,
    trailingComma: "all",
    bracketSpacing: true,
    arrowParens: "always",
    endOfLine: "auto",
    overrides: [
        {
            files: ["*.json", "*.jsonc", "*.yaml", "*.yml", "*.md"],
            options: { tabWidth: 2 },
        },
    ],
}

export = config
