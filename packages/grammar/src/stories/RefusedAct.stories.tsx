import type { Meta, StoryObj } from "@storybook/react-vite"
import { useState } from "react"
import * as G from "../common/index.js"
import { Matrix, State } from "./fixtures.js"

/*
 * An act that is refused (contexts/grammar/rule/act/act.outcome.yaml): the part that asked stays as it was, with what was typed in it. Every first try here is
 * refused after a moment, every second one succeeds.
 */

const meta: Meta = { title: "States/Refused act" }
export default meta
type Story = StoryObj

const formLabels: G.SchemaFormLabels = {
    edited: "Edited", writing: "Writing", missing: "Required", proposes: "New proposal", current: "Now", suggested: "Proposed", accept: "Accept", reject: "Skip",
    remove: (item) => `Remove ${item}`, moveUp: (item) => `Move ${item} up`, moveDown: (item) => `Move ${item} down`, atMost: (max) => `At most ${String(max)}`,
    uploadPrompt: "Choose a file", empty: "Not set",
}

const later = (outcome: G.ActOutcome) => new Promise<G.ActOutcome>((resolve) => { setTimeout(() => resolve(outcome), 600) })

const useSecondTry = () => {
    const [tries, setTries] = useState(0)
    return { tries, act: () => { setTries(tries + 1); return later(tries === 0 ? "refused" : "done") } }
}

const Question = () => {
    const { tries, act } = useSecondTry()
    const [reason, setReason] = useState("")
    return (
        <>
            <G.AlertDialog tone="negative" title="Delete this project?" description="Its documents are removed for everyone." confirmLabel="Delete project" cancelLabel="Keep project" onConfirm={act} trigger={<G.Button variant="border">Delete project</G.Button>}>
                <G.Textarea label="Reason" rows={2} value={reason} onValueChange={setReason} />
            </G.AlertDialog>
            <G.Text role="caption">{`Tries: ${String(tries)}`}</G.Text>
        </>
    )
}

const QuickEdit = () => {
    const { act } = useSecondTry()
    const [saved, setSaved] = useState<G.SchemaFormValue>({ offer: "10% off orders over 500,000" })
    return (
        <G.ApprovalCard
            title="Approve the December offer"
            schema={{ type: "object", properties: { offer: { type: "string", title: "Offer" } } }}
            value={saved}
            editable={["offer"]}
            onSave={async (next) => {
                const outcome = await act()
                if (outcome === "done") setSaved(next)
                return outcome
            }}
            formLabels={formLabels}
            labels={{ edit: "Quick edit", save: "Save", cancel: "Cancel" }}
            approve={{ label: "Approve", press: () => undefined }}
        />
    )
}

const Rename = () => {
    const { act } = useSecondTry()
    const [name, setName] = useState("Price list.md")
    const [renaming, setRenaming] = useState<string>()
    return (
        <>
            <G.Button variant="border" onPress={() => setRenaming("a")}>Rename</G.Button>
            <G.FileTree
                label="Files"
                nodes={[{ id: "a", kind: "note", name }]}
                renamingId={renaming}
                onRename={async (_, next) => {
                    const outcome = await act()
                    if (outcome === "done") {
                        setName(next)
                        setRenaming(undefined)
                    }
                    return outcome
                }}
                onRenameCancel={() => setRenaming(undefined)}
            />
        </>
    )
}

export const RefusedAct: Story = {
    render: () => (
        <Matrix>
            <State label="A question: it stays open, with the reason"><Question /></State>
            <State label="A quick edit: it stays open, with the new words" direction="column"><QuickEdit /></State>
            <State label="A new name: the field stays, with the name" direction="column"><Rename /></State>
        </Matrix>
    ),
}
