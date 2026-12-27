import { forwardRef, type ReactNode, type SVGProps } from "react"

/** Props shared by StarCi cuts that follow Heroicons' accessible SVG surface. */
export type StarCiOutlineIconProps = SVGProps<SVGSVGElement> & {
    readonly title?: string
    readonly titleId?: string
}

/** Build one fixed 24px outline cut while preserving Heroicons-compatible SVG props. */
const outlineIcon = (name: string, body: ReactNode) => {
    const Component = forwardRef<SVGSVGElement, StarCiOutlineIconProps>((props, ref) => {
        const { title, titleId, ...svgProps } = props
        return (
            <svg
                ref={ref}
                {...svgProps}
                xmlns="http://www.w3.org/2000/svg"
                fill="none"
                viewBox="0 0 24 24"
                strokeWidth={1.5}
                stroke="currentColor"
                aria-hidden={title === undefined ? "true" : undefined}
                aria-labelledby={title === undefined ? undefined : titleId}
                data-slot="icon"
            >
                {title === undefined ? null : <title id={titleId}>{title}</title>}
                {body}
            </svg>
        )
    })
    Component.displayName = name
    return Component
}

/** Empty completion ring missing from upstream Heroicons. */
export const CircleIcon = outlineIcon("CircleIcon", (
    <path strokeLinecap="round" strokeLinejoin="round" d="M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
))

/** Shared medal silhouette with an authored place numeral. */
const placeMedal = (name: string, numeral: ReactNode) => outlineIcon(name, (
    <>
        <path strokeLinecap="round" strokeLinejoin="round" d="m8 3 4 6 4-6m-8 0H5.5l4 7.2m6.5-7.2h2.5l-4 7.2" />
        <path strokeLinecap="round" strokeLinejoin="round" d="M18.75 15.75a6.75 6.75 0 1 1-13.5 0 6.75 6.75 0 0 1 13.5 0Z" />
        {numeral}
    </>
))

/** First-place medal custom cut. */
export const FirstPlaceMedalIcon = placeMedal("FirstPlaceMedalIcon", (
    <path strokeLinecap="round" strokeLinejoin="round" d="M11 13.25h1.25v5m-1.25 0h2.5" />
))

/** Second-place medal custom cut. */
export const SecondPlaceMedalIcon = placeMedal("SecondPlaceMedalIcon", (
    <path strokeLinecap="round" strokeLinejoin="round" d="M9.75 14.25c.25-1 1.1-1.5 2.25-1.5 1.25 0 2.25.7 2.25 1.75 0 1.75-2.25 2.25-4.5 3.75h4.75" />
))

/** Third-place medal custom cut. */
export const ThirdPlaceMedalIcon = placeMedal("ThirdPlaceMedalIcon", (
    <path strokeLinecap="round" strokeLinejoin="round" d="M10 13h2.25c1.15 0 2 .6 2 1.5s-.85 1.5-2 1.5H11.5h.75c1.3 0 2.25.65 2.25 1.6 0 1.05-.95 1.65-2.35 1.65H10" />
))

/** A home held inside a framed surface (an overview destination). */
export const InsetHomeIcon = outlineIcon("InsetHomeIcon", (
    <>
        <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 4.5h15A1.5 1.5 0 0 1 21 6v12a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18V6a1.5 1.5 0 0 1 1.5-1.5Z" />
        <path strokeLinecap="round" strokeLinejoin="round" d="m7.5 11.25 4.5-3.75 4.5 3.75v5.25h-9v-5.25Z" />
        <path strokeLinecap="round" strokeLinejoin="round" d="M10.5 16.5v-3h3v3" />
    </>
))

/** An open book with independently scannable text lines on both pages. */
export const OpenBookLinesIcon = outlineIcon("OpenBookLinesIcon", (
    <>
        <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 4.5h3.75A3.75 3.75 0 0 1 12 8.25v11.25a3.75 3.75 0 0 0-3.75-3.75H4.5V4.5Zm15 0h-3.75A3.75 3.75 0 0 0 12 8.25v11.25a3.75 3.75 0 0 1 3.75-3.75h3.75V4.5Z" />
        <path strokeLinecap="round" strokeLinejoin="round" d="M6.75 8.25h2.5m-2.5 3h2.5m5.5-3h2.5m-2.5 3h2.5" />
    </>
))

/** A window holding authored code (a project of one's own). */
export const CodeWindowIcon = outlineIcon("CodeWindowIcon", (
    <>
        <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 3.75h15A1.5 1.5 0 0 1 21 5.25v13.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.75V5.25a1.5 1.5 0 0 1 1.5-1.5Z" />
        <path strokeLinecap="round" strokeLinejoin="round" d="M3 7.5h18M6 5.625h.008m2.242 0h.008" />
        <path strokeLinecap="round" strokeLinejoin="round" d="m9.25 11-2 2 2 2m5.5-4 2 2-2 2m-2.25-5-1 6" />
    </>
))

/** Two stacked cards with a forward cue for moving through a deck. */
export const CardStackIcon = outlineIcon("CardStackIcon", (
    <>
        <path strokeLinecap="round" strokeLinejoin="round" d="M6 5.25V4.5A1.5 1.5 0 0 1 7.5 3h10.125A1.875 1.875 0 0 1 19.5 4.875V15a1.5 1.5 0 0 1-1.5 1.5h-.75" />
        <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 6.75h10.125A1.875 1.875 0 0 1 16.5 8.625V18a1.5 1.5 0 0 1-1.5 1.5H4.5A1.5 1.5 0 0 1 3 18V8.25a1.5 1.5 0 0 1 1.5-1.5Z" />
        <path strokeLinecap="round" strokeLinejoin="round" d="M6.75 13.125h6m-2.25-2.25 2.25 2.25-2.25 2.25" />
    </>
))

/** A first-place center podium flanked by the next two ranked places. */
export const PodiumIcon = outlineIcon("PodiumIcon", (
    <>
        <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 19.5v-5.25H9v5.25m0 0V9.75h6v9.75m0 0v-7.5h4.5v7.5M3 19.5h18" />
        <path strokeLinecap="round" strokeLinejoin="round" d="M11.25 6h1.5v2.25m-1.5 0h3" />
    </>
))

/** Questions and answers as a question bubble paired with its response. */
export const QuestionAnswerIcon = outlineIcon("QuestionAnswerIcon", (
    <>
        <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 4.5h9A1.5 1.5 0 0 1 15 6v6a1.5 1.5 0 0 1-1.5 1.5H9l-3.75 3v-3H4.5A1.5 1.5 0 0 1 3 12V6a1.5 1.5 0 0 1 1.5-1.5Z" />
        <path strokeLinecap="round" strokeLinejoin="round" d="M15 8.25h4.5A1.5 1.5 0 0 1 21 9.75v6a1.5 1.5 0 0 1-1.5 1.5h-.75v3l-3.75-3h-3a1.5 1.5 0 0 1-1.5-1.5V13.5" />
        <path strokeLinecap="round" strokeLinejoin="round" d="M7.125 7.875A1.875 1.875 0 1 1 9 9.75v.375M9 12h.008" />
    </>
))

/** Two persistent panes separated by the boundary a side-rail toggle controls. */
export const SplitPaneIcon = outlineIcon("SplitPaneIcon", (
    <>
        <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 4.5h15A1.5 1.5 0 0 1 21 6v12a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18V6a1.5 1.5 0 0 1 1.5-1.5Z" />
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 4.5v15" />
    </>
))

/** A central thought connected to four independently addressable branches. */
export const MindMapIcon = outlineIcon("MindMapIcon", (
    <>
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 9.75V7.5m0 6.75v2.25M9.75 12H7.5m6.75 0h2.25M12 7.5 7.5 5.25M12 7.5l4.5-2.25M12 16.5l-4.5 2.25M12 16.5l4.5 2.25" />
        <path strokeLinecap="round" strokeLinejoin="round" d="M9.75 10.5A.75.75 0 0 1 10.5 9.75h3a.75.75 0 0 1 .75.75v3a.75.75 0 0 1-.75.75h-3a.75.75 0 0 1-.75-.75v-3ZM5.25 3.75h4.5v3h-4.5v-3Zm9 0h4.5v3h-4.5v-3Zm-9 13.5h4.5v3h-4.5v-3Zm9 0h4.5v3h-4.5v-3Z" />
    </>
))

/** A live microphone paired with the prompt notes the speaker answers. */
export const MicNotesIcon = outlineIcon("MicNotesIcon", (
    <>
        <path strokeLinecap="round" strokeLinejoin="round" d="M11.25 4.5a2.25 2.25 0 0 1 4.5 0v5.25a2.25 2.25 0 0 1-4.5 0V4.5Z" />
        <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 9.75a5.25 5.25 0 0 0 10.5 0M13.5 15v4.5m-2.25 0h4.5M4.5 6h3m-3 3h2.25m-2.25 3h3" />
    </>
))

/** One block supported by two lower blocks and a baseline. */
export const FoundationBlocksIcon = outlineIcon("FoundationBlocksIcon", (
    <>
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 4.5h6v4.5H9V4.5ZM4.5 10.5h6V15h-6v-4.5Zm9 0h6V15h-6v-4.5Z" />
        <path strokeLinecap="round" strokeLinejoin="round" d="M3 18h18" />
    </>
))

/** A bounded terminal prompt for an executable, disposable environment. */
export const SandboxIcon = outlineIcon("SandboxIcon", (
    <>
        <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 4.5h15A1.5 1.5 0 0 1 21 6v12a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18V6a1.5 1.5 0 0 1 1.5-1.5Z" />
        <path strokeLinecap="round" strokeLinejoin="round" d="m7.5 9 2.25 2.25L7.5 13.5m4.5 0h4.5" />
    </>
))

/** Brain cut: two hemispheres on one midline with a fold on each lobe (shared memory). */
export const BrainIcon = outlineIcon("BrainIcon", (
    <>
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 5.25a2.625 2.625 0 0 0-5.1-.875A2.75 2.75 0 0 0 4.5 7.5c0 .35.065.69.185 1A3 3 0 0 0 4.5 13.4 2.75 2.75 0 0 0 6.75 18a2.625 2.625 0 0 0 5.25.75V5.25Zm0 0a2.625 2.625 0 0 1 5.1-.875A2.75 2.75 0 0 1 19.5 7.5c0 .35-.065.69-.185 1A3 3 0 0 1 19.5 13.4 2.75 2.75 0 0 1 17.25 18a2.625 2.625 0 0 1-5.25.75" />
        <path strokeLinecap="round" strokeLinejoin="round" d="M4.685 8.5A2.625 2.625 0 0 0 8.25 10.5m11.065-2A2.625 2.625 0 0 1 15.75 10.5M4.5 13.4c.6.55 1.4.85 2.25.85m12.75-.85c-.6.55-1.4.85-2.25.85M9 15.75a2.25 2.25 0 0 0-2.25 2.25m8.25-2.25A2.25 2.25 0 0 1 17.25 18" />
    </>
))

/** The pane at the end of a layout, separated by the boundary its toggle controls: `SplitPaneIcon` from the other side. */
export const SplitPaneEndIcon = outlineIcon("SplitPaneEndIcon", (
    <>
        <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 4.5h15A1.5 1.5 0 0 1 21 6v12a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18V6a1.5 1.5 0 0 1 1.5-1.5Z" />
        <path strokeLinecap="round" strokeLinejoin="round" d="M15 4.5v15" />
    </>
))

/** Two columns of three dots: the handle a row or a card is dragged by. */
export const GripVerticalIcon = outlineIcon("GripVerticalIcon", (
    <path strokeLinecap="round" strokeLinejoin="round" d="M9 6.75a.75.75 0 1 1 0-1.5.75.75 0 0 1 0 1.5ZM9 12.75a.75.75 0 1 1 0-1.5.75.75 0 0 1 0 1.5ZM9 18.75a.75.75 0 1 1 0-1.5.75.75 0 0 1 0 1.5ZM15 6.75a.75.75 0 1 1 0-1.5.75.75 0 0 1 0 1.5ZM15 12.75a.75.75 0 1 1 0-1.5.75.75 0 0 1 0 1.5ZM15 18.75a.75.75 0 1 1 0-1.5.75.75 0 0 1 0 1.5Z" />
))

/** An opening quote mark: the words after it are someone's own. */
export const QuoteIcon = outlineIcon("QuoteIcon", (
    <path strokeLinecap="round" strokeLinejoin="round" d="M9.375 6.75c-2.75 1-4.5 3.75-4.5 7.875a2.625 2.625 0 1 0 5.25 0 2.625 2.625 0 0 0-5.25 0M18.375 6.75c-2.75 1-4.5 3.75-4.5 7.875a2.625 2.625 0 1 0 5.25 0 2.625 2.625 0 0 0-5.25 0" />
))

/** A pushpin: an item kept at the top. */
export const PushPinIcon = outlineIcon("PushPinIcon", (
    <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 3.75h7.5m-6 0v5.625L6.75 13.5V15h10.5v-1.5l-3-4.125V3.75M12 15v5.25" />
))

/** A cloud struck through: there is no connection to the service. */
export const CloudSlashIcon = outlineIcon("CloudSlashIcon", (
    <>
        <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 15a4.5 4.5 0 0 0 4.5 4.5H18a3.75 3.75 0 0 0 1.332-7.257 3 3 0 0 0-3.758-3.848 5.25 5.25 0 0 0-10.233 2.33A4.502 4.502 0 0 0 2.25 15Z" />
        <path strokeLinecap="round" strokeLinejoin="round" d="M3 3l18 18" />
    </>
))

/** A document with a question mark: a file of a kind nobody knows, or one that is not there. */
export const DocumentQuestionMarkIcon = outlineIcon("DocumentQuestionMarkIcon", (
    <>
        <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 0 0-3.375-3.375h-1.5A1.125 1.125 0 0 1 13.5 7.125v-1.5a3.375 3.375 0 0 0-3.375-3.375H8.25m2.25 0H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 0 0-9-9Z" />
        <path strokeLinecap="round" strokeLinejoin="round" d="M10.5 12.375c.83-.72 2.17-.72 3 0 .83.72.83 1.89 0 2.61-.14.13-.3.23-.47.31-.52.25-1.03.69-1.03 1.27M12 18.75h.008v.008H12v-.008Z" />
    </>
))

/** Three hooks, each reaching for the next: another system calls this one. */
export const WebhookIcon = outlineIcon("WebhookIcon", (
    <>
        <path strokeLinecap="round" strokeLinejoin="round" d="M5.4 13.07A3.5 3.5 0 1 0 10.65 16.1h6.2" />
        <path strokeLinecap="round" strokeLinejoin="round" d="M15.1 19.13A3.5 3.5 0 1 0 15.1 13.07L12 7.7" />
        <path strokeLinecap="round" strokeLinejoin="round" d="M15.5 7.7A3.5 3.5 0 1 0 10.25 10.73L7.15 16.1" />
    </>
))

/** A bare exclamation mark, for a small mark whose circle or triangle is already drawn round it. */
export const ExclamationMarkIcon = outlineIcon("ExclamationMarkIcon", (
    <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v9.75M12 18.75h.008v.008H12v-.008Z" />
))

/** A list whose every line is ticked: each item is gone through in turn. */
export const ListCheckIcon = outlineIcon("ListCheckIcon", (
    <path strokeLinecap="round" strokeLinejoin="round" d="M10.5 6.75h9.75M10.5 12h9.75m-9.75 5.25h9.75M3.75 6.75l1.5 1.5 2.25-2.25M3.75 12l1.5 1.5 2.25-2.25M3.75 17.25l1.5 1.5 2.25-2.25" />
))

/** Two paths that meet and go on as one. */
export const JoinPathsIcon = outlineIcon("JoinPathsIcon", (
    <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6.75h4.5l4.5 5.25-4.5 5.25h-4.5M12.75 12h7.5m0 0-3-3m3 3-3 3" />
))

/** A smiling square robot head with ears and an antenna: an agent. */
export const RobotIcon = outlineIcon("RobotIcon", (
    <>
        <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 8.25h7.5a3.75 3.75 0 0 1 3.75 3.75v3.75a3.75 3.75 0 0 1-3.75 3.75h-7.5a3.75 3.75 0 0 1-3.75-3.75V12a3.75 3.75 0 0 1 3.75-3.75Z" />
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 8.25V5.5" />
        <path fill="currentColor" strokeLinecap="round" strokeLinejoin="round" d="M13 4.5a1 1 0 1 1-2 0 1 1 0 0 1 2 0Z" />
        <path strokeLinecap="round" strokeLinejoin="round" d="M9.25 12.25v1.1M14.75 12.25v1.1" />
        <path strokeLinecap="round" strokeLinejoin="round" d="M9.75 16.1c.65.5 1.4.75 2.25.75s1.6-.25 2.25-.75" />
        <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 12.75v2.5M21.75 12.75v2.5" />
    </>
))
