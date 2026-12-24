import assert from "node:assert/strict"
import test from "node:test"
import { toneGroundProblems } from "../check-tone-tokens.mts"

const problems = (css: string) => toneGroundProblems(css, "a.css")

test("on a soft ground the content reads the soft pair's ink, elsewhere the tone", () => {
    assert.deepEqual(problems(".chip { background: var(--danger-soft); color: var(--danger-soft-foreground); }"), [])
    assert.deepEqual(problems(".error { color: var(--danger) !important; }"), [])
    assert.deepEqual(problems(".graded-option-verdict { color: var(--success-soft-foreground); }"), [])
})

test("red: the soft ink off a soft ground, and the bare tone on one, are refused", () => {
    assert.equal(problems(".error { color: var(--danger-soft-foreground); }").length, 1)
    assert.equal(problems(".link { --_row-ink: var(--accent-soft-foreground); }").length, 1)
    assert.equal(problems(".chip { background: var(--accent-soft); color: var(--accent); }").length, 1)
    assert.equal(problems(".toast { background: var(--success-soft); color: var(--danger-soft-foreground); }").length, 1)
    assert.equal(problems(".graded-option { color: var(--success); }").length, 1)
})
