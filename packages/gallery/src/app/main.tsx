import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { App } from "./App.tsx"
import "./app.css"

// The Grammar's dark look is the class `dark` on the document; the gallery follows the system.
const dark = window.matchMedia("(prefers-color-scheme: dark)")
const followSystem = (): void => {
    document.documentElement.classList.toggle("dark", dark.matches)
    document.documentElement.style.colorScheme = dark.matches ? "dark" : "light"
}
followSystem()
dark.addEventListener("change", followSystem)

const mount = document.querySelector("#root")
if (mount !== null) {
    createRoot(mount).render(
        <StrictMode>
            <App />
        </StrictMode>,
    )
}
