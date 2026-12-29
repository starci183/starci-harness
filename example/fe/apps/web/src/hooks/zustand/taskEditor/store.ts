import { create, type StoreApi, type UseBoundStore } from "zustand"
import type { Task } from "@/modules/types"

type Editor =
    { readonly kind: "create"; readonly id: string } | { readonly kind: "edit" | "delete"; readonly task: Task }

interface TaskEditorState {
    readonly editor: Editor | undefined
    readonly openCreate: () => void
    readonly openEdit: (task: Task) => void
    readonly openDelete: (task: Task) => void
    readonly close: () => void
}

/** Pins the draft the reader opened so a page refresh cannot replace the title under their cursor. */
export const useTaskEditor: UseBoundStore<StoreApi<TaskEditorState>> = create<TaskEditorState>()((set) => ({
    editor: undefined,
    openCreate: () => set({ editor: { kind: "create", id: crypto.randomUUID() } }),
    openEdit: (task) => set({ editor: { kind: "edit", task } }),
    openDelete: (task) => set({ editor: { kind: "delete", task } }),
    close: () => set({ editor: undefined }),
}))
