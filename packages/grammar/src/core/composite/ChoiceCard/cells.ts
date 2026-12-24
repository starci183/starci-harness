import type { ChoiceCardCell, ChoiceCardOption } from "./index.js"

// How the options of a choice card lie in cells and how the arrow keys walk them: plain values, which a server component can read too.

/** The most characters a cell may hold (label, middle dot and hint) and still share its row with another. */
export const CHOICE_CARD_SHORT_MAX = 18

const wordsOf = (option: ChoiceCardOption): string => (option.hint === undefined || option.hint === "" ? option.label : `${option.label} · ${option.hint}`)

/**
 * The grid of a card: options in order, a long one (more than `CHOICE_CARD_SHORT_MAX` characters with its hint) alone on its row, two short neighbours on
 * one row, a short one with no short neighbour alone; then the `other` cell on the last row. Exported so the layout is one rule an app can read.
 */
export const choiceCardCellsOf = (options: ReadonlyArray<ChoiceCardOption>, hasOther: boolean): ReadonlyArray<ChoiceCardCell> => {
    const cells: ChoiceCardCell[] = []
    const isShort = (option: ChoiceCardOption | undefined): boolean => option !== undefined && wordsOf(option).length <= CHOICE_CARD_SHORT_MAX
    let row = 0
    for (let index = 0; index < options.length; index += 1) {
        if (isShort(options[index]) && isShort(options[index + 1])) {
            cells.push({ kind: "option", index, row, col: 0, isFull: false }, { kind: "option", index: index + 1, row, col: 1, isFull: false })
            index += 1
        } else cells.push({ kind: "option", index, row, col: 0, isFull: true })
        row += 1
    }
    if (hasOther) cells.push({ kind: "other", row, col: 0, isFull: true })
    return cells
}

/** The cell an arrow key moves to from `at`: left and right walk the cells in order, up and down the row above or below (the nearest column), Home and End the ends. */
export const choiceCardMoveOf = (cells: ReadonlyArray<ChoiceCardCell>, at: number, key: string): number => {
    const here = cells[at]
    if (here === undefined) return at
    if (key === "ArrowRight") return Math.min(at + 1, cells.length - 1)
    if (key === "ArrowLeft") return Math.max(at - 1, 0)
    if (key === "Home") return 0
    if (key === "End") return cells.length - 1
    if (key !== "ArrowDown" && key !== "ArrowUp") return at
    const target = here.row + (key === "ArrowDown" ? 1 : -1)
    const inRow = cells.map((cell, index) => ({ cell, index })).filter((entry) => entry.cell.row === target)
    if (inRow.length === 0) return at
    const same = inRow.find((entry) => entry.cell.col === here.col) ?? inRow[0]
    return same === undefined ? at : same.index
}
