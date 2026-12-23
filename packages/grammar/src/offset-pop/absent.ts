/**
 * The Core components Offset Pop does not have, each with what to use instead (contexts/grammars/offset-pop/README.md, "Only here, and not here").
 * `index.tsx` exports these over the Common name, so an app that imports one from `@starci/grammar/offset-pop` does not type-check, and the
 * error names the replacement.
 */
export type NotInOffsetPop<Instead extends string> = { readonly notInOffsetPop: Instead }

const notHere = <Instead extends string>(instead: Instead): NotInOffsetPop<Instead> => Object.freeze({ notInOffsetPop: instead })

export const Stepper = notHere("Journey")
export const Select = notHere("PickRow")
export const ComboBox = notHere("PickRow")
export const Slider = notHere("NumberField")
export const MessageBubble = notHere("SpeechBubble")
export const CardKeyboard = notHere("ReplyTray")
