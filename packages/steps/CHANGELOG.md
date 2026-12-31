# Changelog

## 0.2.0 - 2027-01-01

- Removed: names of the entry that no app and no package imports: the defaults and system classes behind its helpers. Everything the README names stays.

## 0.1.1 - 2026-12-26

- New: ordered steps of one run on one machine, kept in a file. A step says how it is proven done (`machine`, `journal`, `none`), what a cut in it means (`repeatable`, `confirm`, `person`) and by which ladder it is tried again; a run that was killed goes on where it stood.
- New: `createSteps` with the runs (`start`, `resume`), the reports (`plan`, `list`, `logs`), ways back, one run at a time by a name of the system, programs that outlive a killed run, secrets it was told of that are masked in every line and refused in the journal, and texts in Vietnamese and English.
- New: `@starci/steps/nest`, the module, its tokens and decorators.
- New: `holds` of a plan keeps the machine while a change without a way back stands half done, whatever becomes of later runs of the same verb; `runs.release` takes the word of a person who put it right by hand.
- New: a run knows the version of the program it was begun with; a later version that lacks a step the run hangs on refuses with `STEPS_PLAN_CHANGED` and leaves it open.
- New: `reports.command`, the frame of a command: a coded error of its work is told in words and answers 5.
- New: a step reads the id of its run (`run` of the context), for a mark on the machine that must say later whose it is.
- Fix: the refusal of a verb while another run stands half done gives the command with that run's id; without it, a later run that had failed early was gone on with instead.
- New: `leavableUntil` of a way back names the last of its steps that may still find out that the way must not be taken (somebody has used what it would take away). When `applies` answers false until then, no further step of the way begins: the run stands at the step of the plan that had failed, outcome `failed`, and frees the machine unless something else holds it, such as an earlier way back. A way back without it is never left, as before.
- App follow-up: none; a context an app builds for the specs of its own steps needs `run`.
