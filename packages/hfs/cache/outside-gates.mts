// outside-gates.mts - the two gates of `starci app check` that ask an outside service: `audit` the registry's advisories, `sonar` the Sonar server's answer on
// a scan of this tree. A service that is down must not stop somebody's landing on dev, so on a person's computer they are asked only when `--gate` names them;
// CI asks them on every run, and the managed CI runs on every push of main, and of dev where the repository has no `land.unchecked`. Declared here once; it is a property of these two gates and no level of
// the check (contexts/lane/check/levels.yaml). The `sonar` family's local predictions from the committed baselines ask nobody and always run.
export const OUTSIDE_GATES = ['audit', 'sonar'] as const;
export type OutsideGate = (typeof OUTSIDE_GATES)[number];

/** Whether this run asks the service behind `gate`: `--gate` named it (`asked`, the gate words as given: `codecov` is not `sonar`), or CI runs the check. */
export const asksOutside = (gate: OutsideGate, env: NodeJS.ProcessEnv, asked: readonly string[]): boolean => env.CI === 'true' || asked.includes(gate);
