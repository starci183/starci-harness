import plugins from "./scripts/lint/stylelint-plugin.mts"
import componentOwnsLook from "./scripts/lint/component-owns-look.mts"
import { KNOWN_REACHES } from "./scripts/lint/component-owns-look.known.mts"

/** Every rule is an error and an inline `stylelint-disable` switches nothing off: a literal cannot be published again. */
export default {
    plugins: [...plugins, componentOwnsLook],
    defaultSeverity: "error",
    ignoreDisables: true,
    rules: {
        "starci-grammar/no-literal": true,
        "starci-grammar/spacing-scale": true,
        "starci-grammar/soft-ground": true,
        "starci-grammar/component-owns-look": [true, { known: KNOWN_REACHES }],
    },
}
