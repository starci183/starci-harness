import { defineVerb, EVERYONE } from "../../shared/verb.js"
import { FORWARDED, runHfs } from "../../shared/hfs/hfs.js"

/** `starci test ui-audit <area>/<screen>`: prepare the next UI audit round of a gallery screen and print the auditor brief; the harness never calls a model, the auditor agent (not the builder) fills the rounds in screen.yaml; @starci/hfs runs it in the app. */
export const testUiAuditVerb = defineVerb({
    path: ["test", "ui-audit"],
    summary: "prepare the next UI audit round of a gallery screen (contexts/media/screen-record/run.yaml): record the shot sha256 of 1440.png and 390.png, write the next round as ten open lenses into gallery/pages/<area>/<screen>/screen.yaml and print the brief (shots at full size, the ten lenses, the laws) that an auditor agent other than the builder reads and fills; --builder and --auditor name the agents, --out writes the brief to a file",
    effect: "local-write",
    roles: EVERYONE,
    schema: "starci/test-ui-audit",
    forward: true,
    flags: FORWARDED,
    run: (context, flags) => runHfs(context, "uiaudit", ["run", ...flags.args], false),
})

/** `starci test ui-audit-close <area>/<screen> --reason <why>`: close the screen's audit cycle into `considered` and open a new one; the way back to a screen after its round 4. */
export const testUiAuditCloseVerb = defineVerb({
    path: ["test", "ui-audit-close"],
    summary: "close a gallery screen's UI audit cycle into its screen.yaml `considered` (the reason, the rounds and their dates, the last verdict of each lens, builder and auditor; the rounds stay in git history) and start an empty audit, so the next `starci test ui-audit` prepares round 1 of a new cycle; the lawful way back to a screen after its round 4 (audit rounds are evidence, never a gate)",
    effect: "local-write",
    roles: EVERYONE,
    schema: "starci/test-ui-audit-close",
    forward: true,
    flags: FORWARDED,
    run: (context, flags) => runHfs(context, "uiaudit", ["cycle", ...flags.args], false),
})
