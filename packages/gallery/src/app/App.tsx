import { CoreGrammarRoot } from "@starci/grammar/core"
import type { ReactElement } from "react"
import { Book } from "./Book.tsx"
import { useRoute } from "./route.ts"
import { Sheet } from "./Sheet.tsx"

export function App(): ReactElement {
    const route = useRoute()
    return <CoreGrammarRoot>{route.sheet === null ? <Book address={route.shapes} /> : <Sheet names={route.sheet} />}</CoreGrammarRoot>
}
