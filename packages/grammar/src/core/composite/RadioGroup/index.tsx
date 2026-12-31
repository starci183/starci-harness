"use client"

import { useChoiceVariant } from "../../collectionItem.js"
import { keepUnit, textLength } from "../../textMeasure.js"
import { useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type ReactNode } from "react"
import { withRegionLoading } from "../../regionScope.js"
import { BrandMark, type LogoSource } from "../../leaf/BrandMark/index.js"
import { Avatar } from "../../leaf/Avatar/index.js"
import { IconTile } from "../../leaf/IconTile/index.js"
import { Icon, type IconSource } from "../../leaf/Icon/index.js"
import type { AvatarData } from "../../surfaceCardData.js"
import { SkeletonPlaceholder } from "../../leaf/Skeleton/index.js"
import { Radio as HeroRadio, RadioGroup as HeroRadioGroup } from "@heroui/react"
import {
    FieldDescription,
    FieldErrorText,
    FieldLabel,
    FieldSkeletonScope,
    vendorFieldProps,
    type FieldControlProps,
} from "../../leaf/Field/index.js"
import type { ChoiceOption, ChoiceOrientation } from "../CheckboxGroup/index.js"
import type { NoChildren } from "../../tier.js"
import { HeroCheck, HeroPlus } from "../../leaf/Icon/heroicons.js"
import { radioGroupAppearanceOf, radioVerdictOf } from "./rules.js"

/**
 * What leads an option, one of three or none, in one place beside the `label`. All decorative: the label says the name. Options with a lead and no sentence
 * stand as equal tiles side by side.
 */
export type RadioOptionLead =
    /** The logo of what the option names (a tool, a provider, a channel), by a core logo's name (`claude`) or another logo's constant (`redisLogo`). */
    | { readonly logo?: LogoSource; readonly icon?: never; readonly avatar?: never }
    /** A plain glyph of the app's, for a thing that has no brand. */
    | { readonly icon: IconSource; readonly logo?: never; readonly avatar?: never }
    /** The face of what is chosen: a workspace's letter tile on its own colour (`shape: "rounded"`), a person, an agent. */
    | { readonly avatar: AvatarData; readonly logo?: never; readonly icon?: never }

/**
 * One option of a `RadioGroup`: a `ChoiceOption` with the facts that say WHAT is being chosen. The group draws itself from them
 * (a fact in, a look out: CONTRIBUTING.md); the app never names a shape.
 */
export type RadioOption = ChoiceOption & RadioOptionLead & {
    /** Content shown under the description only while the option is selected (a people picker under "Only the people chosen"). */
    readonly reveal?: ReactNode
    /**
     * A thing one can see (a theme, a layout): a small picture of it, drawn above the name, the options standing as picture tiles.
     * Decorative and never interactive: the `label` alone names the option.
     */
    readonly preview?: ReactNode
    /** The colour the option IS (any CSS colour): the options stand as round swatches, `label` naming each for assistive technology. */
    readonly color?: string
    /** An amount's second figure, a few characters ("400.000đ"): `label` over it, the options standing as a grid of tiles. */
    readonly detail?: string
    /** Why this option cannot be chosen. It disables the option and stands in place of its description. */
    readonly disabledReason?: ReactNode
}

/** The words a graded group says beside an option. English defaults. */
export type RadioResultLabels = {
    /** On the chosen option when it is the answer. */
    readonly right: string
    /** On the chosen option when it is not. */
    readonly wrong: string
    /** On the answer when another option was chosen. */
    readonly answer: string
}

/**
 * A graded group (a question answered once): `answer` is the right `value`. The group becomes read-only, the chosen option says whether it
 * is right, and when it is not, the answer is named. The word is drawn beside the option, so the grade never lives in colour alone.
 */
export type RadioResult = {
    readonly answer: string
    readonly labels?: Partial<RadioResultLabels>
}

const RESULT_LABELS: RadioResultLabels = { right: "Correct", wrong: "Not quite", answer: "Answer" }

/** The look of a `RadioGroup`: `rows`, the grouped card (one bordered card, hairline seams, a row per option); `plain`, bare radios. */
export type RadioGroupAppearance = "plain" | "rows"

export type RadioGroupProps = NoChildren & FieldControlProps & {
    readonly options: ReadonlyArray<RadioOption>
    readonly value?: string | null
    readonly defaultValue?: string | null
    readonly onValueChange?: (value: string) => void
    readonly orientation?: ChoiceOrientation
    /**
     * `rows`: THE GROUPED CARD, for a few choices that each need a sentence (who may use an agent, where work is sent, a plan). The options
     * stand in ONE bordered card on the section's left edge at the full content width, hairline seams between rows; each row is the radio,
     * the label (500 once selected) and the muted description, the whole row pressable, the keyboard ring on the row. The selected row is
     * shown by the radio's dot and the label's weight alone: no fill, no coloured or thicker edge. A selected option's `reveal` stands under
     * its description. `plain`: bare radios, for short options with no sentence.
     * Default: `rows` when an option has a `description` or a `reveal`, else `plain`.
     */
    readonly appearance?: RadioGroupAppearance
    /** The question is graded: see `RadioResult`. */
    readonly result?: RadioResult
    /**
     * Colour swatches only: one more swatch after them that opens the system colour picker, `label` naming it ("Màu riêng"). The
     * picked colour goes to `onValueChange` as `#rrggbb`; a `value` that is no option's and starts with `#` is shown in it.
     */
    readonly ownColor?: { readonly label: string }
    /** Initial unresolved content: the same anatomy, inert, its control painted as a Skeleton. */
    readonly isLoading?: boolean
}

/** What a group draws as, from what is chosen. `rows` and `plain` are the text looks `appearance` may force. */
export type RadioGroupShape = RadioGroupAppearance | "tiles" | "swatches" | "amounts" | "people" | "logos" | "segments"

/** The characters a detail holds on the one line of a narrow amount tile; a longer one takes the wider tile. */
const AMOUNT_TILE_LINE = 12

/** A round face with nobody but a person in it: a workspace's letter tile, an agent or a logo is no face. */
const isPerson = (avatar: AvatarData | undefined): boolean => avatar !== undefined && (avatar.kind ?? "person") === "person" && avatar.shape !== "rounded"

/** The most characters a label may hold and still count as a short word of a segmented choice. */
export const RADIO_GROUP_SEGMENT_MAX = 16

/**
 * The shape of a group, one rule: a `color` makes swatches, a `preview` picture tiles, a `detail` amount tiles; else `appearance`
 * when the app names it; else a sentence (`description`, `reveal`, `disabledReason`) makes the cards, a person's `avatar` on every option their round faces, a `logo` the logo tiles, two or
 * three short words the segmented control, anything else bare radios.
 */
export const radioGroupShapeOf = (options: ReadonlyArray<RadioOption>, appearance?: RadioGroupAppearance): RadioGroupShape => {
    if (options.some((option) => option.color !== undefined)) return "swatches"
    if (options.some((option) => option.preview != null)) return "tiles"
    if (options.some((option) => option.detail !== undefined)) return "amounts"
    const text = radioGroupAppearanceOf(options, appearance)
    if (appearance !== undefined || text === "rows") return text
    if (options.length > 0 && options.every((option) => isPerson(option.avatar))) return "people"
    if (options.some((option) => option.logo !== undefined || option.icon !== undefined || option.avatar !== undefined)) return "logos"
    const isShort = options.length >= 2 && options.length <= 3 && options.every((option) => typeof option.label === "string" && option.label.length <= RADIO_GROUP_SEGMENT_MAX)
    return isShort ? "segments" : "plain"
}

/*
 * Consumer hook: `starci-core-choice-group` names this control's root for a consumer or family
 * stylesheet. No shipped sheet paints it: the root is drawn as a whole by `.starci-core-field`, so
 * a rule on the hook adds to the shared anatomy and never has to replace it.
 */

/*
 * Consumer hook: `starci-core-radio` names each option's root for a consumer or family stylesheet.
 * No shipped sheet paints it: the root is drawn as a whole by `.starci-core-choice`, so a rule on
 * the hook adds to the shared anatomy and never has to replace it.
 */

/**
 * Skeleton parity: `isLoading` renders the ready anatomy at the same props inside
 * `FieldSkeletonScope` (inert, `aria-busy`, control box painted as a Skeleton), so the loading field keeps the ready box.
 */
const RadioGroupInner = ({ isLoading = false, ...props }: RadioGroupProps) => isLoading
    ? <FieldSkeletonScope component="RadioGroup" field={props} control={{ kind: "choices", options: props.options.map((option) => ({ label: option.label, sentence: option.disabledReason ?? option.detail ?? option.description })), orientation: props.orientation ?? "vertical", shape: radioGroupShapeOf(props.options, props.appearance) }} />
    : <RadioGroupControl {...props} />

/** A key pressed inside a reveal (a picker, a field) is that content's own: the group's arrow keys never take it. */
const keepRevealKeys = (event: KeyboardEvent<HTMLElement>) => {
    event.stopPropagation()
}

/**
 * Exactly one of a few visible choices (`role="radiogroup"`). Arrow keys move and select within the
 * group, Tab leaves it - roving focus is the vendor's. In the grouped card a press anywhere on a row
 * (its description included, its reveal excluded) selects it. Tiles, swatches, amounts, logos, cards and segments are the same radio
 * group: only their drawing differs, and a chosen one is marked by a shape (edge, check, raised pill), never by colour alone.
 */
const RadioGroupControl = ({
    options,
    value,
    defaultValue,
    onValueChange,
    orientation = "vertical",
    appearance,
    result,
    ownColor,
    isDataLoading = false,
    ...field
}: Omit<RadioGroupProps, "isLoading"> & { readonly isDataLoading?: boolean }) => {
    const choiceVariant = useChoiceVariant()
    const look = radioGroupShapeOf(options, appearance)
    const isTextLook = look === "rows" || look === "plain"
    // `segments` keeps the app's orientation, so a family without that drawing shows the same plain radios as before.
    const layout = look === "plain" || look === "segments" ? orientation : look === "rows" ? "vertical" : "horizontal"
    const isControlled = value !== undefined
    const [own, setOwn] = useState<string | null>(defaultValue ?? null)
    const current = isControlled ? value : own
    const isReadOnly = field.isReadOnly === true || result !== undefined
    const isLocked = field.isDisabled === true || isReadOnly
    const words = { ...RESULT_LABELS, ...result?.labels }
    const choose = (next: string) => {
        if (!isControlled) setOwn(next)
        onValueChange?.(next)
    }
    /** A press on the row outside its radio button and its reveal selects the row, and focus goes to its radio. */
    const pressRow = (option: RadioOption) => (event: MouseEvent<HTMLDivElement>) => {
        if (isLocked || option.isDisabled === true || option.disabledReason != null || look === "plain") return
        const target = event.target as Element
        if (target.closest("[data-grammar-choice-reveal], [data-slot='radio-content']") !== null) return
        event.currentTarget.querySelector<HTMLInputElement>("input[type='radio']")?.focus()
        if (current !== option.value) choose(option.value)
    }
    const isOwnColor = look === "swatches" && typeof current === "string" && current.startsWith("#") && !options.some((option) => option.value === current)
    return (
        <HeroRadioGroup variant={choiceVariant}
            data-tier="composite"
            data-component="RadioGroup"
            data-grammar-orientation={layout}
            data-grammar-radio-appearance={look}
            {...(look === "amounts" && options.some((option) => typeof option.detail === "string" && textLength(option.detail) > AMOUNT_TILE_LINE) ? { "data-grammar-amounts-wide": "true" } : {})}
            className="starci-core-field starci-core-choice-group"
            orientation={layout}
            {...vendorFieldProps(field)}
            isReadOnly={isReadOnly}
            {...(result === undefined ? {} : { "data-grammar-graded": "true" })}
            value={current ?? null}
            onChange={choose}
        >
            <FieldLabel isHidden={field.isLabelHidden} isRequired={field.isRequired}>{field.label}</FieldLabel>
            <FieldDescription>{field.description}</FieldDescription>
            <div className="starci-core-choice-group-options" data-grammar-field-control="true">
                {options.map((option) => {
                    const isSelected = current === option.value
                    const verdict = result === undefined ? undefined : radioVerdictOf(option.value, current ?? null, result.answer)
                    const isOff = option.isDisabled === true || option.disabledReason != null
                    const line = keepUnit(option.disabledReason ?? (look === "amounts" ? option.detail ?? option.description : option.description))
                    // a tile with a price says both: the price, then what the choice gives
                    const extra = look === "amounts" && option.disabledReason == null && option.detail != null ? option.description : undefined
                    const label = keepUnit(option.label)
                    return (
                        <div
                            key={option.value}
                            className="starci-core-choice-row"
                            data-grammar-choice-row="true"
                            data-selected={isSelected ? "true" : "false"}
                            {...(isOff || field.isDisabled === true ? { "data-disabled": "true" } : {})}
                            {...(verdict === undefined ? {} : { "data-grammar-choice-result": verdict })}
                            {...(look === "rows" && (option.logo ?? option.icon ?? option.avatar) !== undefined ? { "data-grammar-choice-lead": "true" } : {})}
                            onClick={pressRow(option)}
                        >
                            <HeroRadio
                                value={option.value}
                                isDisabled={isOff}
                                className="starci-core-choice starci-core-radio"
                                data-grammar-option="true"
                            >
                                <HeroRadio.Content className="starci-core-choice-content" data-grammar-choice-target="true">
                                    {option.preview == null ? null : <span className="starci-core-choice-preview" aria-hidden="true">{option.preview}</span>}
                                    {option.color === undefined ? null : <span className="starci-core-choice-swatch" aria-hidden="true" style={{ "--_choice-color": option.color } as CSSProperties} />}
                                    <HeroRadio.Control className="starci-core-choice-control" data-grammar-choice-control="radio">
                                        <HeroRadio.Indicator />
                                    </HeroRadio.Control>
                                    {option.logo === undefined && option.icon === undefined && option.avatar === undefined ? null : (
                                        <span className="starci-core-choice-logo" aria-hidden="true">
                                            {option.logo !== undefined ? look === "rows" ? <IconTile artwork={<BrandMark name={option.logo} />} /> : <BrandMark name={option.logo} />
                                                : option.icon !== undefined ? look === "rows" ? <IconTile source={option.icon} /> : <Icon source={option.icon} usage="control" />
                                                    : <Avatar {...option.avatar as AvatarData} size={look === "rows" || look === "people" ? "md" : "sm"} isDecorative />}
                                        </span>
                                    )}
                                    <FieldLabel>{isDataLoading ? <SkeletonPlaceholder>{label}</SkeletonPlaceholder> : label}</FieldLabel>
                                    {verdict === undefined ? null : <span className="starci-core-choice-verdict" data-grammar-choice-verdict={verdict}>{words[verdict]}</span>}
                                    {look === "plain" || look === "segments" || look === "people" ? null : <span className="starci-core-choice-check" aria-hidden="true"><HeroCheck /></span>}
                                </HeroRadio.Content>
                                <FieldDescription>{isDataLoading && line != null ? <SkeletonPlaceholder>{line}</SkeletonPlaceholder> : line}</FieldDescription>
                                {extra == null ? null : <FieldDescription>{isDataLoading ? <SkeletonPlaceholder>{extra}</SkeletonPlaceholder> : extra}</FieldDescription>}
                            </HeroRadio>
                            {isSelected && option.reveal != null && isTextLook && !isDataLoading ? (
                                <div className="starci-core-choice-reveal" data-grammar-choice-reveal="true" onKeyDown={keepRevealKeys}>
                                    {option.reveal}
                                </div>
                            ) : null}
                        </div>
                    )
                })}
                {look === "swatches" && ownColor !== undefined ? (
                    <label className="starci-core-choice-own" data-selected={isOwnColor ? "true" : "false"} {...(isLocked ? { "data-disabled": "true" } : {})} onKeyDown={keepRevealKeys}>
                        <input
                            type="color"
                            aria-label={ownColor.label}
                            disabled={isLocked}
                            {...(isOwnColor ? { defaultValue: current } : {})}
                            onChange={(event) => choose(event.currentTarget.value)}
                        />
                        <span className="starci-core-choice-swatch" aria-hidden="true" {...(isOwnColor ? { style: { "--_choice-color": current } as CSSProperties } : {})}>
                            {isOwnColor ? null : <HeroPlus />}
                        </span>
                        {isOwnColor ? <span className="starci-core-choice-check" aria-hidden="true"><HeroCheck /></span> : null}
                    </label>
                ) : null}
                {isOwnColor && field.name !== undefined ? <input type="hidden" name={field.name} value={current} /> : null}
            </div>
            <FieldErrorText>{field.errorMessage}</FieldErrorText>
        </HeroRadioGroup>
    )
}

/**
 * Use when a form keeps one of a few options; not when the answer is graded: `GradedChoice`, or posted at once in a chat: `ChoiceCard`.
 *
 * Skeleton parity: `isLoading` renders the ready anatomy at the same props inside
 * `FieldSkeletonScope` (inert, `aria-busy`, control box painted as a Skeleton), so the loading field keeps the ready box.
 */
export const RadioGroup = withRegionLoading(RadioGroupInner)
