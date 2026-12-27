import "reflect-metadata"
import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { Module } from "@nestjs/common"
import { Test } from "@nestjs/testing"
import { Machine } from "../../test/doubles.ts"
import { Shop, planOf } from "../../test/plans.ts"
import type { RunChildren, RunReports, SecretAsker, StepRuns } from "../index.ts"
import { InjectKnownSecrets, InjectRunChildren, InjectRunReports, InjectSecretAsker, InjectStepRuns, KNOWN_SECRETS, RUN_CHILDREN, RUN_REPORTS, SECRET_ASKER, STEP_RUNS, StepsModule } from "./index.ts"

describe("StepsModule", () => {
    it("gives the engine and its parts to a program, with settings out of its own providers", async () => {
        const machine = new Machine()
        const TEXTS = Symbol("texts")
        class Texts {
            readonly kind = "texts"
        }
        Module({ providers: [{ provide: TEXTS, useValue: machine.settings() }], exports: [TEXTS] })(Texts)
        const program = await Test.createTestingModule({
            imports: [
                StepsModule.registerAsync({
                    isGlobal: true,
                    imports: [Texts],
                    inject: [TEXTS],
                    useFactory: (settings: ReturnType<Machine["settings"]>) => ({ settings, parts: machine.parts }),
                }),
            ],
        }).compile()

        const plan = planOf([new Shop().every("look")])
        assert.equal(await program.get<StepRuns>(STEP_RUNS).start(plan, { events: true, detach: false, plans: [], input: { name: "x" } }), 0)
        assert.equal(await program.get<RunReports>(RUN_REPORTS).list({ events: true }), 0)
        assert.equal(typeof program.get<RunChildren>(RUN_CHILDREN).started, "function")
        assert.equal(typeof program.get<SecretAsker>(SECRET_ASKER).ask, "function")
        assert.ok(program.get(KNOWN_SECRETS))
    })

    it("has a decorator for each token", () => {
        for (const inject of [InjectStepRuns, InjectRunReports, InjectRunChildren, InjectKnownSecrets, InjectSecretAsker]) assert.equal(typeof inject(), "function")
    })
})
